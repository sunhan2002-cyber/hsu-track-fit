# 원광 엔진 경계 기술 확인

- ADR-002의 원광 경계 `trackfit_pdf` 유지: 확인. 서버 HTTP/DB와 프런트는 수정하지 않았다.
- 식별자: `ownerId`와 `documentId/courseId/pageNumber`를 엔진에 전달하고 근거 검증 시 대조한다. `studentId`를 소유자로 대체하지 않는다.
- 공개 페이지 상태 `extractionStatus`의 저장·화면 노출은 재겸/기훈 확인이 필요하다. 기존 반환 필드는 유지했다.
- 이는 원광 담당 기술 확인이며 재겸·기훈 ACK와 팀장 승인을 대신하지 않는다.
