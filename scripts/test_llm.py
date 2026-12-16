import json
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import enrich_llm
import update_llm


class ArchiveTests(unittest.TestCase):
    def test_topics(self):
        cases = {
            "Multi-agent collaboration with LLMs": "多智能体协作",
            "Tool use in LLM agents": "工具调用与任务执行",
            "KV-cache for language models": "推理加速与部署",
            "Chemical agents in food": None,
            "Multi-agent traffic simulations": None,
        }
        for title, expected in cases.items():
            self.assertEqual(update_llm.classify(title, "", ["cs.AI"]), expected)

    def test_calendar(self):
        self.assertEqual(list(update_llm.periods(date(2026, 12, 31), date(2027, 1, 1))),
                         [(date(2026, 12, 31), date(2026, 12, 31)), (date(2027, 1, 1), date(2027, 1, 1))])

    def test_budget_with_repeat_run(self):
        today = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
        with tempfile.TemporaryDirectory() as tmp, patch.object(enrich_llm, "DATA", Path(tmp)), \
                patch.object(enrich_llm, "TOKEN", "test"), patch.object(enrich_llm.time, "sleep"), \
                patch.object(enrich_llm, "read_paper", return_value={"has_full_text_note": True, "full_text_pages": 8}) as read:
            root = Path(tmp)
            days = ["2026-09-01", "2026-09-02"]
            update_llm.write(root / "index.json", {"days": days})
            update_llm.write(root / (days[0] + ".json"),
                             [{"id": str(i), "published": days[0], "llm_attempt": today} for i in range(49)]
                             + [{"id": "old", "published": days[0]}])
            update_llm.write(root / (days[1] + ".json"),
                             [{"id": "known", "published": days[1], "has_full_text_note": True},
                              {"id": "new", "published": days[1]}])
            enrich_llm.main()
            enrich_llm.main()
            read.assert_called_once()
            self.assertEqual(read.call_args.args[0]["id"], "new")
            self.assertTrue(json.loads((root / (days[1] + ".json")).read_text())[1]["has_full_text_note"])


if __name__ == "__main__":
    unittest.main()
