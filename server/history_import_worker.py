"""One-shot academic parser subprocess; stdout contains sanitized preview data only."""
import json
import sys

if sys.platform != 'win32':
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (256 * 1024 * 1024, 256 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CPU, (20, 20))

from .history_import import MAX_BYTES, preview, sheets
from .errors import ApiError

JOBS = {'preview': preview, 'sheets': sheets}

try:
    result = JOBS[sys.argv[2]](sys.stdin.buffer.read(MAX_BYTES + 1), 'history' + sys.argv[1])
except ApiError as error:
    result = {'status': error.status_code, 'error': error.code, 'message': error.message}
except Exception:
    result = {'status': 422, 'error': 'HISTORY_FILE_UNREADABLE', 'message': '파일 분석을 완료하지 못했습니다.'}
sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode('utf-8'))
