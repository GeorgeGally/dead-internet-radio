import unittest
from unittest.mock import Mock, patch

import generate


class AceStepPollTimeoutTest(unittest.TestCase):
    def test_waits_long_enough_for_the_ace_step_generation_deadline(self):
        now = [0]
        query = Mock(side_effect=[None, {"data": [{"status": 1}]}])

        def sleep(seconds):
            now[0] += 1000

        with patch.object(generate.time, "time", side_effect=lambda: now[0]), \
             patch.object(generate.time, "sleep", side_effect=sleep), \
             patch.object(generate, "ACE_STEP_GENERATION_TIMEOUT_SECONDS", 600), \
             patch.object(generate, "query_ace_step", side_effect=query):
            result = generate.poll_ace_step("task", estimated_duration=162)

        self.assertEqual(result["status"], 1)
        self.assertEqual(query.call_count, 2)


if __name__ == "__main__":
    unittest.main()
