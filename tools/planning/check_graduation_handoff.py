"""Run explicitly on a W2-JG-03 integration checkout with its temporary HTTP server."""
import unittest

from tests.server.test_graduation_api import BASIC, PlanCase, SUNHAN, change


class GraduationHandoff(PlanCase):
    def test_history_recommendation_and_approved_plan_use_one_student(self):
        rows = [{"trackSlot": None, "term": "2026-2" if c["status"] == "registered" else "2026-1",
                 **{k: v for k, v in c.items() if k != "recognitionStatus"}} for c in SUNHAN["courses"]]
        ledger = {"courses": rows, "evidence": SUNHAN["evidence"], "complete": SUNHAN["ledger_complete"]}
        client = self.add_student("SYN-HANDOFF", ledger, **SUNHAN["profile"])
        self.assertIsNone(self.graduation(client)[1]["major1"]["remaining"])
        self.ok(client.patch("/api/history", json=change(courses=[{**r, "title": r["courseCode"]} for r in rows])))
        plan = self.ok(client.post("/api/roadmaps", json={"items": []}), 201)

        for version, projected, missing in [(1, 3, [BASIC["courseId"]]), (2, 0, [])]:
            before = self.dump()
            check, areas = self.graduation(client)
            response = self.ok(client.get("/api/recommendations"))
            self.assertEqual(before, self.dump())
            self.assertEqual(check["basis"], response["basis"])
            self.assertEqual(version, check["basis"]["roadmapVersion"])
            major = areas["major1"]
            self.assertEqual((9, 6, projected), (major["confirmed"], major["remaining"],
                                                major["projectedRemaining"]))
            by_rule = {r["ruleId"]: r for r in response["graduation"]}
            self.assertEqual(6, by_rule[major["ruleId"]]["remainingCredits"])
            self.assertEqual(missing, [item["courseCode"] for item in check["missingRequirements"]])
            self.assertEqual(missing, [item["courseId"] for item in response["courses"] if item["ruleId"]])
            if missing:
                need = check["missingRequirements"][0]
                candidate = next(c for c in response["courses"] if c["courseId"] == need["courseCode"])
                self.assertEqual((need["ruleId"], need["reason"]), (candidate["ruleId"], candidate["reason"]))
                self.ok(self.save(client, plan, [BASIC], expectedHistoryVersion=check["basis"]["historyVersion"]))

    def test_invalid_track_has_no_confirmed_credit_or_forced_recommendation(self):
        client = self.add_student("SYN-UNRESOLVED", isSynthetic=False, programPath="regular_dual",
                                  admissionType="freshman", exceptionStatus="standard",
                                  primaryTrackCode="V021", secondaryTrackCode="UNKNOWN")
        check, areas = self.graduation(client)
        self.assertIn("academic_scope", areas)
        self.assertTrue(areas["program_V021"]["sources"])
        self.assertEqual([], check["missingRequirements"])
        result = self.ok(client.get("/api/recommendations"))
        self.assertEqual([], [c for c in result["courses"] if c["ruleId"]])
        self.assertTrue(result["graduation"])
        for row in result["graduation"]:
            self.assertEqual("확인 필요", row["status"])
            self.assertIsNone(row["remainingCredits"])
            self.assertTrue(row["explanation"])


    def test_approved_waiver_keeps_other_requirements_in_http_view(self):
        proof = [{"recordId": "SYN-WAIVER", "evidenceCode": "Y030-2025S1-SIX-SEMESTERS-APPROVED",
                  "status": "approved"}]
        client = self.add_student("SYN-AI-WAIVER", {"courses": [], "evidence": proof, "complete": ["evidence"]},
                                  isSynthetic=False, cohortYear=2025, graduationMonth=202702,
                                  programPath="regular_dual", admissionType="freshman",
                                  exceptionStatus="standard", primaryTrackCode="V021", secondaryTrackCode="Y030")
        check, areas = self.graduation(client)
        waiver = areas["aiCapstone"]
        industry = areas["aiIndustry"]
        self.assertEqual(("met", 0, 0), (waiver["status"], waiver["confirmed"], waiver["remaining"]))
        self.assertEqual(("missing", 1), (industry["status"], industry["remaining"]))
        self.assertEqual("missing", areas["cseCapstone"]["status"])
        self.assertEqual("needs_review", check["status"])
        self.assertEqual([], check["missingRequirements"])
        result = self.ok(client.get("/api/recommendations"))
        by_rule = {r["ruleId"]: r for r in result["graduation"]}
        self.assertEqual("충족", by_rule[waiver["ruleId"]]["status"])
        self.assertIn("6학기", by_rule[waiver["ruleId"]]["explanation"])
        self.assertEqual("부족", by_rule[industry["ruleId"]]["status"])
        self.assertEqual(waiver["sources"][0], by_rule[waiver["ruleId"]]["source"]["url"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
