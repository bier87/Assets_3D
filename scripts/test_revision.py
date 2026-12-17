"""Exercise the production history queries on an isolated SQLite fixture."""
import sqlite3
import unittest
from pathlib import Path

controller = Path(__file__).resolve().parents[1] / 'backend/src/main/java/com/assets3d/layout/PlacementController.java'
source = controller.read_text()


class Revisions(unittest.TestCase):
    def test_compare(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE asset(asset_id INTEGER,asset_code TEXT);
            INSERT INTO asset VALUES(1,'A'),(2,'B');
            CREATE TABLE placement_revision(rev_id TEXT,rev_no INTEGER);
            INSERT INTO placement_revision VALUES('x',1),('y',2),('z',3);
            CREATE TABLE asset_movement(rev_id TEXT,asset_id INTEGER,from_floor_id TEXT,to_floor_id TEXT,
                from_x INTEGER,to_x INTEGER,moved_by TEXT DEFAULT 'user',moved_at INTEGER DEFAULT 1);
            INSERT INTO asset_movement(rev_id,asset_id,from_floor_id,to_floor_id,from_x,to_x) VALUES
                (NULL,1,NULL,'a',NULL,0),('x',1,'a','a',0,1),('x',2,'a','a',3,4),
                ('y',1,'a','a',1,2),('z',2,'a','b',4,8);
        """)
        query = source.split('public List<Revision> revisions')[1].split('"""')[1].split('OFFSET')[0]
        self.assertEqual([r[3] for r in db.execute(query,('a','a'))],[1,1,2])
        db.row_factory = sqlite3.Row
        query = source.split('public List<Difference> compare')[1].split('"""')[1]
        rows = db.execute(query,('a','a',2)).fetchall()
        self.assertEqual([(r['asset_code'],r['rev_no'],r['from_x'],r['to_x']) for r in rows],
                         [('A',2,1,2),('B',3,4,8)])
        self.assertEqual(len(db.execute(query,('b','b',3)).fetchall()),1)


if __name__ == '__main__':
    unittest.main()
