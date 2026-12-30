"""Use only synthetic files in an isolated temporary directory."""
import importlib.util
import os
from pathlib import Path
import pwd
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location('restore', Path(__file__).parents[1] / 'deploy/restore-permissions.py')
restore = importlib.util.module_from_spec(spec)
spec.loader.exec_module(restore)


class PathTests(unittest.TestCase):
    def test_refuse_live_paths_and_traversal_before_inspecting_files(self):
        for path in (*restore.LIVE, Path('/var/lib/poetio/audio'), Path('/var/www/Poetio/current'),
                     Path('/var/lib'), Path('/tmp/stage/../other'), Path('data')):
            with self.subTest(path=path), self.assertRaises(ValueError):
                restore.validate_stage(path)


@unittest.skipUnless(os.geteuid() == 0, 'Use sudo python3 -I for the isolated ownership and ACL tests')
class PermissionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir='/tmp')
        self.addCleanup(temp.cleanup)
        self.stage = Path(temp.name)
        self.data = self.stage / 'data'
        self.notify = self.stage / 'notify'
        self.notify.mkdir()
        self.audio = self.data / 'audio/poem-audio/item'
        self.audio.mkdir(parents=True)
        self.db = self.data / 'poetio.sqlite3'
        self.queue = self.notify / 'order-mail.sqlite3'
        self.track = self.audio / 'object'
        self.other = self.stage / 'config'
        self.other.mkdir(mode=0o700)
        for file in (self.db, self.queue, self.track, self.other / 'stub'):
            file.write_bytes(b'fixture')
            file.chmod(0o644)
        # CI needs no real poetio account. The test only changes files under
        # its own temporary directory, using nobody as the application user.
        self.owner = pwd.getpwnam('nobody')
        self.nginx = pwd.getpwnam('www-data')
        users = {'poetio': self.owner, 'www-data': self.nginx}
        self.enterContext(patch.object(restore.pwd, 'getpwnam', side_effect=users.__getitem__))
        self.enterContext(patch.object(restore.grp, 'getgrnam', return_value=type('Group', (), {'gr_gid': self.owner.pw_gid})))

    def test_validate_only_and_refuse_links_before_any_change(self):
        self.assertFalse(restore.prepare(self.stage)['applied'])
        self.assertEqual(self.db.stat().st_uid, 0)
        for link in (self.notify / 'bad', self.audio / 'bad'):
            link.symlink_to(self.other / 'stub')
            with self.assertRaisesRegex(ValueError, 'links'):
                restore.prepare(self.stage, True)
            link.unlink()
        (self.notify / 'bad').hardlink_to(self.other / 'stub')
        with self.assertRaisesRegex(ValueError, 'links'):
            restore.prepare(self.stage, True)
        self.assertFalse((self.data / 'videos').exists())
        self.assertEqual(self.db.stat().st_uid, 0)

    def test_refuse_linked_parent_or_unprotected_stage(self):
        link = self.stage / 'alias'
        link.symlink_to(self.stage, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'symbolic'):
            restore.prepare(link, True)
        self.stage.chmod(0o755)
        with self.assertRaisesRegex(ValueError, '0700'):
            restore.prepare(self.stage, True)

    def test_legacy_restore_does_not_invent_new_queue(self):
        self.queue.unlink()
        self.notify.rmdir()
        self.assertFalse(restore.prepare(self.stage, True)['notify'])
        self.assertFalse(self.notify.exists())

    def run_as(self, account, script):
        subprocess.run([sys.executable, '-I', '-c', script], cwd=self.stage, check=True,
                       user=account.pw_uid, group=account.pw_gid, extra_groups=[])

    def test_nginx_can_read_current_and_future_media_only(self):
        subprocess.run([restore.SETFACL, '-m', 'u:www-data:rw-', self.db], check=True)
        subprocess.run([restore.SETFACL, '-m', 'd:u:www-data:r-x', self.data], check=True)
        for _ in range(2):
            self.assertTrue(restore.prepare(self.stage, True)['applied'])
        for path, mode in ((self.data, 0o750), (self.db, 0o600), (self.notify, 0o700),
                           (self.queue, 0o600), (self.audio, 0o750), (self.track, 0o640)):
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), mode)
            self.assertEqual(path.stat().st_uid, self.owner.pw_uid)
            self.assertEqual(path.stat().st_gid, self.owner.pw_gid)
        self.assertEqual((self.other / 'stub').stat().st_uid, 0)
        self.assertEqual(stat.S_IMODE(self.stage.stat().st_mode), 0o700)
        # Simulate the final parent permitting traversal after activation.
        self.stage.chmod(0o711)
        self.run_as(self.owner, """
from pathlib import Path
import os
os.umask(0o077)
for name in ['data/audio/new', 'data/videos/new']:
    directory = Path(name)
    directory.mkdir(mode=0o750)
    file = directory / 'object'
    file.touch(mode=0o600)
    file.chmod(0o640)
Path('data/private').mkdir(mode=0o750)
assert os.access('data/poetio.sqlite3', os.W_OK)
assert os.access('notify/order-mail.sqlite3', os.W_OK)
""")
        self.run_as(self.nginx, """
import os
assert os.access('data', os.X_OK)
assert not os.access('data', os.R_OK)
for name in ['data/poetio.sqlite3', 'notify/order-mail.sqlite3', 'data/private', 'notify']:
    assert not os.access(name, os.R_OK)
for name in ['data/audio/poem-audio/item/object', 'data/audio/new/object', 'data/videos/new/object']:
    assert os.access(name, os.R_OK) and not os.access(name, os.W_OK)
""")


if __name__ == '__main__':
    unittest.main()
