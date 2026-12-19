"""Run the verified local synthetic/fake-model demo, never the real OpenAI adapter."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--skip-build', action='store_true', help='Use an already verified frontend/dist')
    parser.add_argument('--smoke-check', action='store_true', help='Check health and a frontend route, then stop')
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error('port must be 1024..65535')
    root = Path(__file__).resolve().parents[1]
    if not args.skip_build:
        subprocess.run(['npm.cmd' if os.name == 'nt' else 'npm', '--prefix', 'frontend', 'run', 'build'],
                       cwd=root, check=True)
    if not (root / 'frontend/dist/index.html').is_file():
        parser.error('Build frontend/dist before using --skip-build')
    env = dict(os.environ, PYTHONPATH=str(root), PYTHONUTF8='1',
               OPENAI_API_KEY='meeting-demo-placeholder-not-a-key',
               TRACKFIT_DATA_DIR=str(root / '.data/meeting-demo'),
               TRACKFIT_FRONTEND_DIST=str(root / 'frontend/dist'), TRACKFIT_COOKIE_SECURE='false',
               TRACKFIT_COMMIT_SHA=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
               TRACKFIT_E2E_CLOCK='2026-12-17T09:00:00+09:00', TRACKFIT_E2E_PROTOTYPE_SCOPE_MARKER='')
    subprocess.run([sys.executable, '-m', 'server.seed'], cwd=root, env=env, check=True)
    print(f'Meeting demo: http://127.0.0.1:{args.port} - synthetic students/PDF, FAKE model, no OpenAI calls.', flush=True)
    print('Data persists in .data/meeting-demo. Stop with Ctrl+C.', flush=True)
    process = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'fixture_app:app', '--app-dir', 'frontend/e2e',
                                '--host', '127.0.0.1', '--port', str(args.port)], cwd=root, env=env)
    try:
        if args.smoke_check:
            base = f'http://127.0.0.1:{args.port}'
            for attempt in range(50):
                try:
                    with urlopen(base + '/api/health', timeout=1) as response:
                        health = response.read().decode()
                    break
                except OSError:
                    if attempt == 49 or process.poll() is not None:
                        raise
                    time.sleep(0.1)
            with urlopen(base + '/quests', timeout=2) as response:
                if response.status != 200 or b'<html' not in response.read():
                    raise RuntimeError('Frontend route not served')
            print('SMOKE PASS: /api/health, /quests; fake model; ' + health)
            return 0
        return process.wait()
    except KeyboardInterrupt:
        return 0
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)


if __name__ == '__main__':
    raise SystemExit(main())
