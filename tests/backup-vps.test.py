"""Recovery failure tests; all data and encryption keys are temporary."""
from contextlib import closing
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tarfile
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("backup", Path(__file__).parents[1] / "scripts/backup-vps.py")
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)
mail_spec = importlib.util.spec_from_file_location("mail", Path(__file__).parents[1] / "scripts/notify-comments.py")
mail = importlib.util.module_from_spec(mail_spec)
mail_spec.loader.exec_module(mail)


class BackupTests(unittest.TestCase):
    def test_capacity_warns_before_the_hard_limit(self):
        for free in (129, 130):
            with patch.object(backup, "ensure_backup_space", return_value={"requiredAtStart": 100, "freeAtStart": free}):
                if free == 129:
                    with self.assertRaisesRegex(RuntimeError, "headroom"):
                        backup.check_capacity(None)
                else:
                    self.assertTrue(backup.check_capacity(None)["ok"])

    def test_collection_restore_checks_every_page_and_rejects_missing_or_repeated_poems(self):
        first = b'<a class="poem-card" data-poem-id="a"></a><a class="secondary-button" rel="next" href="/?page=2&amp;lang=ro#collection">Next</a>'
        last = b'<a class="poem-card" data-poem-id="b"></a>'
        def fetch(path):
            self.assertEqual(path, '/?page=2&lang=ro')
            return 200, last
        self.assertEqual(backup.check_poem_collection(fetch, ['a','b'], first), ['/', '/?page=2&lang=ro'])
        with self.assertRaisesRegex(RuntimeError, 'missing'):
            backup.check_poem_collection(lambda _: (200, b''), ['a','b'], first)
        with self.assertRaisesRegex(RuntimeError, 'duplicates'):
            backup.check_poem_collection(lambda _: (200, first), ['a','b'], first)
        external = first.replace(b'/?page=2&amp;lang=ro#collection', b'https://outside.test/')
        with self.assertRaisesRegex(RuntimeError, 'Invalid'):
            backup.check_poem_collection(fetch, ['a','b'], external)
        self.assertEqual(backup.check_poem_collection(fetch, ['old-id'], b'Legacy collection old-id'), ['/'])

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.data = self.root / "live"
        self.data.mkdir()
        self.db = sqlite3.connect(self.data / "poetio.sqlite3")
        self.db.execute("PRAGMA journal_mode=WAL")
        for table in backup.MEDIA:
            self.db.execute(f"CREATE TABLE {table}(object_key TEXT, byte_size INTEGER, content_hash TEXT)")
        self.db.execute("CREATE TABLE poems(id TEXT PRIMARY KEY, content TEXT)")
        self.db.execute("INSERT INTO poems VALUES('poem', 'Vers nou în WAL')")
        self.db.execute("CREATE TABLE book_page_texts(file_id TEXT, page INTEGER, content TEXT)")
        self.db.execute("INSERT INTO book_page_texts VALUES('book', 1, 'Transcriere corectată — ș, ț')")
        self.db.execute("CREATE TABLE content_history(kind TEXT, snapshot TEXT)")
        self.db.execute("INSERT INTO content_history VALUES('book', '{\"description\":\"Carte ștearsă\"}')")
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.temp.cleanup()

    def test_online_snapshot_contains_committed_wal(self):
        target = self.root / "copy"
        backup.snapshot_data(self.data, target)
        with closing(backup.read_db(target / "poetio.sqlite3")) as db:
            self.assertEqual(db.execute("SELECT content FROM poems").fetchone()[0], "Vers nou în WAL")
            self.assertEqual(db.execute("SELECT content FROM book_page_texts").fetchone()[0], "Transcriere corectată — ș, ț")
            self.assertEqual(json.loads(db.execute("SELECT snapshot FROM content_history WHERE kind='book'").fetchone()[0])["description"], "Carte ștearsă")

    def notification_state(self):
        state = self.root / "state"
        state.mkdir()
        (state / "order-mail.lock").touch()
        (state / "comments.json").write_text('{"notified_until": 1000}')
        (state / "confirmations.json").write_text('{"pending": 99}')
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            CREATE TABLE orders(id TEXT, number INTEGER);
            CREATE TABLE stripe_payments(seq INTEGER, session_id TEXT, mode TEXT);
        """)
        with closing(sqlite3.connect(state / "order-mail.sqlite3")) as queue:
            mail.queue_orders(self.db, queue, True)
            self.db.executescript("""
                INSERT INTO orders VALUES('one', 1);
                INSERT INTO stripe_payments VALUES(1, 'session', 'live');
            """)
            mail.queue_orders(self.db, queue, True)
            mail.queue_payments(self.db, queue)
            with queue:
                # The payment and seller notice were sent. The buyer needs a retry.
                queue.execute("DELETE FROM deliveries WHERE role <> 'buyer'")
                queue.execute("UPDATE deliveries SET retry_at = 456")
        return state

    def test_restore_keeps_unsent_order_and_does_not_repeat_processed_payment(self):
        args = self.arguments()
        args.notify_dir = self.notification_state()
        def smoke(root):
            folder = root / "notify"
            self.assertEqual({p.name for p in folder.iterdir()}, {"order-mail.sqlite3", "comments.json"})
            self.assertEqual(mail.load(folder / "comments.json"), 1000)
            with closing(backup.read_db(root / "data/poetio.sqlite3")) as app, closing(sqlite3.connect(folder / "order-mail.sqlite3")) as queue:
                app.row_factory = sqlite3.Row
                mail.queue_orders(app, queue, True)
                mail.queue_payments(app, queue)
                self.assertEqual(list(queue.execute("SELECT * FROM deliveries")), [('one', 'buyer', 456)])
            return ['/']
        with patch.object(backup, "copy_configuration", side_effect=lambda target, _: target.mkdir()), patch.object(backup, "smoke_restore", side_effect=smoke):
            result = backup.create_backup(args)
        self.assertEqual(result["notify_tables"]["deliveries"], 1)

    def test_mail_lock_protects_the_snapshot_boundary_only(self):
        state = self.notification_state()
        original = backup.snapshot_notifications
        read_db = backup.read_db
        def check_locked(path):
            if path.name == "order-mail.sqlite3":
                with (state / "order-mail.lock").open("rb") as second, self.assertRaises(BlockingIOError):
                    fcntl.flock(second, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return read_db(path)
        def after_pin(*args):
            original(*args)
            with (state / "order-mail.lock").open("rb") as second, self.db:
                fcntl.flock(second, fcntl.LOCK_EX | fcntl.LOCK_NB)
                self.db.execute("INSERT INTO orders VALUES('two', 2)")
        with patch.object(backup, "snapshot_notifications", side_effect=after_pin), patch.object(backup, "read_db", side_effect=check_locked):
            result = backup.snapshot_data(self.data, self.root / "copy", state)
        self.assertEqual(result["orders"], 1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM orders").fetchone()[0], 2)

    def test_incomplete_notifications_fail_closed(self):
        state = self.notification_state()
        payload = self.root / "payload"
        payload.mkdir()
        tables = backup.snapshot_data(self.data, payload / "data", state)
        summary = backup.notification_summary(payload / "notify", tables)
        (payload / "manifest.json").write_text(json.dumps({
            "format": 2, "files": backup.file_manifest(payload), "tables": tables,
            "notify_tables": {**summary, "deliveries": 5},
        }))
        with self.assertRaisesRegex(RuntimeError, "notification table counts"):
            backup.verify_payload(payload)
        (payload / "notify/comments.json").write_text('{"notified_until": -1}')
        with self.assertRaisesRegex(RuntimeError, "comment notification"):
            backup.notification_summary(payload / "notify", tables)
        (payload / "notify/comments.json").unlink()
        self.assertEqual(backup.notification_summary(payload / "notify", tables), summary)
        with closing(sqlite3.connect(payload / "notify/order-mail.sqlite3")) as queue:
            queue.execute("DROP TABLE payment_cursor")
        with self.assertRaisesRegex(RuntimeError, "Incomplete order mail"):
            backup.notification_summary(payload / "notify", tables)
        (state / "order-mail.sqlite3").unlink()
        with self.assertRaisesRegex(RuntimeError, "Missing order mail"):
            backup.snapshot_data(self.data, self.root / "copy", state)

    def test_publication_history_follows_only_the_active_and_fallback_records(self):
        release = self.root / 'releases/20261229T130000Z-live'
        previous = release.with_name('20261228T095400Z-old')
        release.mkdir(parents=True)
        current = self.root / 'current'
        current.symlink_to(release)
        records = self.root / 'publicari'
        active = records / release.name
        old = records / previous.name
        active.mkdir(parents=True)
        old.mkdir()
        (active / 'recovery.json').write_text(json.dumps({'fallback': str(previous)}))
        (old / 'fallback.json').write_text('{}')
        archive = old / ('poetio-build-' + 'a' * 40 + '.tar.gz')
        archive.touch()
        (active / 'preview.log').touch()
        self.assertEqual(set(backup.publication_files(current)), {archive, old / 'fallback.json', active / 'recovery.json'})
        (active / 'recovery.json').write_text(json.dumps({'fallback': '/tmp/unrelated'}))
        with self.assertRaisesRegex(RuntimeError, 'Invalid previous'):
            list(backup.publication_files(current))

    def test_nginx_owner_config_included_and_required_when_referenced(self):
        config, etc = self.root / "poetio", self.root / "etc"
        config.mkdir()
        (config / "app.conf").write_text('set $poetio_owner $poetio_owner_email;')
        (config / "backup.key").write_text("never archive this")
        with self.assertRaisesRegex(RuntimeError, "owner configuration"):
            backup.copy_configuration(self.root / "missing", config, etc)
        owner = etc / "nginx/conf.d/poetio-owner.conf"
        owner.parent.mkdir(parents=True)
        owner.write_text('map $host $poetio_owner_email { default "test@example.org"; }')
        target = self.root / "copy"
        backup.copy_configuration(target, config, etc)
        self.assertEqual((target / "nginx/poetio-owner.conf").read_bytes(), owner.read_bytes())
        self.assertFalse((target / "backup.key").exists())

    def test_missing_or_corrupt_media_rejects_snapshot(self):
        key = "poem-images/72766231-67aa-4db8-9123-77071144a730/" + "a" * 64
        self.db.execute("INSERT INTO poem_images VALUES(?, 3, ?)", (key, "a" * 64))
        self.db.commit()
        with self.assertRaises(FileNotFoundError):
            backup.snapshot_data(self.data, self.root / "missing")
        path = self.data / "images" / key
        path.parent.mkdir(parents=True)
        path.write_bytes(b"bad")
        with self.assertRaisesRegex(RuntimeError, "does not match"):
            backup.snapshot_data(self.data, self.root / "corrupt")

    def test_archive_roundtrip_and_tampering(self):
        payload = self.root / "payload"
        payload.mkdir()
        counts = backup.snapshot_data(self.data, payload / "data")
        manifest = {"files": backup.file_manifest(payload), "tables": counts}
        (payload / "manifest.json").write_text(json.dumps(manifest))
        key = self.root / "key"
        key.write_bytes(os.urandom(48).hex().encode())
        key.chmod(0o600)
        tar_path = self.root / "payload.tar.gz"
        with tarfile.open(tar_path, "w:gz") as tar:
            for child in payload.iterdir():
                tar.add(child, arcname=child.name)
        archive = self.root / "encrypted.gpg"
        backup.gpg(key, "--cipher-algo", "AES256", "--output", archive, "--symmetric", tar_path)
        restored = self.root / "restored"
        backup.restore_archive(archive, key, restored)
        (restored / "data/poetio.sqlite3").write_bytes(b"corrupt")
        with self.assertRaisesRegex(RuntimeError, "SHA-256"):
            backup.verify_payload(restored)
        with self.assertRaisesRegex(RuntimeError, "already exist"):
            backup.restore_archive(archive, key, restored)

    def test_external_symlinks_are_not_archived(self):
        folder = self.root / "payload"
        folder.mkdir()
        (folder / "escape").symlink_to("/etc/passwd")
        with self.assertRaisesRegex(RuntimeError, "escapes snapshot"):
            backup.file_manifest(folder)

    def arguments(self):
        for name in ['runtime', 'source', 'config', 'backups']:
            (self.root / name).mkdir(exist_ok=True)
        key = self.root / 'key'
        key.write_bytes(os.urandom(48).hex().encode())
        key.chmod(0o600)
        return SimpleNamespace(data_dir=self.data, source_dir=self.root/'source', runtime_dir=self.root/'runtime',
                               config_dir=self.root/'config', output_dir=self.root/'backups', key_file=key, keep=14, reserve_mib=0)

    def test_low_space_fails_before_snapshot_and_preserves_last_success(self):
        args = self.arguments()
        marker = args.output_dir / 'last-success.json'
        marker.write_text('{"ok":true,"archive":"existing"}')
        with patch.object(backup.shutil, 'disk_usage', return_value=SimpleNamespace(free=1)), patch.object(backup, 'snapshot_data') as snapshot:
            with self.assertRaisesRegex(RuntimeError, 'Insufficient backup space'):
                backup.create_backup(args)
            snapshot.assert_not_called()
        self.assertEqual(json.loads(marker.read_text())['archive'], 'existing')
        self.assertEqual(list(args.output_dir.glob('.backup-*')), [])

    def test_backup_recovers_commits_and_uncommitted_work_without_git_configuration(self):
        args = self.arguments()
        def git(directory, *command):
            return subprocess.check_output(["git", "-C", directory, *command], text=True,
                                           env={"PATH": os.defpath, "HOME": str(self.root)}).strip()
        source = args.source_dir
        path = source / "poem"
        path.write_text("first")
        before = backup.ensure_backup_space(args)["requiredAtStart"]
        git(source, "init", "-q")
        git(source, "config", "user.name", "Test")
        git(source, "config", "user.email", "test@example.invalid")
        git(source, "config", "remote.origin.url", "https://example.invalid/private-config-marker")
        git(source, "add", "poem")
        git(source, "commit", "-qm", "first")
        path.write_text("local fix")
        git(source, "commit", "-qam", "second")
        path.write_text("unsaved changes")
        head = git(source, "rev-parse", "HEAD")
        args.history_bundle = self.root / "staged.bundle"
        backup.snapshot_history(source, args.history_bundle)
        args.history_bundle.chmod(0o644)
        with self.assertRaisesRegex(RuntimeError, "Git history"):
            backup.snapshot_history(source, self.root / 'invalid', args.history_bundle)
        args.history_bundle.chmod(0o600)
        alias = self.root / 'alias'
        alias.symlink_to(args.history_bundle)
        with self.assertRaises(OSError):
            backup.snapshot_history(source, self.root / 'invalid', alias)
        def smoke(root):
            restored = root / "source"
            bundle = root / "history.bundle"
            self.assertFalse((restored / ".git").exists())
            self.assertEqual((restored / "poem").read_text(), "unsaved changes")
            self.assertNotIn(b"private-config-marker", bundle.read_bytes())
            self.assertEqual(bundle.stat().st_mode & 0o077, 0)
            git(restored, "init", "-q")
            git(restored, "fetch", "-q", str(bundle), "HEAD")
            self.assertEqual(git(restored, "rev-parse", "FETCH_HEAD"), head)
            self.assertEqual(git(restored, "show", "FETCH_HEAD:poem"), "local fix")
            self.assertEqual(git(restored, "show", "FETCH_HEAD^:poem"), "first")
            return ["/"]
        with patch.object(backup, "copy_configuration", side_effect=lambda target, _: target.mkdir()), patch.object(backup, "smoke_restore", side_effect=smoke):
            result = backup.create_backup(args)
        self.assertGreater(result["space"]["requiredAtStart"], before + 2048)

    def test_streamed_creation_restores_after_removing_snapshot_and_publishes_only_verified_archive(self):
        args = self.arguments()
        (args.runtime_dir / 'marker').write_text('runtime preserved')
        def smoke(root):
            self.assertFalse((root.parent / 'payload').exists())
            self.assertFalse((root / "history.bundle").exists())
            self.assertEqual(list(root.parent.glob('*.tar.gz')), [])
            self.assertEqual((root/'runtime/marker').read_text(), 'runtime preserved')
            return ['/']
        with patch.object(backup, 'copy_configuration', side_effect=lambda target, _: target.mkdir()), patch.object(backup, 'smoke_restore', side_effect=smoke):
            result = backup.create_backup(args)
        self.assertTrue(result['ok'])
        self.assertEqual(json.loads((args.output_dir/'last-success.json').read_text()), result)
        archive = args.output_dir/result['archive']
        self.assertTrue(archive.is_file())
        # The streaming restore remains compatible with existing encrypted tar.gz
        # archives and must reject a truncated authenticated ciphertext.
        damaged = self.root/'damaged.gpg'
        damaged.write_bytes(archive.read_bytes()[:-12])
        with self.assertRaises((RuntimeError, tarfile.TarError, EOFError)):
            backup.restore_archive(damaged, args.key_file, self.root/'damaged-restore')

    def test_failed_restore_never_replaces_success_or_publishes_an_archive(self):
        args = self.arguments()
        marker = args.output_dir/'last-success.json'
        marker.write_text('{"ok":true,"archive":"existing"}')
        with patch.object(backup, 'copy_configuration', side_effect=lambda target, _: target.mkdir()), patch.object(backup, 'smoke_restore', side_effect=RuntimeError('Restore check failed')):
            with self.assertRaisesRegex(RuntimeError, 'Restore check failed'):
                backup.create_backup(args)
        self.assertEqual(json.loads(marker.read_text())['archive'], 'existing')
        self.assertEqual(list(args.output_dir.glob('*.gpg')), [])
        self.assertEqual(list(args.output_dir.glob('.backup-*')), [])


if __name__ == "__main__":
    unittest.main()
