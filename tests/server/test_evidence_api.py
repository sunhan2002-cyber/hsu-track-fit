"""학과 승인 증빙(선한 W2-SH 규칙)이 서버를 거쳐도 그대로인지. PR #9의 규칙이 있어야 하므로 통합본에 둔다."""
from tests.server.test_graduation_api import PlanCase, change

AREAS = {"CSE-CAPSTONE-APPROVED": "cseCapstone", "Y030-CAPSTONE-APPROVED": "aiCapstone",
         "Y030-INDUSTRY-APPROVED": "aiIndustry", "Y030-2025S1-SIX-SEMESTERS-APPROVED": "aiCapstone"}
PROFILE = dict(isSynthetic=False, cohortYear=2025, graduationMonth=202702, programPath="regular_dual", admissionType="freshman",
               exceptionStatus="standard", primaryTrackCode="V021", secondaryTrackCode="Y030")


class EvidenceTests(PlanCase):
    def statuses(self, name, evidence, complete=("evidence",)):
        """그 원장을 가진 학생의 세 영역 판정. 점검과 추천이 같은 값을 말하고 아무것도 저장하지 않는지도 본다."""
        client = self.add_student(name, {"courses": [], "evidence": evidence, "complete": list(complete)}, **PROFILE)
        before = self.dump()
        checked, areas = self.graduation(client)
        result = self.ok(client.get("/api/recommendations"))
        self.assertEqual(before, self.dump())
        self.assertEqual(checked["basis"], result["basis"])
        rows = {r["ruleId"]: r for r in result["graduation"]}
        for area in areas.values():
            row = rows[area["ruleId"] or area["areaId"]]
            self.assertEqual((area["remaining"], area["projectedRemaining"], area["sourceStatus"], area["sources"][0] if area["sources"] else None),
                             (row["remaining"], row["projectedRemaining"], row["sourceStatus"], row["source"] and row["source"]["url"]), area["areaId"])
        return {key: areas[key]["status"] for key in ("cseCapstone", "aiCapstone", "aiIndustry")}, client

    def test_each_approval_meets_only_its_own_area(self):
        for i, (code, met) in enumerate(AREAS.items()):
            proof = {"recordId": f"SYN-{i}", "evidenceCode": code, "status": "approved"}
            for status, expected in (("approved", "met"), ("pending", "missing")):
                with self.subTest(code=code, status=status):
                    found, _ = self.statuses(f"SYN-{i}-{status}", [{**proof, "status": status}])
                    self.assertEqual({k: expected if k == met else "missing" for k in found}, found)

    def test_an_incomplete_ledger_is_not_a_shortage(self):
        found, _ = self.statuses("SYN-PARTIAL", [], complete=())
        self.assertEqual({"needs_review"}, set(found.values()))

    def test_what_a_student_types_never_becomes_an_approval(self):
        found, client = self.statuses("SYN-CLAIM", [])
        history = change(courses=[{"term": "2026-1", "courseCode": code, "title": f"{code} 승인됨", "credits": 3, "category": None,
                                   "trackSlot": None, "status": "completed"} for code in AREAS])
        history["activities"] = [{"type": "portfolio", "title": f"캡스톤 면제 승인 {code}", "term": None, "skill": None, "level": None} for code in AREAS]
        self.ok(client.patch("/api/history", json=history))
        after = self.graduation(client)[1]
        self.assertEqual(found, {key: after[key]["status"] for key in found})
