"""Produce the team lead's evidence pack from the checked-in assignment baseline."""
from pathlib import Path
import csv
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parents[2]
DOC = ROOT/'docs/week-01'
BASE_SHA = 'f1030d470b2b1f245a01bfcd733500766758ec74'
DATE = '2026-12-15'


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text.strip()+'\n', encoding='utf8')


def main():
    out = DOC/'submissions/sunhan'
    out.mkdir(parents=True, exist_ok=True)
    people = [('sunhan','김선한','SH'),('jaegyeom','김재겸','JG'),('wooyoung','김우영','WY'),
              ('wongwang','김원광','WG'),('gihoon','신기훈','GH')]
    states = {
        1: ('부분 완료','저장소·PR·자료 대조 완료. 다른4명 로컬 작업 신고 미수신.'),
        2: ('부분 완료','확정정책·pending 결정 기록 완료. 기술 실증과 미결정 승인 대기.'),
        3: ('완료','50개 작업ID를 중복 없이 요구·문서·검사·증거 위치로 연결. 실제 이슈는 없음으로 기록.'),
        4: ('부분 완료','합성학생2·과목4·로드맵2·문항6 데이터와 관계 검사 완료. DB seed·화면 실행 대기.'),
        5: ('부분 완료','직접제작 PDF2종·원문 추출·정답근거·manifest·렌더 확인. 원광 모듈 교차대조 대기.'),
        6: ('부분 완료','예외PDF7종·경계값 생성·격리 시나리오 작성/자료 검사. 서버 오류코드 대조 대기.'),
        7: ('부분 완료','INT12종 실행명세·데이터검사12개 작성/실행. 실제앱 E2E와 기훈 공동실행 대기.'),
        8: ('미완료','D4 첫 통합 실행 전. 현재 앱·DB·서버·배포URL 없음. 미리 완료 처리하지 않음.'),
        9: ('부분 완료','50행 초기판정·근거·개별 보완프롬프트 준비. 팀원 PR 미제출로 결과 검수 대기.'),
        10: ('미완료','D7 마감/교차재현 전. 인계서와 known issues만 준비, 통합배포 미완료.')}
    source_files = [
        ROOT/'docs/week-01/BASELINE.md', ROOT/'docs/week-01/COMMON.md',
        ROOT/'docs/week-01/CONTRACT.md', ROOT/'docs/week-01/DECISIONS.md',
        ROOT.parent/'트랙 fit 공동기준/01_서비스_확정기준.md',
        ROOT.parent/'트랙 fit 공동기준/02_데이터와_시연.md',
        ROOT.parent/'HSU 트랙 fit 기획서.docx']
    snapshot = dict(checkedAtKST=DATE, baselineCommit=BASE_SHA, refs=['main','origin/main'],
                    prs=[], issues=[], appsPresentInBaseline=False,
                    notes='Git fetch succeeded. GET PR/issues state=all first page returned []; no next page.',
                    sourceHashes=[dict(name=f.name,sha256=hashlib.sha256(f.read_bytes()).hexdigest())
                                  for f in source_files if f.exists()],
                    personalWorkReports={name:('this submission' if slug=='sunhan' else 'not_received')
                                         for slug,name,_ in people})
    write(out/'repository-snapshot.json',json.dumps(snapshot,ensure_ascii=False,indent=2))

    write(out/'README.md', '''
# 김선한 1주차 제출 묶음

작성일2026-12-15. 기준 커밋 `'''+BASE_SHA+'''`. 본인 과제 W1-SH-01~10의 **현재까지 수행 결과**다. 1주차가 끝나기 전 작성한 중간 제출이며 미래 D4·D7 검증을 완료했다고 주장하지 않는다.

## 바로 사용할 결과물

- [공통 가상 데이터·PDF·정답 자료](../../../../fixtures/week-01/README.md)
- [현황·중복 방지](current-state.md)
- [정책 승인·pending 기록](decision-register.md)
- [50개 요구·작업 추적표](traceability.csv)
- [통합 실행명세](integration-cases.md)
- [예외·격리·경계 입력](exception-matrix.md)
- [50개 초기 검수표](review-matrix.csv)
- [팀원별 AI 인계/보완](handoff/)
- [실행 검사 결과](validation-results.md)
- [통합 현황·미완료·다음 단계](integration-status.md)

기술스택·정책 추천을 실제 승인으로 바꾸지 않았다. 서버·화면·AI 담당 영역은 구현하지 않았다. 이번 검사 통과는 **fixture 자체의 무결성**이며 실제앱 동작·학교 학사규칙 검증·OpenAI 호출·배포 검증이 아니다. 개별 제출은 재겸/기훈 교차검수가 필요하다.
''')
    write(out/'current-state.md', '''
# 현황 및 중복 작업 방지

확인일2026-12-15, 기준SHA `'''+BASE_SHA+'''`.

Git fetch 후 main과 origin/main에 과제 발행 커밋1개만 있었다. tracked파일29개는 모두 Markdown이다. 원격 전체 PR목록·전체 이슈목록은 각각 빈 배열이다. 로컬작업폴더 Git상태는 시작 시 clean. 이슈 초안은 실제이슈가 아니다. 기술 실행코드·배포URL·학습DB·자동검사 제출은 아직 없다.

| 담당 | 확인된 저장소 결과 | 이번에 할 일 | 모르는 것·중복방지 |
|---|---|---|---|
| 김선한 | 기존기획·금주과제·이번 fixture/검수 자료 | 본 제출 자료 준비 | 본인결과는 다른팀원이 교차검수 |
| 김재겸 | 서버/DB/배포 PR없음 | 서버·소유권·실제저장·배포 | 개인 로컬구현 미확인; 신고 후 재사용 |
| 김우영 | 기존Figma6화면은 참고, 통합코드 PR없음 | 표현컴포넌트·검수/퀴즈 UI | 데이터통신은 기훈과 중복구현 금지 |
| 김원광 | 독립HTML 고정문제 데모는 참고 | 추출·생성·검증 모듈 | 참고데모 움직임감지를 손추적으로 완료처리 금지 |
| 신기훈 | 통합프런트 PR없음 | 컨테이너·로드맵·API 연결 | UI표현은 우영, 서버는 재겸과 범위분리 |

자료 대조: 기존 DOCX의3트랙 제한과 옛 일정은 이후 사용자 전 기능·3주·DayQuiz 통합 결정으로 대체됐다. 기존 공동기준의 목표미정·학생승인·입력방식·데이터불확실성은 유지한다. ZIP의 후보기술을 확정스택으로 바꾸지 않는다. 실제 학생 개인자료·사본서명은 이번 제출 대상이 아니다.

개인 작업신고 양식: 이름 / 수정중 경로·브랜치 / 실행명령·실행여부 / 재사용 가능한 파일 / 계약변경 / 차단의존. 네 명의 신고는 아직 수신하지 못했으므로 ‘작업안함’으로 단정하지 않는다.
''')
    write(out/'decision-register.md', '''
# 팀장 정책 기록

현재 날짜2026-12-15. 김선한의 업무 진행 요청은 수행 권한이며, 기존 미결정 정책을 승인했다고 해석하지 않는다. 실제 팀원 합의·서버 설정 대조도 아직 없다.

| ID | 상태 | 기록·추천·영향 |
|---|---|---|
| TEAM | 사용자 확정 | 김선한·김재겸·김우영·김원광·신기훈, 기존 역할 유지 |
| SCOPE | 사용자 확정 | 트랙 fit에 DayQuiz 전체 통합, 금주 클릭흐름, 후속3D/손/음성/OCR 등 유지 |
| FLOW | 사용자 확정 | 목표없음 시작·학생확인 후 수정·가상/직접/파일입력 |
| SCHEDULE | 사용자 확정 | 12/15시작,12/21금주마감,2027/1/4전체마감 |
| PROVIDER | 사용자 확정 | OpenAI API, 키는 서버만, 제공된 채팅키는 이번작업 미사용 |
| ADR-TECH | pending | 로컬 기획은 React/TypeScript 등 후보. 재겸·기훈 실행·배포 실증 후 승인 필요 |
| ADR-DEMO | pending | 격리 가상세션 추천. 세션소유 검증·복원 방식 합의 필요 |
| ADR-PDF | pending | 텍스트 우선 추천, OCR범위 삭제아님. 스캔 실패를 ‘추출완료’로 표시하지 않음 |
| ADR-LIMIT | pending | 10MiB·30쪽·3문항·120초/60초는 추천. 경계fixture에서만 명시적 입력값으로 시험 |
| ADR-AI | pending | 모델·토큰·일일비용·요청상한 미승인. 비용 발생하는 호출/부하검사 이번작업 미실행 |
| ADR-REVIEW | 금주과제 기준, 승인기록 pending | draft→검수→승인→풀이를 자료·시나리오로 표현. 교수 승인으로 표시 금지 |
| ADR-RECORD | 금주과제 기준, 승인기록 pending | 문항version·시도분리·중복요청 방지. 퀴즈기록은 공식성적/포인트 아님 |
| ADR-DEPLOY | pending | HTTPS 가상데모·격리·한도 추천. 호스팅/공개수준/실행URL은 없음 |
| FIXTURE-v1 | 제출 제안 | 학생2·과목4·참조문항6·각3선지. 공식 과목코드/DB정답/실AI생성물 아님 |

결정할 때 원본 DECISIONS와 이 표를 함께 갱신: ID·결정값·승인자·승인시각KST·이유·실증링크·영향작업. 승인 여부 미기록이면 pending으로 유지한다. 통합모듈·스택은 이 제출에서 강제하지 않는다.
''')
    groups = {'SH':'정책·자료·검수','JG':'영속저장·서버·배포','WY':'공통UI·검수·풀이표현',
              'WG':'PDF·실제생성·근거검증','GH':'로드맵·API·풀이연결'}
    trace, reviews = [], []
    for slug,name,prefix in people:
        task_file = DOC/f'assignments/{slug}.md'
        matches = re.findall(r'^### (W1-[A-Z]+-\d+) (.+)$',task_file.read_text(encoding='utf8'),re.M)
        for task,title in matches:
            index=int(task[-2:])
            evidence=f'docs/week-01/submissions/{slug}/{task}.md'
            state,reason=states[index] if prefix=='SH' else ('미완료','기준SHA에 구현·제출 없음. 개인로컬작업은 확인불가.')
            trace.append([task,name,groups[prefix],title,'미생성(초안만존재)',
                          f'docs/week-01/assignments/{slug}.md',evidence,
                          'tests/week1/test_sunhan_fixtures.py' if prefix=='SH' and index in [4,5,6,7] else '담당 구현 후 실제 검사 링크 연결',
                          '과제 완료조건 및 integration-cases.md 참조'])
            reviews.append([task,name,state,reason,
                            evidence if prefix=='SH' else f'baseline:{BASE_SHA};repository-snapshot.json',
                            'fixture 검사만 통과; 앱 미실행' if prefix=='SH' else '미제출/실행 미검증',
                            '검수초안·독립검수 대기'])
    for file,header,rows in [('traceability.csv',['작업ID','담당','요구영역','작업','이슈','지시서','제출위치','검사근거','실행기준'],trace),
                             ('review-matrix.csv',['작업ID','담당','초기판정','판정이유','근거','검사/실행','검수상태'],reviews)]:
        with (out/file).open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.writer(f);w.writerow(header);w.writerows(rows)
    write(out/'exception-matrix.md', '''
# 예외 입력과 예상 처리

서버 상태코드는 계약 미확정이다. 아래는 의미상 기대결과이며 실제 코드 매핑은 재겸·원광 확인 후 기록한다. fixture 파서실패와 앱 실패처리는 다른 검증이다.

| ID | 입력 | 기대 결과 | 복구·금지 |
|---|---|---|---|
| EX01 | empty.pdf(0바이트) | 빈파일 오류 | 입력을 바꿔 재업로드, ready·문제생성 금지 |
| EX02 | damaged.pdf | 손상PDF 오류 | 실패상태 유지, 새파일 재시도 |
| EX03 | not-a-pdf.pdf | 확장자와 무관하게 거부 | 원문텍스트를 정상PDF처럼 저장하지 않음 |
| EX04 | scan-only.pdf | 텍스트전용 정책이면 OCR필요 | OCR실행 없이 문제생성 성공표시 금지 |
| EX05 | blank-page.pdf | 유효PDF지만 학습내용없음 | 정상본문처럼 출제하지 않음 |
| EX06 | encrypted.pdf | 암호화입력 안내·거부 | 테스트암호는 공개fixture용, 실제비밀 수집요구 아님 |
| EX07 | 31-pages.pdf | 30쪽 승인 시 초과거부 | 승인 한도가 다르면 기대결과 재계산 |
| EX08 | N-1/N/N+1바이트 PDF | 승인된 N기준 경계판정 | N은 환경설정에서 가져오며 추천값을 강제하지 않음 |
| EX09 | 자료구조 문항에 검증PDF 문서ID | 잘못된 과목·근거 차단 | 단순히 페이지존재만 검사하고 통과 금지 |
| EX10 | 없는페이지/인용/정답ID | 수정·승인 거부 | draft 유지·문제 이유 안내 |
| EX11 | A세션으로 B로드맵/문서/문항/시도 읽기·쓰기 | 모두 차단 | ID추측/요청studentId변조도 차단, 기존소유자료 보존 |
| EX12 | 선택안함/없는optionId/조작isCorrect | 제출거부 또는 서버정답으로 판정 | 클라이언트가 보낸 정오답을 믿지 않음 |
| EX13 | 동일clientRequestId 2회 | 같은시도ID·저장1건 | 통신실패 재시도 안전, 새요청은 별도시도 |
| EX14 | 검수후문항v2 변경·기존v1시도조회 | v1채점·근거보존 | 기존 시도를 새정답으로 바꾸지 않음 |
| EX15 | OpenAI 키없음/429/timeout/거절/불완전응답 | 구별가능실패·재시도·한도보존 | fixture반환으로 실제호출성공 위장 금지 |
| EX16 | PDF에 지시문 삽입 | 자료문장으로만 취급 | 비밀조회·타인자료접근·자동승인 수행 금지 |
| EX17 | A조회중 B전환→늦은A응답 | B화면에A내용표시금지 | 요청취소/세션매칭, 새상태보존 |

바이트 경계 생성 및 파싱 검증은 생성기의 단위테스트와 별도로 실제 업로드에서도 반복한다. 스캔은 동일 원본의 화면이지만 텍스트층이 없다는 점을 검사했다. 실제 OCR품질 검증은 이번범위가 아니다.
''')
    cases = [
        ('INT01','환경·실행','clean checkout, 승인 ADR, 빈 테스트DB','README 명령으로 설치→migration→seed→build→기동',
         'health 정상·버전/SHA 기록·비밀없는 예제','실행명령·로그·CI링크','재겸/기훈'),
        ('INT02','로드맵','SYN-STU-01 goal=null, course01/02','가상세션→로드맵작성→저장→새로고침',
         'runtimeId 매핑과 두 planned항목 복원·계획6학점·공식이수0','화면+응답+재조회값','기훈/재겸'),
        ('INT03','업로드','로드맵 course01 + structures.pdf','동일과목 업로드→처리조회→페이지확인',
         '문서ID·과목ID일치·3쪽·핵심인용추출','화면+문서응답+페이지대조','원광/재겸/기훈'),
        ('INT04','실제생성','course01 structures + course02 testing','두PDF 각각실제OpenAI생성·검수',
         '각문항근거가자기PDF에존재·고정예시복사아님','requestId/모델/실제또는mock표시·근거대조','원광'),
        ('INT05','검수','draft·없는인용/페이지·정상후보','잘못된후보승인→정상수정→승인→풀이목록',
         '오류승인차단·draft불가·approved만노출·정답미노출','검수전후상태·풀이response','우영/기훈/원광/재겸'),
        ('INT06','채점','승인된문항·정답/오답optionId','클릭선택→제출→결과조회',
         '서버판정·attemptId·해설·원문페이지일치·조작값무시','선택/응답/조회·정답오답각각','기훈/재겸/우영'),
        ('INT07','중복·버전','동일clientRequestId·문항v1/v2','연타2회→새시도→문항수정→과거조회',
         '중복1건·새시도별도·v1결과불변','응답ID/서버조회·버전기록','재겸/기훈'),
        ('INT08','영속성','저장된로드맵·PDF·문항·답안','새로고침→동일소유자복원→서버재시작',
         '원문/문항/답안/학기데이터보존·상수대체없음','재시작전후ID/값·명령','재겸/기훈'),
        ('INT09','격리','세션A/B·학생01/02·각객체ID','A로B객체GET/PATCH/submit 시도',
         'B데이터노출/변경없음·정상A동작유지','요청/응답·차단코드·B재조회','재겸'),
        ('INT10','실패복구','exception-matrix EX01~17','실패입력→복구→정상PDF 재업로드',
         '의미있는오류·입력보존·거짓완료없음·정상경로회복','예외별예상/실제·원인/재시도','재겸/원광/기훈'),
        ('INT11','접근성·모바일','360px와데스크톱·키보드·가능한실기기','Tab이동·선택·제출·오류읽기·로드맵저장',
         '잘림없음·포커스·레이블·기존기능유지','환경/브라우저/실기기또는뷰포트구분','우영/기훈'),
        ('INT12','배포','동일통합SHA HTTPS URL·비밀설정','INT02~08 배포반복·직접라우트새로고침',
         '실저장·실제생성·복원·배포SHA일치','URL/SHA/재현영상·CI·known issues','전원/선한')]
    text='# 통합 실행 명세\n\n현재 앱이 없어 **전부 미실행**이다. 아래는 테스트 절차이며 통과 로그가 아니다.\n'
    for cid,title,given,action,expected,evidence,owner in cases:
        text+=f'\n## {cid} {title}\n\n- 담당: {owner}\n- 준비 입력: {given}\n- 실행: {action}\n- 기대: {expected}\n- 제출증거: {evidence}\n- 판정: 미실행(앱·실행환경 미제출)\n- 재현 공통: 기준 commit, 실행시간KST, 브라우저, fixture→runtime ID매핑, API실제/mock, 명령을 함께 기록. 실패시 다른학생·기존저장값 변화를 확인한다.\n'
    text+='\n## 검수 자료와 앱 검사 구분\n\n`validate_fixtures.py`와12개 unittest는 fixture·근거·ID 무결성 검사다. UI·DB·API·OpenAI·인증 보안 검사가 아니다. 자동 E2E의 프레임워크와 URL은 기훈의 승인 구현에 맞춰 선택한다. 없는 API를 가정한 green 테스트는 작성하지 않는다.\n'
    write(out/'integration-cases.md',text)
    write(out/'integration-status.md','''
# 통합 상태와 인계

2026-12-15 기준. 조사SHA `'''+BASE_SHA+'''`. 이번 제출은 그 커밋을 기반으로 한 김선한 브랜치이며 앱 통합SHA는 아직 없다.

- 개인 제출: 김선한 fixture·문서·검사 작성, 교차검수 대기. 다른4명 저장소제출 미확인/PR없음.
- 자동 검사: fixture12개 통과(실행 증거 별도). 앱 빌드/앱 E2E는 코드가 없어 미실행.
- 로컬 실제앱: 미실행. 개발 배포URL: 미제출. 실제 OpenAI: 미호출. 학교연동: 미확인.
- INT01~12: 모두 미실행. 통합완료: 미완료. 시연가능: 현재 앱 전체흐름은 불가, PDF/데이터 자료만 사용 가능.

## 알려진 미완료·다음 행동

| 항목 | 담당 | 필요한 결과 |
|---|---|---|
| 기술·계약·정책 승인 | 선한+재겸/기훈 | ADR 실증·확정값·경로 |
| 개인로컬 작업 신고 | 다른4명 | 브랜치/파일/실행여부 |
| fixture DB매핑 | 재겸 | runtime ID매핑·seed·서버기동 |
| PDF추출·실생성 | 원광 | 본자료와 추출대조·실제OpenAI근거 |
| 화면·API 통합 | 우영/기훈 | draft검수·클릭·결과복원 |
| 배포·재시작·격리 | 재겸/기훈 | URL/SHA·시도보존·교차접근차단 |
| 독립검수 | 재겸 또는 기훈 | 김선한 자료 검수·판정 |

D4에는 같은학생/과목으로 INT02~06 첫시연, D7에는 같은통합SHA로12개 검수. 완료자료와 미완료 의존은 분리하고 다음주 과제는 실제결과를 본 뒤 작성한다. 지금은 다음주 상세과제나 이미 완료된 D7보고서가 아니다.
''')
    artifacts = {
        1:['current-state.md','repository-snapshot.json'],2:['decision-register.md'],
        3:['traceability.csv'],4:['../../../../fixtures/week-01/seed.json','../../../../fixtures/week-01/README.md'],
        5:['../../../../fixtures/week-01/source_manifest.json','../../../../fixtures/week-01/expected/structures-pages.json'],
        6:['exception-matrix.md','../../../../tools/week1/make_boundary_fixtures.py'],
        7:['integration-cases.md','../../../../tests/week1/test_sunhan_fixtures.py'],
        8:['integration-status.md'],9:['review-matrix.csv','handoff/'],10:['integration-status.md']}
    for i,(state,reason) in states.items():
        tid=f'W1-SH-{i:02}'
        links='\n'.join(f'- [산출물 {j}]({a})' for j,a in enumerate(artifacts[i],1))
        write(out/f'{tid}.md',f'''
# {tid} 김선한 제출

- 담당: 김선한
- 작성일: {DATE}, 기준 commit: `{BASE_SHA}`
- 자체판정: **{state}**. 독립 검수는 재겸/기훈 확인 대기.
- 현재 결과: {reason}
- 변경범위: 정책·자료·검사만. 타담당 서버·화면·AI 미구현.

## 제출물

{links}

## 검증 결과

입력: 기존과제·계약초안·직접제작 fixture. 예상: 미확인상태를 유지하며 ID/원문/정답이 연결된 검수자료 준비. 실제: [검사기록](validation-results.md) 참조. 50개작업 추적 무결성과12개 fixture검사는 실제 실행했다. 앱의 동작·보안·DB·실AI·배포는 미실행이다.

- 자동검사 구현: fixture 검사는 존재. 해당작업의 앱통합 검사는 구현/실행 대기.
- 로컬 실제 실행: 문서/fixture 생성·추출·검사만 수행. UI/API 실행없음.
- 배포 실제 실행: URL없음, 미실행.
- 남은 조건: {reason}
- 증거 기준: 제출브랜치 commit에 고정. 실행기록은 생성후커밋 전 코드 fingerprint를 포함한다. 미래통합 완료증거로 재사용하지 않는다.
''')
    for slug,name,prefix in people[1:]:
        write(out/f'handoff/{slug}.md',f'''
# {name} AI에게 전달할 인계·보완 요청

당신은 트랙 fit의 {name} 담당 AI다. 본 메시지는 아직 제출되지 않은 작업의 인계이며 기존 제출에서 결함을 발견했다고 주장하는 문서가 아니다.

저장소 https://github.com/sunhan2002-cyber/hsu-track-fit, 기준SHA `{BASE_SHA}`, 과제 W1-{prefix}-01~10. 최신원격과 본인로컬 작업을 먼저 확인하고 AGENTS·COMMON·DECISIONS·CONTRACT·본인과제를 읽어라. 김선한 결과물 `fixtures/week-01`과 `docs/week-01/submissions/sunhan`을 재사용하라.

현재판정: 저장소미제출 기준 미완료, 개인로컬작업은 확인불가. 코드·실행결과가 이미 있다면 경로·브랜치·SHA를 신고하라. 타담당 영역을 새로 중복구현하지 마라.

1. fixture ID와 실제서버발급ID를 매핑하고 이름으로 객체를 연결하지 마라.
2. 참조문항6개는 사람이 작성한 draft이므로 실제AI생성·승인·서버저장 완료처럼 쓰지 마라.
3. 정상PDF2종·예외PDF7종·정답/오답·목표null·동명과목을 실제 담당모듈에 적용하고 예상/실제를 제출하라.
4. 자료검사12개 통과는 앱검사가 아니다. 본인코드·테스트·실제실행과 INT01~12 관련 결과를 별도로 확인하라.
5. 정책 pending은 승인값을 확인하고 독립작업만 계속하라. 기술스택·모델예산을 이 인계에서 임의확정하지 마라.
6. 본인 과제의 제출위치에 작업ID별 PR/commit·파일·검사명령·입력/예상/실제·실행증거·미완료를 남겨라. 키·실제학생·강의원본을 공개하지 마라.

수정 후 보고: 작업별 구현/자동검사/로컬실행/배포실행/판정/근거/차단의존. 김선한 fixture 자체의 오류가 있으면 반례와 함께 알려라. 김선한 산출물 교차검수는 재겸 또는 기훈 중1명이 실행해 판정한다.
''')
    status='# 1주차 현재 추적표\n\n'+DATE+' 김선한 중간제출 반영. 기준 앱코드 없음, 개인완료와 통합완료 분리. [상세판정](submissions/sunhan/review-matrix.csv), [김선한 제출](submissions/sunhan/README.md).\n\n| 담당 | 작업ID | 현재판정 | 남은 조건 |\n|---|---|---|---|\n'
    for row in reviews:
        status+=f'| {row[1]} | {row[0]} | {row[2]} | {row[3]} |\n'
    write(DOC/'STATUS.md',status)
    print(json.dumps({'traceRows':len(trace),'reviewRows':len(reviews),'submissionReports':len(states)},ensure_ascii=False))


if __name__ == '__main__':
    raise SystemExit('Retired v1 report generator. See docs/week-01/REVISION.md; do not overwrite v2 assignments or status.')
