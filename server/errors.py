"""오류 응답은 항상 {code, message, requestId, details}다(CONTRACT v0.1)."""
from starlette.exceptions import HTTPException


class ApiError(HTTPException):
    # HTTPException을 상속해야 FastAPI가 본문 읽기 도중의 오류(413)를 400으로 바꾸지 않는다.
    def __init__(self, status, code, message, details=None):
        super().__init__(status_code=status, detail=message)
        self.code = code
        self.message = message
        self.details = details


def not_found(what="RESOURCE"):
    # 다른 세션의 자료도 같은 404로 답해 존재 여부를 알리지 않는다.
    return ApiError(404, f"{what}_NOT_FOUND", "요청한 자료를 찾을 수 없습니다.")
