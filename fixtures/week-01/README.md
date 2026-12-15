# 1주차 공통 가상 데이터 v1

김선한의 테스트 입력 자료다. **학교 실제 데이터·확정 API 계약·실제 AI 생성 결과·이미 저장된 DB가 아니다.** 현재 API 계약은 [v0.1 초안](../../docs/week-01/CONTRACT.md)이며 담당자 확인이 필요하다.

## 사용 순서

1. `seed.json`의 가상학생2명·과목4개·로드맵2개를 서버 seed 구조에 매핑한다. API가 새ID를 발급하면 `fixtureId -> runtimeId`를 실행 보고서에 기록한다. DB 기본키를 이 문서의 고정ID로 강제하지 않는다.
2. 목표미정 학생01로 로드맵의 과목01을 선택하고 `pdf/structures.pdf`를 실제 업로드한다. `documents`는 기대 추출 상태의 예시이므로 업로드 구현 대신 DB에 넣고 통과했다고 하지 않는다.
3. 과목02에는 `pdf/testing.pdf`를 업로드한다. 다른 내용에서 다른 근거가 나오는지 확인한다.
4. `quests`는 사람이 작성한 **검수용 정답 기준**이며 모두 draft다. 실제 API가 만드는 문장은 달라도 된다. 질문 의미·정답 논리·해당 PDF의 근거가 일치하는지 평가한다. 생성 결과가 이 예시와 글자 단위로 같아야 한다는 뜻은 아니다.
5. 검수·승인 후 정답/오답을 제출하고 `expected/attempt-cases.json`과 비교한다. 생성문항은 실제 optionId·정답에 맞춰 시험하며 참조ID를 그대로 제출하지 않는다.
6. 학생02 세션에서 학생01의 문서·문항·답안을 조회/변경하면 차단돼야 한다. 과목01과04는 이름이 같고 학점이 다르므로 이름 대신 ID로 연결한다.

## 자료

- `pdf/structures.pdf`, `pdf/testing.pdf`: 각3쪽, 페이지별 학습목표·단일 핵심 사실·예시. 직접 제작한 합성 자료.
- `expected/*-pages.json`: pypdf로 추출한 기준 텍스트와 핵심 인용. 문서/페이지/인용 연결 확인용.
- `pdf/invalid/`: 0바이트·손상·확장자위장·이미지전용·빈페이지·암호화·31페이지 PDF.
- `source_manifest.json`: 파일크기·SHA256·출처·테스트 목적. 암호화 예시의 암호는 `fixture-only-not-a-secret`이며 실제 계정 비밀이 아니다.
- 상한 바이트 입력은 [생성기](../../tools/week1/make_boundary_fixtures.py)로 로컬 생성한다. 기본10MiB는 미승인 추천값이며 테스트에서도 명시적으로 전달한다. 큰 경계 파일은 커밋하지 않는다.

## 합계 기대값

학생01 계획학점6, 학생02 계획학점3. 모두 `planned`이므로 이수학점·확정 비교과포인트로 더하지 않는다. 어떤 데이터도 실제 졸업 가능 판정을 의미하지 않는다.

## 재현

Python과 `reportlab`, `pypdf`, `pypdfium2`가 있는 환경에서:

```text
python tools/week1/build_fixtures.py --font <한국어를지원하는TrueType폰트경로>
python tools/week1/validate_fixtures.py
python -m unittest discover -s tests/week1 -v
```

한국어 TrueType폰트를 명시한다. 생성시 폰트를 PDF에 subset으로 넣으며 별도 폰트 파일은 배포하지 않는다. 배포된 PDF의 manifest 검증에는 재생성이 필요 없다. 폰트·라이브러리가 바뀌면 바이트 해시도 바뀔 수 있으므로 새 manifest와 함께 검토한다. 미리보기는 `tmp/week1-preview/`에 생성하며 검토용이고 Git에 넣지 않는다.
