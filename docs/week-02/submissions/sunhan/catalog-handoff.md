# SH → JG01·WG01 카탈로그 인수 검사

## 재겸 담당 AI에게 추가로 전달

기존 JG01 지시에 이어 진행해. 선한 커밋 4f361df와 재겸 서버 #8을 별도 로컬 통합본에서 열어. 팀장 PC에 보관한 비공개 입력 또는 승인된 복사본을 사용해. 로컬 2026-2 색인과 시간표 CSV가 있는 폴더를 첫 인수로 주고 저장소 밖의 새 JSON 파일을 두 번째 인수로 줘.

```powershell
python -X utf8 -m tools.planning.export_catalog "<강의계획서 폴더>" "<비공개 폴더>/catalog.json"
```

같은 통합본의 임시 SQLite에서 아래 코드를 실행해. 서비스 DB 경로를 사용하지 않는 인수 검사야. 2026-2의 각 과목코드·분반별 목표가 같고, 재실행 시 추가·수정이 없으며, 2027-1 조회는 비어 있어야 해.

```python
import json
import tempfile
from pathlib import Path
from server import catalog, db

data = json.loads(Path("<비공개 폴더>/catalog.json").read_text(encoding="utf-8"))
parsed = catalog.parse(data)
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "catalog.db"
    db.migrate(path)
    with db.opened(path) as conn:
        with db.transaction(conn):
            first = catalog.load(conn, parsed, db.utcnow())
        with db.transaction(conn):
            second = catalog.load(conn, parsed, db.utcnow())
        rows = catalog.sections(conn, "2026-2")
        expected = {(s.courseCode, s.section): s.objective for s in parsed.offerings}
        assert first["added"] == second["unchanged"] == len(rows) == len(expected)
        assert second["added"] == second["updated"] == second["unlisted"] == 0
        assert all(s["objective"] == expected[s["courseId"], s["section"]] for s in rows)
        assert all(s["status"] == "needs_review" for s in rows)
        assert not catalog.sections(conn, "2027-1")
        print(len(rows), len({s["courseId"] for s in rows}), first["missingObjective"])
```

2026-12-20 수집본으로 12월 28일 로컬 재검사한 결과는 다음과 같아.

| 대조 항목 | 결과 |
|---|---|
| 시간표 조회 2,878행 | 색인 1,489분반과 과목코드·분반·계획서 ID 대조. 양방향 누락 0 |
| 실적재 | 778과목 1,489분반. 두 번째 추가 0, 수정 0, 유지 1,489, 제외 0 |
| 분반별 목표 | 1,457건 내용 존재, 32건 공란을 null로 유지. 적재 전후 불일치 0 |
| 과목명 차이 | 동일 코드 8개에서 학기 운영 명칭 접미사만 달라 대표명을 통일. 분반의 원래 명칭은 비공개 색인에 보존 |
| 이수구분 | 중복을 제거한 배정 1,835개, 자동 배정 없는 분반 289개. 조회 행 중 1,043행의 분류를 보류 |
| 학기 | 별도 임시 DB에서 2027-1 조회 0건. 2026-2는 참고 전용 |

기존 코드·다른 조회 단위의 전선 713행, 전기 36행, 전필 43행과 MD전선 15행, 일선 76행, 선필교 156행, 복전선 4행은 보류했어. 이 1,043행에는 같은 분반을 다른 코드로 조회한 결과도 포함돼. 개별 학생의 학점 인정 근거가 확보되면 원장과 대조해서 반영해. 공개 저장소에는 집계·합성 테스트만 올려. 실제 자료에는 needs_review를 유지하고 검증이 끝난 범위만 새 버전으로 승격해.

## 원광 담당 AI에게 추가로 전달

WG01·02에서 재겸의 분반 조회와 버전을 사용해. 수업목표가 빈 32건은 근거 부족으로 표시하고 계획서 URL과 분반 키를 유지해. 전공 인정 후보는 이수구분과 학생 트랙이 모두 확인되는 경우로 한정해. 2026-2 과거 자료는 2027-1 확정 후보 수 0건이 기대값이야. 같은 버전 재색인 시 중복과 모델 호출이 0인지 검사하고 합성 자료로 재현하는 명령, 태그 분포·미확인 건수만 PR에 적어줘.
