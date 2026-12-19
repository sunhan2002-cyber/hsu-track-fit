"""HTTP 요청·응답 모양. OpenAPI(docs/contracts/week1-v1/openapi.json)는 여기서 만들어진다."""
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

Text = Annotated[str, Field(min_length=1, max_length=2000)]
Id = Annotated[str, Field(min_length=1, max_length=100)]


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SessionRequest(Request):
    studentId: Id


class ItemInput(Request):
    itemId: Id | None = None
    courseId: Id
    term: Id
    kind: Id = "course"
    status: Id = "planned"


Items = Annotated[list[ItemInput], Field(max_length=200)]


class RoadmapCreate(Request):
    items: Items = []


class RoadmapUpdate(Request):
    expectedVersion: int
    items: Items


class CheckRequest(Request):
    maxCredits: Annotated[float, Field(ge=0, le=100)] | None = None
    remainingTerms: Annotated[int, Field(ge=0, le=20)] | None = None


class GenerateRequest(Request):
    pageNumbers: Annotated[list[int], Field(min_length=1, max_length=30)]


class Option(Request):
    optionId: Id
    text: Text


class Source(Request):
    pageNumber: int
    quote: Text


class QuestEdit(Request):
    expectedVersion: int
    objective: Text = None
    prompt: Text = None
    options: Annotated[list[Option], Field(max_length=10)] = None
    correctOptionId: Id = None
    explanation: Text = None
    sources: Annotated[list[Source], Field(max_length=10)] = None


class ApproveRequest(Request):
    expectedVersion: int


class AttemptRequest(BaseModel):
    # 클라이언트가 isCorrect 등을 함께 보내도 무시한다. 채점은 서버가 한다.
    model_config = ConfigDict(extra="ignore")
    questId: Id
    questVersion: int
    selectedOptionId: Id
    clientRequestId: Id


class Error(BaseModel):
    code: str
    message: str
    requestId: str
    details: Any = None


class Health(BaseModel):
    status: Literal["ok"]
    commitSha: str
    policyVersion: str
    migrations: list[str]
    aiStatus: str


class Student(BaseModel):
    model_config = ConfigDict(extra="allow")
    studentId: str
    cohortYear: int | None
    term: str | None = None
    collegeId: str | None
    trackIds: list[str] | None
    goal: str | None
    isSynthetic: bool


class Session(BaseModel):
    student: Student
    scopeId: str = Field(description="비밀이 아닌 세션 범위 표식. 새 세션이면 바뀌고 학생 전환·재시작에는 그대로다. 인증에 쓰지 않는다.")


class Course(BaseModel):
    model_config = ConfigDict(extra="allow")
    courseId: str
    title: str
    credits: float
    sourceStatus: str
    applicabilityStatus: str


class Catalog(BaseModel):
    courses: list[Course]
    rules: list[dict[str, Any]]
    calendar: list[dict[str, Any]]


class Item(BaseModel):
    itemId: str
    courseId: str
    term: str
    kind: str
    status: str
    recognitionStatus: str


class Roadmap(BaseModel):
    roadmapId: str
    studentId: str
    version: int
    sourceRoadmapId: str | None
    updatedAt: str
    items: list[Item]


class Checks(BaseModel):
    """checks·progress는 docs/contracts/planning-domain-v1.md의 도메인 결과 그대로다."""
    studentId: str
    roadmapId: str
    version: int
    checks: dict[str, Any]
    progress: dict[str, Any]


class Today(BaseModel):
    studentId: str
    roadmapId: str
    version: int
    today: dict[str, Any]


class Queued(BaseModel):
    documentId: str
    jobId: str
    status: str


class DocumentSummary(BaseModel):
    documentId: str
    studentId: str
    courseId: str
    filename: str
    byteSize: int
    status: Literal["uploaded", "extracting", "ready", "failed"]
    failureCode: str | None
    canRetry: bool
    createdAt: str


class Page(BaseModel):
    pageNumber: int
    text: str


class Document(DocumentSummary):
    pages: list[Page]


class Job(BaseModel):
    jobId: str
    documentId: str
    stage: Literal["extract", "generate"]
    status: Literal["queued", "running", "succeeded", "failed"]
    errorCode: str | None
    questIds: list[str]
    createdAt: str
    finishedAt: str | None


class QuestReview(BaseModel):
    questId: str
    version: int
    studentId: str
    courseId: str
    documentId: str
    objectiveId: str
    objective: str
    prompt: str
    options: list[Option]
    correctOptionId: str
    explanation: str
    sources: list[Source]
    status: Literal["draft", "approved"]
    validationErrors: list[str]


class SourceLocation(BaseModel):
    pageNumber: int


class QuestPlay(BaseModel):
    """풀이용. 정답·해설·인용문 필드가 없다."""
    questId: str
    version: int
    courseId: str
    documentId: str
    prompt: str
    options: list[Option]
    sources: list[SourceLocation]


class Attempt(BaseModel):
    attemptId: str
    studentId: str
    courseId: str
    documentId: str
    questId: str
    questVersion: int
    attemptNumber: int
    isLatest: bool
    prompt: str
    options: list[Option]
    selectedOptionId: str
    correctOptionId: str
    isCorrect: bool
    feedback: str
    sources: list[Source]
    submittedAt: str
