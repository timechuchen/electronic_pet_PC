import json
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from pet.care import Care
from pet.controller import Controller


class CareTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / 'care.json'
        self.wall = datetime(2026, 11, 25, 8).timestamp()
        self.tick = 0
        self.reopen()

    def reopen(self):
        self.care = Care(self.path, lambda: self.wall)
        self.pet = Controller(lambda: self.tick, care=self.care)

    def advance(self, seconds):
        self.wall += seconds
        self.tick += seconds

    def test_food_water_and_pet_have_distinct_feedback_and_no_repeat_rewards(self):
        for kind, points, meter, value in [('feed', 4, 'fullness', 86), ('water', 7, 'hydration', 87), ('pet', 9, None, None)]:
            accepted = self.pet.care_command({'type': kind})
            self.assertEqual(accepted['points'], points)
            self.assertEqual(accepted['moment']['outcome'], 'accepted')
            if meter:
                self.assertEqual(accepted[meter], value)
            repeated = self.pet.care_command({'type': kind})
            self.assertEqual(repeated['points'], points)
            self.assertEqual(repeated['moment']['outcome'], 'satisfied')
            self.assertEqual(repeated['moment']['added'], 0)
        self.advance(599)
        self.assertEqual(self.pet.care_command({'type': 'pet'})['points'], 9)
        self.advance(1)
        self.assertEqual(self.pet.care_command({'type': 'pet'})['points'], 11)

    def test_offline_needs_decay_but_affinity_does_not_and_level_up_survives_reset(self):
        self.pet.care_command({'type': 'feed'})
        self.pet.care_command({'type': 'water'})
        self.pet.care_command({'type': 'pet'})
        self.advance(2 * 24 * 3600)
        self.reopen()
        state = self.care.snapshot()
        self.assertEqual((state['points'], state['fullness'], state['hydration'], state['today_minutes']), (9, 0, 0, 0))
        self.assertIsNone(state['moment'])
        self.pet.care_command({'type': 'feed'})
        state = self.pet.care_command({'type': 'water'})
        self.assertEqual((state['points'], state['level'], state['moment']['level_up']), (16, '渐渐熟悉', '渐渐熟悉'))
        self.assertEqual(self.pet.command({'type': 'reset'})['care']['points'], 16)
        self.reopen()
        self.assertEqual(self.care.snapshot()['level'], '渐渐熟悉')

    def test_presence_rewards_cap_restart_and_reset_when_local_day_rolls_over(self):
        def cycle(count):
            for _ in range(count):
                self.advance(15)
                self.care.presence('a', self.tick)

        self.care.presence('a', self.tick)
        cycle(19)
        self.assertEqual(self.care.snapshot()['points'], 0)
        cycle(1)
        self.assertEqual(self.care.snapshot()['points'], 2)
        self.assertEqual(self.care.snapshot()['moment']['kind'], 'presence')
        cycle(120)
        self.assertEqual((self.care.snapshot()['points'], self.care.snapshot()['today_minutes']), (12, 30))
        self.reopen()
        self.assertEqual(self.care.snapshot()['today_minutes'], 30)
        self.advance(24 * 3600)
        self.assertEqual(self.care.snapshot()['today_minutes'], 0)
        self.care.presence('a', self.tick)
        cycle(20)
        self.assertEqual((self.care.snapshot()['points'], self.care.snapshot()['today_minutes']), (14, 5))

    def test_presence_deduplicates_overlapping_windows_and_never_catches_up_a_gap(self):
        self.care.presence('a', self.tick)
        self.advance(5)
        self.care.presence('b', self.tick)
        self.advance(12)
        self.care.presence('b', self.tick)
        self.advance(1)
        self.care.presence('a', self.tick)
        self.assertEqual(self.care.document['seconds'], 18)
        self.advance(60)
        self.care.presence('a', self.tick)
        self.assertEqual(self.care.document['seconds'], 18)
        self.advance(14)
        self.care.presence('a', self.tick)
        self.assertEqual(self.care.document['seconds'], 32)
        self.advance(6)
        self.care.presence('c', self.tick)
        self.assertEqual(self.care.document['seconds'], 32)

    def test_corrupt_record_does_not_block_startup_or_affect_next_valid_save(self):
        self.path.write_text('{"version":NaN}')
        self.reopen()
        self.assertEqual(self.care.snapshot()['points'], 0)
        self.pet.care_command({'type': 'pet'})
        self.assertEqual(json.loads(self.path.read_text())['points'], 2)

    def test_invalid_commands_do_not_award_or_write(self):
        for invalid in ({'type': ['feed']}, {'type': 'drink'}, {'type': 'presence', 'client': '..'}):
            with self.assertRaises(ValueError):
                self.pet.care_command(invalid)
        with self.assertRaises(ValueError):
            self.pet.command({'type': 'action', 'name': 'feed'})
        self.assertFalse(self.path.exists())

    def test_gestures_use_distinct_poses_do_not_loop_or_interrupt_pause_tracking(self):
        self.pet.command({'type': 'settings', 'loop': True})
        self.pet.care_command({'type': 'feed'})
        self.advance(1)
        eating = self.pet.snapshot()
        self.assertGreater(eating['expressions']['aa'], 0)
        self.assertGreater(eating['bones']['head'][0], 0)
        reply = dict(action='wave', expression='smile', revision=self.pet.interaction_revision)
        self.assertFalse(self.pet.ai_reaction(reply)['applied'])
        self.advance(3)
        self.assertIsNone(self.pet.snapshot()['body'])
        self.pet.care_command({'type': 'water'})
        self.advance(1)
        drinking = self.pet.snapshot()
        self.assertLess(drinking['bones']['head'][0], 0)
        self.assertNotEqual(drinking['bones']['rightHand'], eating['bones']['rightHand'])
        self.pet.command({'type': 'pause'})
        self.pet.care_command({'type': 'pet'})
        self.assertTrue(self.pet.snapshot()['paused'])
        self.assertEqual(self.pet.snapshot()['body']['name'], 'water')
        self.pet.command({'type': 'reset'})
        self.advance(600)
        self.pet.tracking.feed({'source': 'test', 'sequence': 1, 'active': True, 'bones': {}, 'expressions': {}})
        self.assertEqual(self.pet.care_command({'type': 'pet'})['moment']['added'], 2)
        self.assertIsNone(self.pet.snapshot()['body'])
        self.advance(600)
        self.pet.care_command({'type': 'pet'})
        self.advance(1)
        self.assertLess(self.pet.snapshot()['bones']['head'][2], -.15)


if __name__ == '__main__':
    unittest.main()
