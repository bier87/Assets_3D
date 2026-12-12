"""Exercise the cutover sequence without Docker or live data."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import m8


class Cutover(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.old = self.root/'v1.env'
        self.new = self.root/'v2.env'
        self.old.write_text('old')
        self.new.write_text('new')
        (self.root/'project').write_text('test')
        self.events = []
        def compose(env_file, *args, **kwargs):
            self.events.append((env_file, *args))
        def run(*args, **kwargs):
            if '--report' in args:
                args[args.index('--report')+1].write_text(json.dumps(
                    dict(errors=[], warnings=[], transaction='committed' if '--apply' in args else 'rolled back')))
        for key, value in dict(local=self.root/'local', state=self.root/'active',
                compose=compose, run=run, wait_api=lambda *a: None, validate=lambda *a: None,
                postgres=lambda *a: 'target', check_models=lambda *a: None, check=lambda *a: None,
                backup=lambda folder, cid: (folder/'db.dump').touch()).items():
            p = patch.object(m8, key, value)
            p.start()
            self.addCleanup(p.stop)
        m8.local.write_text('old')
        m8.state.write_text(str(self.root))

    def deploy(self):
        m8.cutover(self.root, self.old, self.new, 'test', 'source')

    def test_success(self):
        self.deploy()
        self.assertEqual(m8.local.read_text(), 'new')
        self.assertEqual(self.events[0], (self.old, 'stop', 'frontend', 'backend'))
        self.assertTrue(m8.state.exists())
        m8.rollback(self.root)
        self.assertEqual(m8.local.read_text(), 'old')

    def test_failed_readback(self):
        for port in [8086, 5173]:
            m8.state.write_text(str(self.root))
            def verify(actual, data):
                if actual == port:
                    raise ValueError('mismatch')
            with patch.object(m8, 'check', verify), self.assertRaises(ValueError):
                self.deploy()
            self.assertFalse(m8.state.exists())
            self.assertEqual(m8.local.read_text(), 'old')
            self.assertEqual(self.events[-1], (self.old, 'start', 'backend', 'frontend'))

    def test_same_db_rejected(self):
        with patch.object(m8, 'postgres', return_value='source'), self.assertRaises(RuntimeError):
            self.deploy()
        self.assertFalse((self.root/'dry.json').exists())


if __name__ == '__main__':
    unittest.main()
