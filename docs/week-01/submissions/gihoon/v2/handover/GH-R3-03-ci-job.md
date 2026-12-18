# GH-R3-03 E2E 러너 CI 연결 제안 — 재겸 확인 요청

- 작성: 신기훈 담당 AI(Claude), 2026-12-18 KST
- 상태: **제안**. `.github/workflows/ci.yml`은 재겸 담당 파일이라 고치지 않았다. 재겸이 채택하기 전까지 CI 결과는 없다(확인불가).

## 현재 상태

- 재겸 `0d74bcb`의 `ci.yml`에는 `python`·`frontend`·`container` job이 있다.
- 재겸 브랜치에는 `frontend/`가 없어서 `frontend` job이 "검사하지 않음"으로 끝난다. 이 skipped를 통과로 보고하지 않는다.
- 러너 [`frontend/e2e/run.mjs`](../../../../../../frontend/e2e/run.mjs)에 필요한 것:
  - 서버 저장소: `server/app.py`, `tests/server/fakes.py`, `fixtures/week-01/pdf`
  - 서버 의존성: `requirements-server-dev.txt`
  - Node 24와 `npm ci`
  - 설치된 Chrome. GitHub `ubuntu-latest`에는 Chrome이 들어 있고, playwright-core가 `channel: "chrome"`으로 찾는다.
- 비밀값은 필요 없다. 가짜 모델을 쓰고, 키 자리에는 키가 아닌 표시 문자열을 넣는다. 실제 OpenAI 호출·유료 반복이 없다.
- 로컬 실행 시간은 약 40초다(빌드 포함, 2026-12-18 실측).

## 제안 job (서버와 프런트가 함께 있는 통합 트리에서만 의미가 있음)

```yaml
  e2e:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    needs: [python, frontend]
    steps:
      - uses: actions/checkout@v7
      - id: check
        run: if [ -f frontend/e2e/run.mjs ] && [ -f server/app.py ]; then echo "present=true" >> "$GITHUB_OUTPUT"; else echo "::notice::server와 frontend/e2e가 함께 있지 않음 - E2E 검사하지 않음(통과 아님)"; fi
      - if: steps.check.outputs.present == 'true'
        uses: actions/setup-python@v7
        with:
          python-version: "3.12"
          cache: pip
          cache-dependency-path: requirements-*.txt
      - if: steps.check.outputs.present == 'true'
        run: pip install -r requirements-server-dev.txt
      - if: steps.check.outputs.present == 'true'
        uses: actions/setup-node@v7
        with:
          node-version-file: frontend/.nvmrc
          cache: npm
          cache-dependency-path: frontend/package-lock.json
      - if: steps.check.outputs.present == 'true'
        working-directory: frontend
        run: npm ci && npm run e2e -- --python python --out e2e/out/ci
      - if: always() && steps.check.outputs.present == 'true'
        uses: actions/upload-artifact@v5
        with:
          name: e2e-results
          path: frontend/e2e/out/ci
```

## 재겸에게 질문

1. job을 같은 `ci.yml`에 둘지, 별도 파일로 둘지. 모든 PR에서 돌릴지, 통합 브랜치·main에서만 돌릴지.
2. 지금 E2E는 3개가 실패한다(GH-R3-01 범위 표식 대기, [제안](GH-R3-01-scope-contract.md)). 그래서 채택하면 빨간 상태로 시작한다. 실패를 숨기는 허용 목록은 만들지 않았다.
3. Action 버전(`@v7`, `@v5`)은 기존 `ci.yml` 표기를 따랐다. 재겸 manifest 기준으로 맞춰 달라.
