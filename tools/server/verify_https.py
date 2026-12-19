"""Verify a deployed TLS origin, build SHA, secure session cookie and frontend assets.

This probe does not call OpenAI. Run smoke.py twice around a controlled deployment
restart to separately verify persistent storage. Never publish its private cookie state.
"""
import argparse
import http.cookiejar
import json
from pathlib import Path
import re
import sys
from urllib.parse import urljoin, urlparse
from urllib.request import build_opener, HTTPCookieProcessor, HTTPRedirectHandler, Request


class TLSRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        if urlparse(newurl).scheme != 'https':
            raise ValueError('HTTPS downgrade refused')
        return super().redirect_request(request, fp, code, message, headers, newurl)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base_url')
    parser.add_argument('--sha', required=True)
    parser.add_argument('--out', default='tmp/https-verification.json')
    args = parser.parse_args()
    origin = urlparse(args.base_url)
    if origin.scheme != 'https' or not origin.hostname or origin.username or origin.password or origin.path not in ('', '/') or origin.query or origin.fragment:
        parser.error('An HTTPS origin without credentials/path/query is required')
    base = args.base_url.rstrip('/')
    client = build_opener(TLSRedirects(), HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def get(path):
        with client.open(base + path, timeout=30) as response:
            return response.headers, response.read()
    _, raw = get('/api/health')
    health = json.loads(raw)
    if health['commitSha'] != args.sha:
        raise ValueError('Deployment SHA mismatch')
    if health.get('aiStatus') != 'READY':
        raise ValueError('Real AI adapter or server key is not ready')
    _, raw = get('/api/demo/students')
    students = json.loads(raw)
    payload = json.dumps({'studentId': students[0]['studentId']}).encode()
    with client.open(Request(base + '/api/demo/sessions', data=payload,
                             headers={'Content-Type': 'application/json'}), timeout=30) as response:
        session = json.load(response)
        cookies = response.headers.get_all('Set-Cookie', [])
    cookie = next((c for c in cookies if c.startswith('trackfit_session=')), '')
    attributes = {part.strip().lower() for part in cookie.split(';')[1:]}
    if not {'secure', 'httponly', 'samesite=lax', 'path=/api'} <= attributes:
        raise ValueError('Deployment session cookie flags are missing')
    if not session.get('scopeId') or 'ownerId' in session:
        raise ValueError('Unexpected session scope contract')
    _, restored = get('/api/demo/sessions/current')
    if json.loads(restored) != session:
        raise ValueError('Session cookie did not restore over HTTPS')
    headers, html = get('/')
    if headers.get_content_type() != 'text/html' or b'<div id="root"></div>' not in html:
        raise ValueError('Frontend index missing')
    assets = re.findall(r'(?:src|href)="(/assets/[^\"]+)"', html.decode())
    if not any(a.endswith('.js') for a in assets):
        raise ValueError('Frontend JavaScript missing')
    for asset in assets:
        headers, data = get(asset)
        if not data or headers.get_content_type() == 'text/html':
            raise ValueError('Frontend asset missing')
    for route in ['/roadmap', '/today', '/documents', '/quests', '/results']:
        if get(route)[1] != html:
            raise ValueError('Frontend deep link not served: ' + route)
    report = {'httpsOrigin': base, 'expectedSha': args.sha, 'health': health,
              'tlsCertificateValidation': 'stdlib default trust; no bypass',
              'secureCookieAndSessionRestore': True, 'frontendAssets': len(assets),
              'deepLinks': 5, 'openAiCalls': 0, 'persistenceRestartVerified': False,
              'fullBrowserLiveFlowVerified': False, 'passedInitialHttpsProbe': True}
    output = Path(args.out)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
