#!/usr/bin/env python3
"""Prepare only data/ and notify/ inside a private, already verified restore.

    sudo python3 -I deploy/restore-permissions.py /absolute/path/to/restore
    sudo python3 -I deploy/restore-permissions.py /absolute/path/to/restore --apply

The staging parent stays root-only. Nothing is moved or activated here.
"""
import argparse
from collections import defaultdict
import grp
import json
import os
from pathlib import Path
import pwd
import re
import stat
import subprocess


LIVE = (Path('/var/lib/poetio'), Path('/var/lib/poetio-notify'), Path('/var/www/Poetio'))
SETFACL = '/usr/bin/setfacl'


def validate_stage(stage):
    if not stage.is_absolute() or '..' in stage.parts or str(stage).startswith('//'):
        raise ValueError('Provide an absolute staging path without traversal')
    if any(stage.is_relative_to(path) or path.is_relative_to(stage) for path in LIVE):
        raise ValueError('Refusing live paths')
    # A caller cannot exchange an ancestor for a symlink during the operation.
    # A root-owned directory inside sticky /tmp is acceptable.
    for path in (*reversed(stage.parents), stage):
        info = path.lstat()
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError('Expected real directories, no symbolic links')
        if info.st_uid != 0 or (info.st_mode & 0o022 and not info.st_mode & stat.S_ISVTX):
            raise ValueError('Unsafe staging parent')
    if stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError('The staging directory must be root-owned with mode 0700')
    # Also reject same-device bind mounts, which st_dev alone cannot detect.
    for line in Path('/proc/self/mountinfo').read_text().splitlines():
        mount = Path(re.sub(r'\\([0-7]{3})', lambda m: chr(int(m[1], 8)), line.split()[4]))
        if mount.is_relative_to(stage):
            raise ValueError('Unexpected mount in staging directory')


def inventory(stage):
    validate_stage(stage)
    roots = [stage / 'data']
    if os.path.lexists(stage / 'notify'):
        roots.append(stage / 'notify')
    groups = defaultdict(list)

    def visit(path):
        info = path.lstat()
        directory = stat.S_ISDIR(info.st_mode)
        if not directory and (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1):
            raise ValueError('Refusing links or special files in staged data')
        relative = path.relative_to(stage)
        if relative == Path('data'):
            kind = 'traverse'
        elif relative.parts[:2] in (('data', 'audio'), ('data', 'videos')):
            kind = 'media'
        else:
            kind = 'private'
        groups[kind, directory].append(path)
        if directory:
            for entry in path.iterdir():
                visit(entry)

    for root in roots:
        visit(root)
        database = root / ('poetio.sqlite3' if root.name == 'data' else 'order-mail.sqlite3')
        if not database.is_file():
            raise ValueError(f'Missing restored {database.name}')
    for name in ('audio', 'videos'):
        path = stage / 'data' / name
        if path.exists() and not path.is_dir():
            raise ValueError('Expected media directory')
    return groups


def set_acl(paths, *options):
    for start in range(0, len(paths), 64):
        subprocess.run([SETFACL, *options, '--', *paths[start:start + 64]], check=True)


def prepare(stage, apply=False):
    groups = inventory(stage)
    owner = pwd.getpwnam('poetio').pw_uid
    group = grp.getgrnam('poetio').gr_gid
    nginx = pwd.getpwnam('www-data').pw_uid
    if not owner or not nginx or owner == nginx or not os.access(SETFACL, os.X_OK):
        raise ValueError('Require separate service accounts and the acl package')
    if apply:
        # An empty bucket still needs inheritance for the first upload.
        for name in ('audio', 'videos'):
            path = stage / 'data' / name
            if not path.exists():
                path.mkdir(mode=0o700)
                groups['media', True].append(path)
        for (kind, directory), paths in groups.items():
            for path in paths:
                os.chown(path, owner, group, follow_symlinks=False)
                path.chmod(0o700 if directory else 0o600)
            # Replace existing entries, including unrelated named users and
            # inherited default ACLs. The owning group gets no access.
            if directory and kind != 'media':
                set_acl(paths, '-k')
            acl = 'u::rwx,g::---,o::---' if directory else 'u::rw-,g::---,o::---'
            if kind == 'traverse':
                acl += f',u:{nginx}:--x,m::r-x'
            elif kind == 'media' and directory:
                acl += f',u:{nginx}:r-x,m::r-x,d:u::rwx,d:u:{nginx}:r-x,d:g::---,d:m::r-x,d:o::---'
            elif kind == 'media':
                acl += f',u:{nginx}:r--,m::r--'
            set_acl(paths, '-n', '--set=' + acl)
    return {'applied': apply, 'notify': (stage / 'notify').is_dir(),
            'entries': sum(len(paths) for paths in groups.values())}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', type=Path)
    parser.add_argument('--apply', action='store_true', help='Apply permissions after a complete preflight')
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error('Run as root against the private restore directory')
    try:
        print(json.dumps(prepare(args.stage, args.apply)))
    except (OSError, KeyError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'Restore permissions failed. Keep the staging area offline. {error}\n')
