"""Deterministic tests for M6, including rotated rooms absent from the M1 backup."""
from pathlib import Path
import unittest
from migrate_m6 import plan, TARGET, migrate
from copy import deepcopy


class Layout:
    def __init__(self,data):
        self.data=data

    def read(self):
        return deepcopy(self.data)

    def execute(self,sql,values):
        if sql.startswith('UPDATE'):
            self.data['building_floor'][0].update(plan_width=values[0],plan_depth=values[1])
        else:
            table=sql.split()[2]
            columns=sql.split('(')[1].split(')')[0].split(',')
            self.data[table].append(dict(zip(columns,values)))


class Migration(unittest.TestCase):
    def setUp(self):
        self.floor=dict(building_floor_id='f',location_code='F',model_id=None,plan_width=40,plan_depth=30,
                        elevation=15,rotation_y=38,position_x=10,position_z=-1)
        self.room=dict(room_id='r',location_code='R',location_name='ทดสอบ',building_floor_id='f',
                       plan_width=6,plan_depth=4,position_x=3,position_y=.5,position_z=-1,
                       rotation_y=90,space_type='ROOM',plan_locked=1,model_id=None)
        self.asset=dict(asset_id=10,asset_code='T',parent_asset_id=None,room_id='r',position_x=2,position_z=1,
                        position_y=.25,rotation_x=67,rotation_y=315,rotation_z=86,is_locked=1,model_id=None)
        self.data=dict(building=[],building_floor=[self.floor],room=[self.room],asset=[self.asset],model_3d=[])
        self.data.update({table:[] for table in TARGET})

    def run_plan(self):
        return plan(self.data,Path('.'),{})

    def test_rotation_and_height_do_not_include_building_transform(self):
        report,rows=self.run_plan()
        self.assertFalse(report['errors'])
        p=rows['asset_placement'][0]
        self.assertEqual([p['position_'+k] for k in 'xyz'],[4,.75,-3])
        self.assertEqual([p['rotation_'+k] for k in 'xyz'],[67,45,86])
        self.assertEqual(rows['floor_space'][0]['plan_locked'],1)
        self.assertTrue(report['assets'][0]['locked'])
        self.assertFalse(rows['asset_movement'])

    def test_fractional_yaw(self):
        self.room['rotation_y']=12.375
        report,rows=self.run_plan()
        self.assertEqual(rows['asset_placement'][0]['rotation_y'],327.375)
        self.assertLess(report['max_inverse_error'],1e-5)

    def test_invalid_pose(self):
        self.asset['position_y']=None
        self.assertTrue(self.run_plan()[0]['errors'])
        self.room['position_x']=None
        self.assertTrue(self.run_plan()[0]['errors'])

    def test_orphan_cycle_and_unplaced(self):
        self.asset['parent_asset_id']=99
        self.assertTrue(self.run_plan()[0]['errors'])
        self.asset['parent_asset_id']=10
        self.assertTrue(self.run_plan()[0]['errors'])
        self.asset.update(parent_asset_id=None,room_id=None)
        report,rows=self.run_plan()
        self.assertEqual(report['unplaced'],['T'])
        self.assertFalse(rows['asset_placement'])

    def test_missing_size_and_bounds(self):
        self.floor.update(plan_width=None,plan_depth=None)
        self.assertTrue(self.run_plan()[0]['errors'])
        self.assertFalse(plan(self.data,Path('.'),{'f':[30,30]})[0]['errors'])
        self.floor.update(plan_width=5,plan_depth=30)
        self.assertTrue(self.run_plan()[0]['errors'])

    def test_overlap_and_touch(self):
        self.data['room'].append(dict(self.room,room_id='r2',location_code='R2',position_x=7))
        self.assertFalse(self.run_plan()[0]['errors'])
        self.data['room'][1]['position_x']=6.9
        self.assertTrue(self.run_plan()[0]['errors'])

    def test_idempotence_and_conflict(self):
        db=Layout(self.data)
        self.assertEqual(migrate(db,Path('.'),{})['result'],'verified')
        self.assertEqual(migrate(db,Path('.'),{})['result'],'already matched')
        self.data['asset_placement'][0]['position_x']=7
        self.assertTrue(migrate(db,Path('.'),{})['errors'])
        self.assertEqual(self.data['asset_placement'][0]['position_x'],7)


if __name__=='__main__':
    unittest.main()
