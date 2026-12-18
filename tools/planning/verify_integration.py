"""SH07..09 reproducible real DB/API/browser runner. No mocks and no OpenAI calls.

Prerequisites: requirements-server-dev.txt, npm ci + npm run build in frontend,
Node >=22.22, Playwright and a Chrome/Chromium executable.
No shared/deployed data is modified. Logs exclude cookies, keys and HTTP bodies.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--node', default='node')
    parser.add_argument('--npm', default='npm.cmd' if os.name == 'nt' else 'npm')
    parser.add_argument('--playwright', required=True, help='Playwright package directory')
    parser.add_argument('--browser', required=True, help='Chrome/Chromium executable')
    parser.add_argument('--output', type=Path, default=ROOT / 'tmp/planning-integration')
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    sha = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    source_paths = ['domain', 'server', 'frontend/src', 'frontend/package.json',
                    'frontend/package-lock.json', 'tools/planning', 'tests/planning']
    dirty = subprocess.check_output(['git', 'status', '--porcelain', '--', *source_paths], cwd=ROOT, text=True)
    if dirty.strip():
        parser.error('Commit source changes first so the recorded SHA identifies the tested code')
    result = {'commit': sha, 'python': sys.version, 'clock': '2026-12-15T09:00:00+09:00',
              'executedAt': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
              'environment': 'local HTTP, actual SQLite/API/UI, synthetic data only',
              'openaiCalls': 0, 'checks': [], 'passed': False}
    env = {**os.environ, 'OPENAI_API_KEY': '', 'PYTHONIOENCODING': 'utf-8',
           'TRACKFIT_FRONTEND_DIST': str(ROOT / 'frontend/dist'), 'TRACKFIT_COMMIT_SHA': sha}
    if Path(args.node).is_file():
        env['PATH'] = str(Path(args.node).resolve().parent) + os.pathsep + env.get('PATH', '')

    def run(name, command, cwd=ROOT):
        with (output / f'{name}.txt').open('w', encoding='utf-8') as log:
            process = subprocess.run(command, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT)
        result['checks'].append({'name': name, 'command': command, 'exitCode': process.returncode})
        if process.returncode:
            raise RuntimeError(f'{name} failed; see {name}.txt')

    try:
        run('frontend', [args.npm, 'run', 'verify'], ROOT / 'frontend')
        result['frontendBuildSha256'] = {
            str(p.relative_to(ROOT / 'frontend/dist')): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (ROOT / 'frontend/dist').rglob('*') if p.is_file()}
        run('domain', [sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/planning', '-v'])
        run('api', [sys.executable, '-m', 'unittest', 'tests.server.test_planning_api', '-v'])
        with tempfile.TemporaryDirectory(prefix='trackfit-planning-', ignore_cleanup_errors=True) as folder:
            env['TRACKFIT_DATA_DIR'] = folder
            run('seed-first', [sys.executable, '-m', 'server.seed'])
            run('seed-second', [sys.executable, '-m', 'server.seed'])
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', 0))
                port = sock.getsockname()[1]
            url = f'http://127.0.0.1:{port}'
            with (output / 'server.txt').open('w', encoding='utf-8') as log:
                server = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'tools.planning.test_app:app',
                                           '--host', '127.0.0.1', '--port', str(port)], cwd=ROOT,
                                          env=env, stdout=log, stderr=subprocess.STDOUT)
                try:
                    for _ in range(100):
                        if server.poll() is not None:
                            raise RuntimeError('server stopped before becoming ready')
                        try:
                            with urllib.request.urlopen(url + '/api/health', timeout=1) as response:
                                if response.status == 200:
                                    break
                        except OSError:
                            time.sleep(.1)
                    else:
                        raise RuntimeError('server health timeout')
                    run('browser', [args.node, str(ROOT / 'tools/planning/browser.mjs'), url,
                                    args.playwright, args.browser, str(output), sha])
                finally:
                    server.terminate()
                    try:
                        server.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        server.kill()
                        server.wait()
        result['passed'] = True
    finally:
        (output / 'results.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
