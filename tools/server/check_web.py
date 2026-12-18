"""실행 중인 서버가 빌드된 화면을 실제로 제공하는지 확인한다(표준 라이브러리만 사용). 하나라도 다르면 종료 코드 1.

    python tools/server/check_web.py http://localhost:8000 [예상 커밋 SHA]
서버는 모르는 경로에 index.html을 돌려주므로, 자산은 200만 보지 않고 HTML이 아닌지도 본다.
"""
import json
import re
import sys
from urllib.error import URLError
from urllib.request import urlopen

ROUTES = ("/roadmap", "/today", "/documents", "/quests", "/results")


def get(url):
    try:
        with urlopen(url, timeout=30) as response:
            return response.headers.get_content_type(), response.read()
    except URLError as error:  # HTTPError 포함
        sys.exit(f"실패: {url} → {error}")


def main(base, expected_sha=None):
    kind, index = get(base + "/")
    assets = re.findall(r'(?:src|href)="(/assets/[^"]+)"', index.decode())
    if kind != "text/html" or '<div id="root"></div>' not in index.decode() or not any(a.endswith(".js") for a in assets):
        sys.exit(f"실패: / 가 빌드된 화면이 아닙니다({kind}, 자산 {assets})")
    print(f"OK / → index.html {len(index)}바이트")
    for path in assets:
        kind, body = get(base + path)
        if kind == "text/html" or not body:
            sys.exit(f"실패: {path} 파일이 없습니다({kind}, {len(body)}바이트)")
        print(f"OK {path} → {kind} {len(body)}바이트")
    for path in ROUTES:
        if get(base + path)[1] != index:
            sys.exit(f"실패: {path} 직접 접속이 화면을 돌려주지 않습니다")
        print(f"OK {path} 직접 접속")
    sha = json.loads(get(base + "/api/health")[1])["commitSha"]
    if expected_sha and sha != expected_sha:
        sys.exit(f"실패: 실행 중인 코드는 {sha}, 예상은 {expected_sha}")
    print(f"OK /api/health commitSha={sha}")


if __name__ == "__main__":
    main(sys.argv[1].rstrip("/"), *sys.argv[2:3])
