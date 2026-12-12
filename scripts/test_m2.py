"""Offline M2 SQL checks. SQLite does not validate Liquibase or PostgreSQL."""
from pathlib import Path
import sqlite3
import xml.etree.ElementTree as ET
import unittest

ROOT = Path(__file__).resolve().parents[1] / 'backend/src/main/resources/db/changelog'
NS = '{http://www.liquibase.org/xml/ns/dbchangelog}'
master = ET.parse(ROOT / 'master.xml')
include = master.find(NS + 'include')
changes = ET.parse(ROOT / include.attrib['file']).findall(NS + 'changeSet')


class Migration(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.sql = self.db.execute
        self.db.executescript("""
            PRAGMA foreign_keys=ON;
            CREATE TABLE building_floor(building_floor_id VARCHAR(36) PRIMARY KEY);
            CREATE TABLE model_3d(entry_id VARCHAR(36) PRIMARY KEY);
            CREATE TABLE room(room_id VARCHAR(36) PRIMARY KEY);
            CREATE TABLE asset(asset_id BIGINT PRIMARY KEY, room_id VARCHAR(36) REFERENCES room);
            INSERT INTO building_floor VALUES ('a'),('b');
            INSERT INTO room VALUES ('old');
            INSERT INTO asset VALUES (1,'old'),(2,NULL);
        """)
        self.apply()

    def apply(self):
        for change in changes:
            self.db.executescript(change.findtext(NS+'sql').replace('${m2AssetId}', 'BIGINT'))

    def reject(self, statement):
        with self.assertRaises(sqlite3.IntegrityError):
            self.sql(statement)

    def test_placement(self):
        insert = "INSERT INTO asset_placement(asset_id,building_floor_id,position_x,position_z) VALUES "
        self.sql(insert + "(1,'a',2,3)")
        self.reject(insert + "(1,'b',0,0)")
        self.reject(insert + "(2,'missing',0,0)")
        self.reject(insert + "(3,'a',0,0)")
        self.reject("DELETE FROM building_floor WHERE building_floor_id='a'")
        self.reject("UPDATE building_floor SET plan_width=-1")
        self.sql("DELETE FROM asset_placement")
        self.assertEqual(self.sql("SELECT count(*) FROM asset").fetchone(), (2,))

    def test_space(self):
        insert = "INSERT INTO floor_space(space_id,building_floor_id,location_code,location_name,space_type) VALUES "
        self.sql(insert + "('s','a','101','Office','ROOM')")
        self.reject(insert + "('t','a','101','Office','ROOM')")
        self.sql(insert + "('t','b','101','Office','ROOM')")
        self.sql("INSERT INTO space_point VALUES ('s',0,1,2)")
        self.reject("INSERT INTO space_point VALUES ('s',0,3,4)")
        self.sql("INSERT INTO asset_placement(asset_id,building_floor_id,position_x,position_z) VALUES (1,'a',1,2)")
        self.sql("DELETE FROM floor_space WHERE space_id='s'")
        self.assertEqual(self.sql("SELECT count(*) FROM space_point").fetchone(), (0,))
        self.assertEqual(self.sql("SELECT asset_id FROM asset_placement").fetchone(), (1,))

    def test_history(self):
        insert = "INSERT INTO asset_movement(movement_id,asset_id,movement_type,moved_by,from_floor_id,to_floor_id) VALUES "
        self.reject(insert + "('x',1,'MOVE','tester',NULL,'a')")
        self.sql(insert + "('1',1,'PLACE','tester',NULL,'a'),('2',1,'MOVE','tester','a','b'),('3',1,'REMOVE','tester','b',NULL)")
        self.sql("DELETE FROM building_floor")
        self.assertEqual(self.sql("SELECT count(*) FROM asset_movement").fetchone(), (3,))

    def test_round_trip(self):
        for change in reversed(changes):
            self.db.executescript(change.find(NS+'rollback').findtext(NS+'sql'))
        self.assertEqual(self.sql('SELECT * FROM asset ORDER BY asset_id').fetchall(), [(1,'old'), (2,None)])
        self.assertEqual(len(self.sql('PRAGMA table_info(building_floor)').fetchall()), 1)
        self.apply()
        self.assertEqual(self.sql('SELECT count(*) FROM asset_placement').fetchone(), (0,))


if __name__ == '__main__':
    unittest.main()
