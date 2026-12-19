"""실행 중인 서버의 저장·복원을 실제 HTTP로 확인한다(표준 라이브러리만 사용).

1회차: 세션→로드맵 저장→PDF 업로드·추출→상태 파일 기록.  2회차(서버 재시작 뒤): 같은 자료가 그대로인지 비교.
    python tools/server/smoke.py http://localhost:8000
상태 파일에는 세션 쿠키가 들어 있으므로 Git에서 제외된 tmp/에 둔다.
"""
import argparse
import json
from pathlib import Path
import sys
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]


class Client:
    def __init__(self, base, cookie=None):
        self.base, self.cookie = base.rstrip("/"), cookie

    def call(self, method, path, body=None, content_type="application/json", expect=200):
        data = body if isinstance(body, bytes) else None if body is None else json.dumps(body).encode()
        request = Request(self.base + path, data=data, method=method, headers={"Content-Type": content_type})
        if self.cookie:
            request.add_header("Cookie", self.cookie)
        try:
            with urlopen(request, timeout=30) as response:
                status, text, cookie = response.status, response.read(), response.headers.get("Set-Cookie")
        except HTTPError as error:
            status, text, cookie = error.code, error.read(), None
        if status != expect:
            sys.exit(f"실패: {method} {path} → {status} (예상 {expect}) {text.decode(errors='replace')[:300]}")
        if cookie:
            self.cookie = cookie.split(";")[0]
        print(f"OK {method} {path} → {status}")
        return json.loads(text) if text else None


def first_run(client, state):
    health = client.call("GET", "/api/health")
    client.call("GET", "/api/roadmaps", expect=401)
    client.call("POST", "/api/demo/sessions", {"studentId": "SYN-STU-01"}, expect=201)
    plan = client.call("GET", "/api/roadmaps")[0]
    items = [{k: v for k, v in i.items() if k != "recognitionStatus"} for i in plan["items"]][1:]
    url = f"/api/roadmaps/{plan['roadmapId']}"
    client.call("PATCH", url, {"expectedVersion": 1, "items": items})
    client.call("PATCH", url, {"expectedVersion": 1, "items": items}, expect=409)
    issues = client.call("POST", url + "/checks", {})["checks"]["issues"]
    assert [i["code"] for i in issues] == ["REQUIRED_COURSE_MISSING"], issues
    pdf = (ROOT / "fixtures/week-01/pdf/structures.pdf").read_bytes()
    body = (b'--b\r\nContent-Disposition: form-data; name="courseId"\r\n\r\nSYN-COURSE-01\r\n'
            b'--b\r\nContent-Disposition: form-data; name="file"; filename="structures.pdf"\r\n\r\n' + pdf + b"\r\n--b--\r\n")
    queued = client.call("POST", "/api/documents", body, "multipart/form-data; boundary=b", 202)
    for _ in range(40):
        job = client.call("GET", f"/api/jobs/{queued['jobId']}")
        if job["status"] in ("succeeded", "failed"):
            break
        time.sleep(1)
    assert job["status"] == "succeeded", job
    paths = ["/api/students/me", url, f"/api/documents/{queued['documentId']}"]
    saved = {p: client.call("GET", p) for p in paths}
    stranger = Client(client.base)
    stranger.call("POST", "/api/demo/sessions", {"studentId": "SYN-STU-01"}, expect=201)
    for path in paths[1:]:
        stranger.call("GET", path, expect=404)
    state.parent.mkdir(parents=True, exist_ok=True)
    state.write_text(json.dumps({"cookie": client.cookie, "saved": saved}), encoding="utf-8")
    print(f"\n저장 확인 완료(commit {health['commitSha']}, AI {health['aiStatus']}). 서버를 재시작하고 한 번 더 실행하세요.")


def second_run(client, state):
    data = json.loads(state.read_text(encoding="utf-8"))
    client.cookie = data["cookie"]
    for path, before in data["saved"].items():
        if client.call("GET", path) != before:
            sys.exit(f"실패: {path} 내용이 재시작 전과 다릅니다")
    state.unlink()
    print("\n재시작 뒤에도 같은 세션·로드맵·문서가 복원됐습니다.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("url")
    parser.add_argument("--state", type=Path, default=ROOT / "tmp/smoke-state.json")
    options = parser.parse_args()
    (second_run if options.state.exists() else first_run)(Client(options.url), options.state)
