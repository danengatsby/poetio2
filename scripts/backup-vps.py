#!/usr/bin/env python3
"""Encrypted, online SQLite backups with an isolated application restore check."""
import argparse
from contextlib import closing, contextmanager
import datetime as dt
import fcntl
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import socket
import sqlite3
import stat
import subprocess
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

MEDIA = {"poem_images": ("images", "poem-images"), "poem_audio": ("audio", "poem-audio"),
         "video_files": ("videos", "videos"), "book_files": ("books", "books")}
EXCLUDES = {".git", "node_modules*", "dist", ".sites-runtime", ".wrangler", "outputs", "work", "__pycache__"}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read_db(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)


def database_summary(path):
    with closing(read_db(path)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise RuntimeError("SQLite integrity check failed")
        if db.execute("PRAGMA foreign_key_check").fetchall():
            raise RuntimeError("SQLite foreign key check failed")
        tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        return {t: db.execute('SELECT COUNT(*) FROM "' + t.replace('"', '""') + '"').fetchone()[0] for t in tables}


def media_rows(database):
    with closing(read_db(database)) as db:
        for table, (folder, prefix) in MEDIA.items():
            for key, size, sha in db.execute(f"SELECT object_key, byte_size, content_hash FROM {table}"):
                if not re.fullmatch(re.escape(prefix) + r"/[0-9a-f-]{36}/[0-9a-f]{64}", key, re.I):
                    raise RuntimeError("Unsafe media object key in " + table)
                yield Path(folder) / key, size, sha


def snapshot_notifications(source, destination, database):
    """Pin the matching application snapshot while the mail worker is between batches."""
    destination.mkdir(mode=0o700)
    lock, queue, comments = (source / name for name in ("order-mail.lock", "order-mail.sqlite3", "comments.json"))
    if source.is_symlink() or any(p.is_symlink() for p in (lock, queue, comments)):
        raise RuntimeError("Unsafe notification path")
    if not lock.is_file() or not queue.is_file():
        raise RuntimeError("Missing order mail queue or lock")
    # The backup service sees the state directory read-only. Never create a new
    # lock inode here. The worker takes LOCK_EX throughout delivery and retries.
    with lock.open("rb") as handle:
        fcntl.flock(handle, fcntl.LOCK_SH)
        # Comment notifications use an atomic rename, independent of the order
        # lock. Read the watermark on both sides of the SQLite snapshot boundary.
        for _ in range(3):
            before = comments.read_bytes() if comments.exists() else None
            database.execute("BEGIN")
            database.execute("SELECT COUNT(*) FROM sqlite_schema").fetchone()
            if before == (comments.read_bytes() if comments.exists() else None):
                break
            database.rollback()
        else:
            raise RuntimeError("Comment notification state changed during snapshot")
        if before is not None:
            (destination / comments.name).write_bytes(before)
        with closing(read_db(queue)) as src, closing(sqlite3.connect(destination / queue.name)) as dst:
            src.backup(dst)
            # Keep the queue self-contained even if a future worker enables WAL.
            dst.execute("PRAGMA journal_mode=DELETE").fetchone()
    # The application's WAL read transaction remains pinned, but delivery can
    # resume before the large database, media and runtime are copied.


def notification_summary(directory, tables):
    counts = database_summary(directory / "order-mail.sqlite3")
    required = {"cursor"}
    for table, cursor in (("order_requests", "request_cursor"), ("reader_codes", "code_cursor"),
                          ("stripe_payments", "payment_cursor")):
        if table in tables:
            required.add(cursor)
    if "deliveries" not in counts or any(counts.get(name) != 1 for name in required):
        raise RuntimeError("Incomplete order mail queue or cursors")
    comments = directory / "comments.json"
    if comments.exists():
        state = json.loads(comments.read_bytes())
        if not isinstance(state, dict) or type(state.get("notified_until")) is not int or state["notified_until"] < 0:
            raise RuntimeError("Invalid comment notification state")
    return counts


def snapshot_data(source, destination, notify_dir=None):
    destination.mkdir()
    with closing(read_db(source / "poetio.sqlite3")) as src, closing(sqlite3.connect(destination / "poetio.sqlite3")) as dst:
        if notify_dir is not None:
            snapshot_notifications(notify_dir, destination.parent / "notify", src)
        src.backup(dst, pages=256, sleep=0.05)
    counts = database_summary(destination / "poetio.sqlite3")
    # Objects are immutable and are committed to the DB only after the atomic write.
    # Copy precisely the objects in the snapshot, including recoverable detached media.
    for relative, size, sha in media_rows(destination / "poetio.sqlite3"):
        original = source / relative
        if original.is_symlink() or not original.resolve().is_relative_to(source.resolve()):
            raise RuntimeError("Unsafe media path")
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(original, target)
        if target.stat().st_size != size or digest(target) != sha:
            raise RuntimeError("Media content does not match SQLite: " + str(relative))
    return counts


def snapshot_history(source, target, exported=None):
    """Keep the checked-out commit and its ancestors, never the checkout's Git configuration."""
    if not (source / ".git").is_dir():
        return
    owner = source.stat()
    if exported is not None:
        # In production the service has no CAP_SETUID. Its unprivileged
        # predecessor writes a complete bundle atomically in a private directory.
        with os.fdopen(os.open(exported, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as src:
            info = os.fstat(src.fileno())
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != owner.st_uid or info.st_nlink != 1
                    or info.st_mode & 0o077 or info.st_size < 64 or time.time() - info.st_mtime > 1800):
                raise RuntimeError("Missing or stale Git history export")
            with target.open("xb") as dst:
                os.fchmod(dst.fileno(), 0o600)
                shutil.copyfileobj(src, dst)
        return
    identity = {"user": owner.st_uid, "group": owner.st_gid, "extra_groups": []} if os.geteuid() == 0 else {}
    # Only the backup process can open this path. Give Git the output descriptor
    # and no access to the private backup directory or the service environment.
    with target.open("xb") as stream:
        os.fchmod(stream.fileno(), 0o600)
        subprocess.run(["git", "-C", source, "--git-dir=.git", "bundle", "create", "-", "HEAD"],
                       env={"PATH": os.defpath, "GIT_ALLOW_PROTOCOL": ""},
                       stdin=subprocess.DEVNULL, stdout=stream, check=True, **identity)


def publication_files(runtime):
    """Keep deployment evidence and the previous CI artifact, never preview logs or pending releases."""
    active = runtime.resolve()
    if active.parent.name != "releases":
        return
    records = active.parent.parent / "publicari"
    if records.is_symlink():
        raise RuntimeError("Unexpected publication directory link")
    names = [active.name]
    for name in names:
        folder = records / name
        if folder.is_symlink():
            raise RuntimeError("Unexpected release record link")
        for item in ("release.json", "activation.json", "recovery.json", "fallback.json", "preview.json",
                     "source-manifest.json", "build-manifest.json", "ci-source-manifest.json", "cli.patch"):
            path = folder / item
            if path.is_symlink():
                raise RuntimeError("Unexpected release evidence link")
            if not path.is_file():
                continue
            yield path
            if name == active.name and len(names) == 1 and item in ("activation.json", "recovery.json"):
                field = "previous_release" if item == "activation.json" else "fallback"
                previous = Path(json.loads(path.read_text())[field])
                if previous.parent != active.parent or not re.fullmatch(r"\d{8}T\d{6}Z-[a-z0-9-]+", previous.name):
                    raise RuntimeError("Invalid previous release in publication record")
                if previous != active:
                    names.append(previous.name)
        if name != active.name:
            for path in folder.glob("poetio-build-*"):
                if (re.fullmatch(r"poetio-build-[0-9a-f]{40}\.tar\.gz(?:\.sha256)?", path.name)
                        and not path.is_symlink() and path.is_file()):
                    yield path


def copy_configuration(target, config_dir, etc=Path("/etc")):
    target.mkdir()
    for file in config_dir.iterdir():
        # The encryption key must be stored separately from the archives it unlocks.
        if file.is_file() and file.name != "backup.key":
            shutil.copy2(file, target / file.name)
    units = ("poetio.service", "poetio-backup.service", "poetio-backup.timer", "poetio-status.service",
             "poetio-status.timer", "poetio-wait.socket", "poetio-wait.service", "poetio-zram.service",
             "poetio-order-mail.service", "poetio-order-mail.timer", "poetio-notify.service", "poetio-notify.timer",
             "poetio-history.service")
    for folder, prefix, names in (
        ("systemd", "systemd/system", units),
        ("nginx", "nginx/conf.d", ("poetio-http.conf", "poetio-comments-rate.conf", "poetio-owner.conf")),
        ("nginx", "nginx/sites-enabled", ("poetio-cloud", "poetio-vps")),
    ):
        for name in names:
            file = etc / prefix / name
            if file.is_file():
                (target / folder).mkdir(exist_ok=True)
                shutil.copyfile(file, target / folder / name)
    check_owner_configuration(target)
    dropins = etc / "systemd/system/poetio.service.d"
    if dropins.is_dir():
        shutil.copytree(dropins, target / "systemd/poetio.service.d")
    tls = etc / "letsencrypt/live/poetio.cloud"
    if tls.is_dir():
        (target / "tls").mkdir()
        for name in ("cert.pem", "chain.pem", "fullchain.pem", "privkey.pem"):
            shutil.copyfile(tls / name, target / "tls" / name)


def check_owner_configuration(config):
    app = config / "app.conf"
    owner = config / "nginx/poetio-owner.conf"
    if app.is_file() and b"$poetio_owner_email" in app.read_bytes():
        if not owner.is_file() or b"$poetio_owner_email" not in owner.read_bytes():
            raise RuntimeError("Missing Nginx owner configuration")


def file_manifest(root):
    files = {}
    for path in sorted(root.rglob("*")):
        relative = str(path.relative_to(root))
        if path.is_symlink():
            if not path.resolve().is_relative_to(root.resolve()):
                raise RuntimeError("Archive symlink escapes snapshot: " + relative)
            files[relative] = {"link": os.readlink(path)}
        elif path.is_file() and relative != "manifest.json":
            files[relative] = {"bytes": path.stat().st_size, "sha256": digest(path)}
    return files


def verify_payload(root):
    manifest = json.loads((root / "manifest.json").read_text())
    if manifest["files"] != file_manifest(root):
        raise RuntimeError("Restored archive differs from its SHA-256 manifest")
    if manifest["tables"] != database_summary(root / "data/poetio.sqlite3"):
        raise RuntimeError("Restored SQLite table counts differ")
    if manifest.get("format", 1) >= 2:
        check_owner_configuration(root / "config")
    if "notify_tables" in manifest and manifest["notify_tables"] != notification_summary(root / "notify", manifest["tables"]):
        raise RuntimeError("Restored notification table counts differ")
    for relative, size, sha in media_rows(root / "data/poetio.sqlite3"):
        path = root / "data" / relative
        if path.stat().st_size != size or digest(path) != sha:
            raise RuntimeError("Restored media verification failed")
    return manifest


class CollectionPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.next = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'a' and 'poem-card' in attrs.get('class', '').split() and attrs.get('data-poem-id'):
            self.ids.append(attrs['data-poem-id'])
        if tag == 'a' and 'secondary-button' in attrs.get('class', '').split() and 'next' in attrs.get('rel', '').split():
            self.next = attrs.get('href')


def check_poem_collection(fetch, expected_ids, body):
    checked, found, seen = [], [], set()
    path = '/'
    while True:
        if path in seen:
            raise RuntimeError('Restored collection pagination loops')
        seen.add(path)
        page = CollectionPage()
        page.feed(body.decode('utf-8'))
        # Older archives contain the complete collection without card IDs.
        if path == '/' and not page.ids and not page.next and all(identifier.encode() in body for identifier in expected_ids):
            return ['/']
        found.extend(page.ids)
        checked.append(path)
        if len(found) > len(expected_ids) or len(found) != len(set(found)):
            raise RuntimeError('Restored collection duplicates saved poems')
        if not page.next:
            break
        target = urlsplit(page.next)
        if target.scheme or target.netloc or target.path != '/' or not page.ids:
            raise RuntimeError('Invalid restored collection pagination')
        path = target.path + ('?' + target.query if target.query else '')
        status, body = fetch(path)
        if status != 200:
            raise RuntimeError('Restored collection page unavailable')
    if found != expected_ids:
        raise RuntimeError('Restored collection is missing or reordering saved poems')
    return checked


def smoke_restore(root):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    runtime = root / "runtime"
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "NODE_ENV": "production",
           "POETIO_PORT": str(port), "POETIO_BUILD_DIR": str(runtime / "dist"),
           "POETIO_DATA_DIR": str(root / "data"), "VINEXT_TRUSTED_HOSTS": "127.0.0.1,localhost"}
    # No live environment/secrets are inherited and no mutation requests are sent.
    with tempfile.TemporaryFile() as log:
        process = subprocess.Popen(["node", "scripts/start-vps.mjs"], cwd=runtime, env=env, stdout=log, stderr=log)
        try:
            base = f"http://127.0.0.1:{port}"
            def fetch(path):
                try:
                    with urllib.request.urlopen(base + path, timeout=15) as response:
                        return response.status, response.read()
                except urllib.error.HTTPError as error:
                    return error.code, error.read()
            for attempt in range(80):
                if process.poll() is not None:
                    raise RuntimeError("Restored runtime exited during startup")
                try:
                    status, body = fetch("/")
                    if status == 200 and b"Poetio" in body:
                        break
                except (OSError, urllib.error.URLError):
                    pass
                time.sleep(0.25)
            else:
                raise RuntimeError("Restored application did not become healthy")
            with closing(read_db(root / "data/poetio.sqlite3")) as db:
                expected_ids = {path: [row[0] for row in db.execute(f"SELECT id FROM {table} ORDER BY created_at, id")]
                                for path, table in [("/", "poems"), ("/video", "videos"), ("/carti", "books")]}
            checked = check_poem_collection(fetch, expected_ids['/'], body)
            for path in ["/autor", "/video", "/carti"]:
                status, body = fetch(path)
                if status != 200 or b"Poetio" not in body:
                    raise RuntimeError("Restored page check failed: " + path)
                if any(identifier.encode() not in body for identifier in expected_ids.get(path, [])):
                    raise RuntimeError("Restored collection is missing saved entries: " + path)
                checked.append(path)
            if fetch("/api/poems")[0] != 401:
                raise RuntimeError("Restored API unexpectedly allows anonymous administration")
            with closing(read_db(root / "data/poetio.sqlite3")) as db:
                book = db.execute("SELECT id, file_id FROM books LIMIT 1").fetchone()
            if book:
                for path in [f"/carti/{book[0]}", f"/api/book-pages/{book[1]}", f"/api/book-pages/{book[1]}/1"]:
                    if fetch(path)[0] != 200:
                        raise RuntimeError("Restored book reader check failed")
                    checked.append(path)
                if fetch(f"/api/book-files/{book[1]}")[0] != 404:
                    raise RuntimeError("Restored original PDF unexpectedly public")
            return checked
        finally:
            process.terminate()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


@contextmanager
def gpg_command(key):
    if key.is_symlink() or not key.is_file() or key.stat().st_mode & 0o077:
        raise RuntimeError("Encryption key must be a private regular file (0600)")
    if key.stat().st_size < 32:
        raise RuntimeError("Encryption key is too short")
    with tempfile.TemporaryDirectory(prefix="poetio-gpg-") as home:
        try:
            yield ["gpg", "--homedir", home, "--batch", "--yes", "--no-symkey-cache",
                   "--pinentry-mode", "loopback", "--passphrase-file", str(key)]
        finally:
            subprocess.run(["gpgconf", "--homedir", home, "--kill", "gpg-agent"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def gpg(key, *arguments):
    with gpg_command(key) as command:
        subprocess.run([*command, *map(str, arguments)], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


@contextmanager
def gpg_pipe(key, arguments, encrypt=False):
    with gpg_command(key) as command:
        process = subprocess.Popen([*command, *map(str, arguments)],
                                   stdin=subprocess.PIPE if encrypt else subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL if encrypt else subprocess.PIPE,
                                   stderr=subprocess.DEVNULL)
        stream = process.stdin if encrypt else process.stdout
        try:
            yield stream
            if not encrypt:
                # Consume the full authenticated stream, including trailing data.
                while stream.read(1024 * 1024):
                    pass
            stream.close()
            if process.wait(timeout=60) != 0:
                raise RuntimeError("Backup encryption/decryption failed")
        finally:
            stream.close()
            if process.poll() is None:
                process.kill()
                process.wait()


def restore_archive(archive, key, destination):
    if destination.exists():
        raise RuntimeError("Restore destination must not already exist")
    destination.mkdir(mode=0o700, parents=True)
    with gpg_pipe(key, ["--decrypt", archive]) as stream:
        with tarfile.open(fileobj=stream, mode="r|gz") as tar:
            tar.extractall(destination, filter="data")
    manifest = verify_payload(destination)
    # Data extraction deliberately removes executable bits. Restore only files
    # recorded as executable in the authenticated manifest (e.g. native helpers).
    for relative in manifest.get("executables", []):
        path = destination / relative
        if relative not in manifest["files"] or path.is_symlink() or not path.resolve().is_relative_to(destination.resolve()):
            raise RuntimeError("Invalid executable entry")
        path.chmod(0o700)
    return manifest


def write_json(path, value):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, indent=2) + "\n")
    temporary.replace(path)


def tree_size(root, excluded=()):
    total, entries = 0, 0
    for directory, folders, files in os.walk(root, followlinks=False):
        ignored = shutil.ignore_patterns(*excluded)(directory, folders + files)
        folders[:] = [name for name in folders if name not in ignored]
        for name in folders + [name for name in files if name not in ignored]:
            details = (Path(directory) / name).lstat()
            total += details.st_size
            entries += 1
    return total + entries * 2048


def ensure_backup_space(args):
    runtime = tree_size(args.runtime_dir.resolve(), (".git", ".wrangler", ".sites-runtime", "*.tsbuildinfo", "__pycache__"))
    source = tree_size(args.source_dir, (*EXCLUDES, "*.tsbuildinfo"))
    source += tree_size(args.source_dir / ".git/objects")
    source += sum(path.stat().st_size for path in publication_files(args.runtime_dir))
    database = args.data_dir / "poetio.sqlite3"
    data = database.stat().st_size + sum(size for _, size, _ in media_rows(database))
    if getattr(args, "notify_dir", None) is not None:
        data += tree_size(args.notify_dir)
    # Both stages need at most one payload and one encrypted archive. Allow
    # incompressible input, archive headers, configuration, and a free reserve.
    payload = runtime + source + data + tree_size(args.config_dir) + 8 * 1024 * 1024
    reserve = getattr(args, "reserve_mib", 512) * 1024 * 1024
    required = int(payload * 2.1) + reserve
    free = shutil.disk_usage(args.output_dir).free
    if free < required:
        raise RuntimeError(f"Insufficient backup space: need {required} bytes including reserve, have {free}")
    return {"requiredAtStart": required, "freeAtStart": free, "reserveBytes": reserve}


def create_backup(args):
    output = args.output_dir
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (output / ".lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        archive = output / f"poetio-{stamp}.tar.gz.gpg"
        if archive.exists():
            raise RuntimeError("Backup already exists for this timestamp")
        space = ensure_backup_space(args)
        with tempfile.TemporaryDirectory(prefix=".backup-", dir=output) as temp:
            temporary = Path(temp)
            payload = temporary / "payload"
            payload.mkdir()
            notify_dir = getattr(args, "notify_dir", None)
            counts = snapshot_data(args.data_dir, payload / "data", notify_dir)
            notify_counts = notification_summary(payload / "notify", counts) if notify_dir is not None else None
            shutil.copytree(args.runtime_dir.resolve(), payload / "runtime", symlinks=True,
                            ignore=shutil.ignore_patterns(".git", ".wrangler", ".sites-runtime", "*.tsbuildinfo", "__pycache__"))
            shutil.copytree(args.source_dir, payload / "source", symlinks=True,
                            ignore=shutil.ignore_patterns(*EXCLUDES, "*.tsbuildinfo"))
            snapshot_history(args.source_dir, payload / "history.bundle", getattr(args, "history_bundle", None))
            for path in publication_files(args.runtime_dir):
                directory = payload / "publicari" / path.parent.name
                directory.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, directory / path.name)
            copy_configuration(payload / "config", args.config_dir)
            manifest = {"format": 2, "created_utc": stamp, "runtime": str(args.runtime_dir.resolve()),
                        "tables": counts, "files": file_manifest(payload),
                        "executables": [str(p.relative_to(payload)) for p in payload.rglob("*")
                                        if p.is_file() and not p.is_symlink() and p.stat().st_mode & 0o111]}
            if notify_counts is not None:
                manifest["notify_tables"] = notify_counts
            write_json(payload / "manifest.json", manifest)
            encrypted = temporary / archive.name
            with gpg_pipe(args.key_file, ["--cipher-algo", "AES256", "--compress-algo", "none", "--output", encrypted, "--symmetric"], encrypt=True) as stream:
                with tarfile.open(fileobj=stream, mode="w|gz", compresslevel=3) as tar:
                    for child in sorted(payload.iterdir()):
                        tar.add(child, arcname=child.name)
            shutil.rmtree(payload)
            restored = temporary / "restored"
            restore_archive(encrypted, args.key_file, restored)
            checked = smoke_restore(restored)
            checksum = digest(encrypted)
            result = {"ok": True, "created_utc": stamp, "archive": archive.name, "sha256": checksum,
                      "bytes": encrypted.stat().st_size, "tables": counts, "restore_http_checks": checked,
                      "space": space}
            if notify_counts is not None:
                result["notify_tables"] = notify_counts
            # Publish only after decryption, manifest, DB, media and HTTP checks pass.
            encrypted.replace(archive)
            archive.with_name(archive.name + ".sha256").write_text(checksum + "  " + archive.name + "\n")
            write_json(archive.with_name(archive.name + ".verified.json"), result)
            write_json(output / "last-success.json", result)
            for old in sorted(output.glob("poetio-????????T??????Z.tar.gz.gpg"), reverse=True)[args.keep:]:
                # Remove only this tool's successfully verified archives.
                marker = old.with_name(old.name + ".verified.json")
                if marker.is_file() and json.loads(marker.read_text()).get("ok") is True:
                    old.unlink()
                    old.with_name(old.name + ".sha256").unlink(missing_ok=True)
                    marker.unlink()
            return result


def check_capacity(args):
    space = ensure_backup_space(args)
    minimum = (13 * space["requiredAtStart"] + 9) // 10
    if space["freeAtStart"] < minimum:
        raise RuntimeError(f"Backup headroom below 30%: target {minimum} bytes, have {space['freeAtStart']}")
    return {"ok": True, **space, "targetBytes": minimum}


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["create", "verify", "capacity"])
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--restore-dir", type=Path)
    parser.add_argument("--data-dir", type=Path, default=Path("/var/lib/poetio"))
    parser.add_argument("--notify-dir", type=Path, help="Defaults to /var/lib/poetio-notify for the production database")
    parser.add_argument("--source-dir", type=Path, default=Path("/var/www/Poetio/sursa"))
    parser.add_argument("--history-bundle", type=Path, help="Pre-exported Git bundle from poetio-history.service")
    parser.add_argument("--runtime-dir", type=Path, default=Path("/var/www/Poetio/current"))
    parser.add_argument("--config-dir", type=Path, default=Path("/etc/poetio"))
    parser.add_argument("--key-file", type=Path, default=Path("/etc/poetio/backup.key"))
    parser.add_argument("--output-dir", type=Path, default=Path("/var/backups/poetio/automatic"))
    parser.add_argument("--keep", type=int, default=14)
    parser.add_argument("--reserve-mib", type=int, default=512)
    args = parser.parse_args()
    if args.notify_dir is None and args.data_dir.resolve() == Path("/var/lib/poetio"):
        args.notify_dir = Path("/var/lib/poetio-notify")
    if args.keep < 1:
        parser.error("--keep must be positive")
    if args.reserve_mib < 0:
        parser.error("--reserve-mib must be nonnegative")
    if args.command == "capacity":
        result = check_capacity(args)
    elif args.command == "create":
        result = create_backup(args)
    else:
        if not args.archive or not args.restore_dir:
            parser.error("verify requires --archive and a new --restore-dir")
        manifest = restore_archive(args.archive, args.key_file, args.restore_dir)
        checked = smoke_restore(args.restore_dir)
        result = {"ok": True, "tables": manifest["tables"], "restore_http_checks": checked, "restore_dir": str(args.restore_dir)}
        if "notify_tables" in manifest:
            result["notify_tables"] = manifest["notify_tables"]
    print(json.dumps(result))


if __name__ == "__main__":
    main()
