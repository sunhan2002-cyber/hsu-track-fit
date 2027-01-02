"""HTTP 요청·응답 모양. OpenAPI(docs/contracts/week1-v1/openapi.json)는 여기서 만들어진다."""
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .config import FIRST_PLAN_TERM

Text = Annotated[str, Field(min_length=1, max_length=2000)]
Id = Annotated[str, Field(min_length=1, max_length=100)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Term = Annotated[str, Field(pattern=r"^\d{4}-[12]$")]
TakenTerm = Annotated[str, Field(pattern=r"^\d{4}-[12SW]$")]  # 이력에는 계절학기(하계 S, 동계 W)도 있다.
CourseCode = Annotated[str, Field(pattern=r"^\S{1,40}$")]
Credits = Annotated[float, Field(ge=0, le=99.5, multiple_of=0.5)]
HttpsUrl = Annotated[str, Field(pattern=r"^https://\S+$", max_length=2000)]
# 값은 선한 졸업 도메인(domain/planning/graduation.py), 역량은 우영 추천 화면과 같다.
# liberal_distribution=선택필수교양(선필교), liberal_elective=일반교양(일교), free_elective=일반선택(일선).
Category = Literal["major_basic", "major_required", "major_elective", "liberal_required", "liberal_distribution",
                   "liberal_elective", "free_elective"]


def trackless(category):
    """트랙과 무관한 이수구분. 교양과 일반선택은 어느 트랙의 전공 학점도 아니다."""
    return (category or "").startswith("liberal") or category == "free_elective"


Skill = Literal["presentation", "writing", "research", "collaboration", "portfolio"]
SkillLevel = Literal["demonstrated", "needs-practice"]


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SessionRequest(Request):
    studentId: Id


class CareerRequest(Request):
    studentId: Id
    expectedHistoryVersion: int = Field(ge=0)


class CareerNeed(Request):
    """직무에 필요한 역량 하나. ids는 보낸 목록에서 그 역량을 연습하게 하는 것의 번호이고, 목록에 없는 번호는 서버가 버린다."""
    ability: str
    ids: list[str]


class CareerCandidate(Request):
    title: Title
    description: Text
    reason: Text
    evidenceIds: list[str]
    skills: Annotated[list[Skill], Field(max_length=3)]
    needs: list[CareerNeed]
    portfolio: str
    nextStep: Text


class CareerOutput(Request):
    careers: Annotated[list[CareerCandidate], Field(min_length=1, max_length=5)]


class AccountLogin(Request):
    username: Annotated[str, Field(min_length=1, max_length=40)]
    password: Annotated[str, Field(min_length=1, max_length=128)]


class AccountRegister(AccountLogin):
    password: Annotated[str, Field(min_length=10, max_length=128)]
    cohortYear: int | None = Field(None, ge=1990, le=2030)
    year: int = Field(ge=1, le=6)
    collegeId: Annotated[str, StringConstraints(strip_whitespace=True,min_length=1,max_length=100)]
    trackNames: Annotated[list[Annotated[str, StringConstraints(strip_whitespace=True,min_length=2,max_length=100)]], Field(max_length=2)] = []

    @model_validator(mode="after")
    def required_academics(self):
        if self.year == 1 and self.trackNames:
            raise ValueError("first-year tracks remain empty")
        if self.year > 1 and (len(self.trackNames)!=2 or self.trackNames[0]==self.trackNames[1]):
            raise ValueError("two distinct track names required from second year")
        return self


class AcademicProfile(Request):
    """졸업 규칙을 고르는 값. 학생이 직접 고르며 null은 모른다는 뜻이다. 네 값과 트랙 선택을 모두 보내 한 번에 바꾼다."""
    studentId: Id
    cohortYear: Annotated[int, Field(ge=1990, le=2030)] | None
    admissionType: Literal["freshman", "transfer"] | None
    exceptionStatus: Literal["standard", "approved_substitution"] | None
    graduationMonth: Annotated[int, Field(ge=202602, le=209908, description="졸업 예정 연월(YYYYMM). 2월이나 8월이다.")] | None
    courseTracks: Annotated[dict[CourseCode, Literal[0, 1, 2]], Field(
        max_length=300, description="제1트랙 1, 제2트랙 2, 내 트랙 과목이 아님 0. 빠진 과목은 아직 모른다.")]

    @model_validator(mode="after")
    def february_or_august(self):
        if self.graduationMonth is not None and self.graduationMonth % 100 not in (2, 8):
            raise ValueError("graduation is in February or August")
        return self


class ItemInput(Request):
    itemId: Id | None = None
    courseId: Id
    term: Id
    kind: Id = "course"
    status: Id = "planned"


Items = Annotated[list[ItemInput], Field(max_length=200)]


class ActivityInput(Request):
    """과목이 아닌 계획. program은 비교과, external은 교외 활동, system은 학사제도, after는 졸업 후 5년 계획이다."""
    activityId: Id | None = None
    kind: Literal["program", "external", "system", "after"]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)] = Field(description="이름. after는 계획을 적은 글이다.")
    term: Annotated[str, Field(pattern=r"^(\d{4}-[12]|G[1-5])$", description="학기. after는 졸업하고 몇 년 차인지(G1~G5)를 적는다.")]
    points: Annotated[int, Field(ge=1, le=1000)] | None = Field(None, description="비교과를 마치면 받을 예정 포인트. 모르면 null이고, 비교과가 아니면 적지 않는다.")

    @model_validator(mode="after")
    def fits_the_kind(self):
        if self.points is not None and self.kind != "program":
            raise ValueError("only school programs give points")
        if (self.kind == "after") != self.term.startswith("G"):
            raise ValueError("only plans after graduation use G1 to G5")
        return self


Activities = Annotated[list[ActivityInput], Field(max_length=200)]
PlanName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class RoadmapCreate(Request):
    items: Items | None = Field(None, description="빠지면 copyFrom 계획의 과목, copyFrom도 없으면 빈 계획이다.")
    activities: Activities | None = Field(None, description="빠지면 copyFrom 계획의 활동")
    studentId: Id | None = Field(None, description="화면이 확인한 학생. 보내면 그사이 학생이 바뀌었을 때 409로 거부한다.")
    name: PlanName | None = Field(None, description="계획의 이름. 빠지면 쓰지 않은 가장 앞의 'n안'이다.")
    copyFrom: Id | None = Field(None, description="복사해 올 내 계획. items와 activities를 함께 보내면 itemId와 activityId는 이 계획의 것으로 읽는다.")
    reason: Reason | None = Field(None, description="저장본 이력에 남길 이유")


class RoadmapUpdate(Request):
    expectedVersion: int
    items: Items
    activities: Activities | None = Field(None, description="빠지면 지금 활동을 그대로 둔다. 빈 배열이면 모두 지운다.")
    expectedHistoryVersion: int | None = Field(
        None, description="추천을 만들 때의 이력 version(basis.historyVersion). 보내면 그 뒤 이력이 바뀌었을 때 409로 거부한다.")
    reason: Reason | None = Field(None, description="저장본 이력에 남길 바꾼 이유. 예: 적용한 수정안의 이름")


class SameStudent(Request):
    """화면이 확인한 학생. 그사이 학생이 바뀌었으면 409로 거부한다."""
    studentId: Id


ShareTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=40)]
ShareJob = Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)]
ShareIntro = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
CenterLabel = Literal["센터 추천", "우수 졸업생", "취업한 졸업생"]


class ShareInput(Request):
    """공개할 계획에 붙이는 글과 함께 공개할 것. 미리 본 저장본(expectedVersion)만 공개한다."""
    studentId: Id
    expectedVersion: int
    title: ShareTitle
    job: ShareJob = Field("", description="희망 진로")
    intro: ShareIntro = Field("", description="소개")
    activities: bool = Field(description="비교과, 학사제도, 교외 활동도 공개할지")
    after: bool = Field(description="졸업 후 5년 계획도 공개할지")


class RoadmapSettings(Request):
    """보낸 칸만 바꾼다."""
    name: PlanName | None = None
    maxCredits: Annotated[float, Field(ge=1, le=100)] | None = Field(None, description="학생이 정한 학기당 최대 학점. null을 보내면 정하지 않은 것으로 되돌린다.")
    isMain: Literal[True] | None = Field(None, description="이 계획을 대표로 정한다. 대표를 옮기려면 다른 계획에 보낸다.")


class CustomCourseText(Request):
    studentId: Id
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=300)]
    useAi: bool = True


class CustomCourseInput(Request):
    """학생이 확인한 직접 입력 과목. category가 null이면 이수구분을 아직 모른다는 뜻이다."""
    studentId: Id
    title: Title
    professor: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None = None
    section: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\S{1,20}$")] | None = None
    credits: Annotated[float, Field(gt=0, le=30, multiple_of=0.5)]
    category: Category | None = None
    trackSlot: Literal[1, 2] | None = None

    @model_validator(mode="after")
    def track_only_for_major(self):
        if self.trackSlot and trackless(self.category):
            raise ValueError("liberal course has no track")
        return self


class AdviceRequest(Request):
    studentId: Id
    text: Annotated[str, Field(max_length=300)] = ""
    goals: Annotated[list[Literal["easy", "no_exam", "light_work", "presentation", "writing", "research", "collaboration",
                                  "portfolio"]], Field(max_length=5)] = []
    focus: Literal["any", "major", "general", "program"] = "any"
    useAi: bool = True


class TrackSearch(Request):
    """조합 추천. 그대로 둘 트랙만 코드로 보내고, 찾아 달라는 쪽은 null로 둔다."""
    studentId: Id
    text: Annotated[str, Field(max_length=300)] = ""
    primaryTrackCode: Id | None = None
    secondaryTrackCode: Id | None = None
    useAi: bool = True


class InterestAnswers(Request):
    """진로 검사의 답. 문항 번호만 보내고, 고르지 않은 문항은 보내지 않는다."""
    studentId: Id
    liked: Annotated[list[Id], Field(max_length=60)]
    disliked: Annotated[list[Id], Field(max_length=60)] = []


class TrackChange(Request):
    studentId: Id
    primaryTrackCode: Id
    secondaryTrackCode: Id


class HistoryCourse(Request):
    term: TakenTerm
    courseCode: CourseCode
    title: Title
    credits: Credits
    category: Category | None = None
    trackSlot: Literal[1, 2] | None = None
    status: Literal["completed", "registered", "failed", "cancelled"]

    @model_validator(mode="after")
    def past_and_consistent(self):
        if self.term >= FIRST_PLAN_TERM:
            raise ValueError("history is before the first plan term")
        if self.trackSlot and trackless(self.category):
            raise ValueError("liberal course has no track")
        return self


class HistoryActivity(Request):
    type: Literal["club", "program", "contest", "certificate", "portfolio"]
    title: Title
    term: TakenTerm | None = None
    url: HttpsUrl | None = None
    summary: Annotated[str, Field(max_length=500)] | None = None
    skill: Skill | None = None
    level: SkillLevel | None = None

    @model_validator(mode="after")
    def skill_with_level(self):
        if (self.skill is None) != (self.level is None):
            raise ValueError("skill and level go together")
        return self


class HistoryCourseInput(HistoryCourse):
    recordId: Id | None = None


class HistoryActivityInput(HistoryActivity):
    recordId: Id | None = None


class HistoryUpdate(Request):
    """이력 전체. 빠진 칸을 빈 값으로 읽어 지우는 일이 없도록 네 묶음을 모두 요구한다."""
    expectedVersion: int
    studentId: Id | None = Field(None, description="이력을 확인한 학생. 보내면 그사이 학생이 바뀌었을 때 409로 거부한다.")
    goal: Annotated[str, Field(max_length=200)] | None
    interests: Annotated[list[Annotated[str, Field(min_length=1, max_length=100)]], Field(max_length=50)]
    courses: Annotated[list[HistoryCourseInput], Field(max_length=1000)]
    activities: Annotated[list[HistoryActivityInput], Field(max_length=500)]


# 발표·협업·글쓰기·자료 조사·포트폴리오는 수업목표에서, 과제·시험·발표는 강의계획서의 평가 비율에서 찾는다(domain/planning/reflections.py WAYS).
Way = Skill | Literal["assignment", "exam"]


class Reflection(Request):
    """과목 소감. 추천에는 note를 뺀 나머지를 쓰고, AI에는 아무것도 보내지 않는다."""
    feeling: Literal["good", "neutral", "bad"] = Field(description="나와 잘 맞았는지")
    liked: Annotated[list[Way], Field(max_length=7)] = Field([], description="잘 맞은 수업 방식")
    disliked: Annotated[list[Way], Field(max_length=7)] = Field([], description="힘들었던 수업 방식")
    topic: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = Field("", description="더 배우고 싶은 주제")
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = Field("", description="나만 보는 메모. 추천에 쓰지 않는다.")

    @model_validator(mode="after")
    def one_side(self):
        if set(self.liked) & set(self.disliked):
            raise ValueError("a way is either liked or disliked")
        self.liked, self.disliked = list(dict.fromkeys(self.liked)), list(dict.fromkeys(self.disliked))
        return self


class ReflectionUpdate(Request):
    studentId: Id
    term: TakenTerm
    courseCode: CourseCode
    reflection: Reflection | None = Field(description="null이면 이 과목의 소감을 지운다")


class PortfolioEntry(Request):
    key: Annotated[str, StringConstraints(min_length=1, max_length=120)] = Field(description="GET /api/portfolio의 courses나 activities에 있는 key")
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = Field("", description="한 일과 배운 것")


class PortfolioUpdate(Request):
    """포트폴리오에 학생이 쓴 글. 보낸 값으로 모두 바꾼다. 이름과 연락처는 받지 않는다."""
    studentId: Id
    expectedVersion: int
    intro: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = Field(description="나를 소개하는 글")
    entries: Annotated[list[PortfolioEntry], Field(max_length=10)] = Field(description="대표 경험. 보낸 순서대로 싣는다.")

    @model_validator(mode="after")
    def once_each(self):
        if len({entry.key for entry in self.entries}) < len(self.entries):
            raise ValueError("a record is picked once")
        return self


class PlanToCheck(Request):
    maxCredits: Annotated[float, Field(ge=0, le=100)] | None = Field(None, description="빠지면 로드맵에 저장해 둔 값을 쓰고, null이면 상한 없이 점검한다.")
    items: Items | None = Field(None, description="저장하지 않은 편집본. 보내면 저장본 대신 이 계획을 점검한다. "
                                                  "itemId는 화면이 정한 값도 되며 결과의 itemIds와 수정안이 그 값을 그대로 쓴다. 아무것도 저장하지 않는다.")
    activities: Activities | None = Field(None, description="items와 함께 보내는 편집본의 활동. 예정 포인트를 더하는 데만 쓰고, 빠지면 저장된 활동을 쓴다.")


class CheckRequest(PlanToCheck):
    remainingTerms: Annotated[int, Field(ge=0, le=20)] | None = None


class FixQuestion(PlanToCheck):
    key: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)] = Field(description="점검 결과의 문제 key")


class ConsultationNotes(Request):
    """상담 자료에서 학생이 정한 것. 보낸 값으로 모두 바꾼다."""
    studentId: Id
    hidden: Annotated[list[Annotated[str, StringConstraints(min_length=1, max_length=60)]], Field(max_length=40)] = Field(description="자료에서 뺀 질문의 id")
    own: Annotated[list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]], Field(max_length=10)] = Field(description="직접 적은 질문")


class ConsultationAsk(Request):
    studentId: Id
    roadmapId: Id | None = Field(None, description="빠지면 대표 계획")
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = Field("", description="상담에서 이야기하고 싶은 것")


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
    catalogs: dict[str, str] = Field(description="적재된 과목 목록 {catalogId: version}")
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
    operator: Literal["real", "sample"] | None = Field(None, description="운영 화면을 볼 수 있는지. real은 운영자로 정한 계정, sample은 가상 학생의 기록으로 보여 주는 시연이다.")


class Offering(BaseModel):
    """status=confirmed는 그 term의 목록에 실려 있다는 뜻이다. 다른 학기의 개설 근거가 아니다."""
    term: str
    status: Literal["confirmed", "needs_review"]
    sourceStatus: str
    sourceUrl: str | None
    checkedOn: str


class Course(BaseModel):
    model_config = ConfigDict(extra="allow")
    courseId: str
    title: str
    credits: float
    sourceStatus: str
    applicabilityStatus: str
    category: Category | None = Field(description="이 학생에게 하나로 정해지는 이수구분. 자료가 없거나 갈리면 null")
    trackSlot: Literal[1, 2] | None = Field(description="이 과목이 속한 내 트랙. 제1·제2트랙 모두면 null이고 trackSlots에 둘 다 온다")
    trackSlots: list[Literal[1, 2]] = []
    tracks: dict[str, Category] = Field({}, description="트랙 코드별 이수구분. 가장 최근 목록 기준이며 트랙과 무관한 과목은 비어 있다")
    curriculumTerms: list[Annotated[str, Field(pattern=r"^[1-4]-[12]$")]] = Field(
        [], description="공식 교육과정에 적힌 학년과 학기(3-1은 3학년 1학기). 내 트랙의 표를 먼저 쓴다. 그 학기에 개설된다는 확인은 아니다.")
    offerings: list[Offering] = Field(description="비어 있으면 시간표에는 없고 공식 교육과정에만 있는 과목이다")


class Allocation(BaseModel):
    trackCode: str | None
    category: Category


class Section(Offering):
    courseId: str
    section: str
    title: str
    credits: float
    allocations: list[Allocation]
    objective: str | None
    syllabusUrl: str | None


class TrackRef(BaseModel):
    code: str
    name: str
    slot: Literal[1, 2] | None = Field(description="내 제1·제2트랙이면 그 번호")


class SchoolSystem(BaseModel):
    id: str
    name: str
    about: str
    who: str = Field(description="대상과 자격. 이 학생이 신청할 수 있는지는 판정하지 않는다.")
    amount: str | None = Field(description="학점과 기간")
    apply: str
    noCourses: bool = Field(description="그 학기에는 수강신청을 할 수 없는 제도")
    url: str


class SchoolSystems(BaseModel):
    checkedOn: str
    systems: list[SchoolSystem]


class Catalog(BaseModel):
    courses: list[Course]
    tracks: list[TrackRef] = []
    schoolSystems: SchoolSystems = Field(description="학사제도. 학교 누리집의 안내를 옮긴 사실")
    rules: list[dict[str, Any]]
    calendar: list[dict[str, Any]]


class Item(BaseModel):
    itemId: str
    courseId: str
    term: str
    kind: str
    status: str
    recognitionStatus: str


class Activity(BaseModel):
    activityId: str
    kind: str
    title: str
    term: str
    points: int | None = Field(None, description="예정 포인트. 공고에 적힌 값이거나 학생이 적은 값이고, 학교가 인정한 포인트가 아니다.")


class Roadmap(BaseModel):
    roadmapId: str
    studentId: str
    version: int
    name: str
    isMain: bool = Field(description="졸업 점검, 이번 주 할 일, 추천이 기준으로 삼는 대표 계획")
    sourceRoadmapId: str | None
    updatedAt: str
    maxCredits: float | None = Field(None, description="학생이 정한 학기당 최대 학점. 정하지 않았으면 null")
    items: list[Item]
    activities: list[Activity]


class RoadmapVersion(BaseModel):
    """저장본 하나의 내용 전체. 되돌릴 때는 화면이 이 내용을 편집본에 올리고 학생이 새 저장본으로 저장한다."""
    version: int
    savedAt: str
    reason: str | None
    items: list[Item]
    activities: list[Activity]


class ProgressMark(Request):
    studentId: Id
    key: Id = Field(description="대표 계획의 itemId나 activityId")
    state: Literal["planned", "applied", "done", "failed", "cancelled"] = Field(
        description="계획만 함, 신청했거나 하는 중, 마침, 수강신청 실패, 취소. 실패와 취소는 과목에만 표시하고 그 과목은 계획의 학점에 세지 않는다.")


class ProgressRow(BaseModel):
    key: str
    kind: Literal["course", "program", "external", "system"]
    title: str
    credits: float | None
    category: Category | None
    points: int | None = Field(description="비교과의 예정 포인트")
    state: Literal["planned", "applied", "done", "failed", "cancelled"] = Field(description="failed는 recorded가 true면 미이수, 아니면 수강신청 실패다.")
    recorded: bool = Field(description="이력에서 확인한 결과인지. 그러면 표시를 고칠 수 없다.")


class ProgressTerm(BaseModel):
    term: str
    rows: list[ProgressRow]


class YearOverview(BaseModel):
    """한 학년에 모은 것. 이력에 결과가 있는 계획은 이력 쪽에서만 센다."""
    year: int
    earned: float = Field(description="이력에서 이수한 학점. 다시 들은 과목은 마지막에 이수한 학기에 한 번만 센다.")
    studying: float
    planned: float
    received: float = Field(description="학교의 비교과 기록에서 받은 포인트")
    expected: int = Field(description="계획한 비교과의 예정 포인트")
    joined: int = Field(description="이력에 있는 비교과 참여 수. 언제인지 모르는 것은 빠진다.")
    system: list[dict[str, str]] = Field(description="계획한 학사제도 [{title, state}]")
    external: list[dict[str, str]] = Field(description="교외 활동 [{title, state}]. 이력의 동아리, 공모전, 자격증, 작업물도 들어간다.")


class Progress(BaseModel):
    """대표 계획의 현황. 학생의 표시는 학점이나 포인트를 세는 데 쓰지 않는다."""
    studentId: str
    plan: dict[str, Any] | None = Field(description="{roadmapId, name, version}. 계획이 없으면 null")
    currentTerm: str = Field(description="오늘이 속한 정규학기")
    done: int
    total: int = Field(description="졸업 후 계획을 뺀 과목과 활동의 수")
    terms: list[ProgressTerm]
    years: list[YearOverview] = Field(description="1학년부터 4학년까지. 더 다닌 학년이 있으면 이어진다. 지금 학년을 모르면 비어 있다.")
    pointsChecked: bool = Field(description="학교의 비교과 기록을 불러온 적이 있는지. 아니면 received는 모르는 값이다.")
    after: list[dict[str, str]] = Field(description="졸업 후 계획 [{term, title}]")


class SharedCard(BaseModel):
    """목록에 보이는 공개 로드맵. 누가 공개했는지는 싣지 않는다."""
    shareId: str
    kind: Literal["school", "center", "student"] = Field(description="school은 학교 교육과정으로 만든 트랙 추천 로드맵, center는 센터가 올린 로드맵, student는 학생이 공개한 로드맵")
    label: CenterLabel | None = Field(description="센터가 올린 로드맵의 구분. 다른 로드맵은 null")
    mine: bool
    roadmapId: str | None = Field(description="내가 공개한 것이면 그 계획. 다른 학생이 공개한 것이면 null")
    hidden: bool = Field(description="신고가 모여 목록에서 내려갔는지. 공개한 학생에게만 true로 온다.")
    popular: bool = Field(description="많이 가져간 로드맵 세 개 안에 드는지")
    title: str
    job: str = Field(description="희망 진로. 학교 추천 로드맵은 학교가 안내하는 트랙의 진로다.")
    intro: str
    tracks: list[str]
    courseCount: int
    credits: float
    activityCount: int
    views: int = Field(description="연 계정의 수. 공개한 학생과 시연 계정은 세지 않는다.")
    imports: int = Field(description="가져간 계정의 수")
    publishedAt: str | None


class SharedRoadmap(SharedCard):
    terms: list[dict[str, Any]] = Field(description="[{level, courses: [{courseId, title, credits, category, track}], activities: [{kind, title, points}]}]. "
                                                    "level은 학년과 학기(2-1은 2학년 1학기)이고, 학생이 직접 적은 과목은 courseId가 null이다.")
    after: list[dict[str, Any]] = Field(description="졸업 후 계획 [{term, title}]. term은 G1~G5다.")


class SharedList(BaseModel):
    total: int = Field(description="조건에 맞는 학생 공개 로드맵의 수. shared에는 앞의 60개까지 온다.")
    shared: list[SharedCard]
    centerTotal: int = Field(description="조건에 맞는 센터 로드맵의 수. center에는 내 트랙의 것부터 60개까지 온다.")
    center: list[SharedCard]
    school: list[SharedCard]


class ShareDraft(BaseModel):
    roadmapId: str
    version: int
    preview: SharedRoadmap = Field(description="지금 저장된 계획을 공개하면 보일 내용. 제목과 소개는 비어 있다.")
    published: SharedRoadmap | None = Field(description="이미 공개한 내용. 공개하지 않았으면 null")


class Brought(BaseModel):
    roadmap: Roadmap
    moved: list[str] = Field(description="내게는 지난 학기라 가장 가까운 같은 학기로 옮긴 필수 과목과 활동")
    left: list[dict[str, str]] = Field(description="넣지 않은 과목 [{title, reason}]")


class CourseRecord(HistoryCourse):
    recordId: str
    recognitionStatus: Literal["approved", "needs_review"]


class ActivityRecord(HistoryActivity):
    recordId: str


class History(BaseModel):
    """저장한 적이 없으면 version 0인 빈 이력이다."""
    studentId: str
    version: int
    goal: str | None
    interests: list[str]
    courses: list[CourseRecord]
    activities: list[ActivityRecord]


class Basis(BaseModel):
    """이 결과를 계산한 입력의 version. 하나라도 달라지면 다시 조회해야 한다."""
    studentId: str
    historyVersion: int
    roadmapId: str | None
    roadmapVersion: int | None
    missedItemIds: list[str] = Field(description="듣지 못했다고 표시했거나 이력에서 확인해 계획의 학점에 세지 않은 과목의 itemId")
    catalogs: dict[str, str]


class TrackChoice(BaseModel):
    """제1·제2트랙 가운데 어디로 셀지 자료만으로 정해지지 않는 전공 과목. 학생이 PATCH /api/students/me의 courseTracks로 고른다."""
    courseCode: str
    courseTitle: str
    credits: float
    category: Category | None
    status: Literal["completed", "registered", "planned", "failed", "cancelled"]
    slot: Literal[0, 1, 2] | None = Field(description="학생이 고른 값. 아직 고르지 않았으면 null")
    suggestedSlot: Literal[1, 2] | None = Field(description="미루어 본 트랙. 이수한 과목은 학생이 저장하기 전에는 계산에 쓰지 않고, 계획한 과목은 전공필수인 트랙으로 예상치를 센다.")


class Graduation(BaseModel):
    """basis와 trackChoices 밖은 domain/planning/graduation.py의 결과다. 실제 학생의 총학점·포인트는 학교 화면 값을,
    전공필수 누락은 공식 교육과정과 최근 시간표의 구분을 서버가 더한다."""
    basis: Basis
    rulesVersion: str
    status: str
    pendingRecognitionCourseCodes: list[str]
    areas: list[dict[str, Any]]
    missingRequirements: list[dict[str, Any]]
    trackChoices: list[TrackChoice] = []


class Evidence(BaseModel):
    label: str
    url: str | None = None
    checkedOn: str
    kind: Literal["official", "synthetic"]


class ReflectionNote(BaseModel):
    effect: Literal["up", "down"]
    text: str


class CourseCandidate(BaseModel):
    """우영 화면의 CourseCandidate에 졸업 규칙 연결(ruleId)을 더한 것. 과목 추천 엔진도 이 모양으로 돌려준다."""
    id: str
    courseId: str
    title: str
    kind: Literal["major", "general"]
    term: str
    offering: Literal["confirmed", "past", "unverified"]
    tags: list[Skill]
    reason: str
    source: Evidence
    ruleId: str | None = None
    notes: list[ReflectionNote] = Field([], description="이 과목의 순서에 반영한 과목 소감. up은 앞으로, down은 뒤로 보냈다는 뜻이다.")


class HistorySignal(BaseModel):
    type: Literal["activity", "portfolio"]
    label: str
    tag: Skill
    level: SkillLevel


class RequirementView(BaseModel):
    ruleId: str
    area: str
    status: str
    remainingCredits: float | None = Field(description="확정 잔여 학점. 학점이 아닌 요건이면 null이다.")
    metric: Literal["credits", "course", "points", "evidence"] | None = Field(description="아래 두 값의 단위")
    remaining: float | None = Field(description="확정 잔여. GET /api/graduation의 remaining과 같다.")
    projectedRemaining: float | None = Field(description="수강 중·계획까지 이수한다고 볼 때의 잔여")
    explanation: str
    sourceStatus: str
    source: Evidence | None = None


class Recommendations(BaseModel):
    programs: list[dict[str, Any]] = []
    programNotice: str = ""
    careerContext: dict[str, Any] = {}
    historyNotice: str = ""
    basis: Basis
    engineStatus: Literal["not_connected", "ready", "failed"] = Field(
        description="ready가 아니면 courses는 졸업 규칙이 정한 필수 과목뿐이다.")
    kind: Literal["synthetic", "connected"]
    observed: list[HistorySignal]
    courses: list[CourseCandidate]
    graduation: list[RequirementView]


class ReflectedCourse(BaseModel):
    """이력에서 지운 과목의 소감도 오며, 그때는 credits와 status가 null이고 추천에 쓰지 않는다."""
    term: str
    courseCode: str
    title: str
    credits: float | None
    category: Category | None
    trackSlot: Literal[1, 2] | None
    status: Literal["completed", "registered", "failed"] | None
    reflection: Reflection | None


class Reflections(BaseModel):
    """저장할 때마다 version이 1씩 늘고, 저장한 적이 없으면 0이다. courses는 취소한 과목을 뺀 이력의 모든 과목이다."""
    studentId: str
    version: int
    courses: list[ReflectedCourse]


class RankChange(BaseModel):
    courseId: str
    title: str
    kind: Literal["major", "general"]
    reason: str
    before: int | None = Field(description="학기 전의 추천에서 전공 또는 교양 가운데 몇 번째였는지. 목록에 없었으면 null")
    after: int | None = Field(description="지금 몇 번째인지. 목록에서 빠졌으면 null")
    notes: list[str] = Field(description="이 학기의 소감 가운데 이 과목의 자리를 바꾼 것")


class RemainingChange(BaseModel):
    label: str
    before: float
    after: float


class TrackOption(BaseModel):
    """제2트랙을 이어 가거나 바꾸는 안. 학점은 GET /api/tracks/comparison과 같은 값이다."""
    combo: str
    isCurrent: bool
    primary: dict[str, str]
    secondary: dict[str, str]
    status: Literal["open", "conditional", "blocked"]
    checks: list[dict[str, Any]]
    mood: dict[str, list[str]] = Field(description="{good, bad}. 소감을 남긴 과목 가운데 이 제2트랙의 과목")
    completed: float = Field(description="들은 과목 가운데 이 제2트랙의 전공으로 세는 학점")
    remaining: float
    remainingChange: float | None
    afterPlan: float
    required: list[str] = Field(description="아직 듣지도 계획하지도 않은 제2트랙의 전공필수")
    reasons: list[dict[str, str]]
    next: list[dict[str, Any]] = Field(description="이 제2트랙에서 먼저 볼 과목 {title, category, notes}")


class ReflectionEffect(BaseModel):
    """한 학기의 이수 결과와 소감이 추천을 바꾼 것. 그 학기 과목을 아직 듣는 중이라고 보고 고른 추천과 견준다. 아무것도 저장하지 않는다."""
    studentId: str
    term: str
    engineStatus: Literal["not_connected", "ready", "failed"]
    basis: dict[str, int | None] = Field(description="{historyVersion, roadmapVersion, reflections}. reflections는 반영한 소감의 수")
    areas: list[RemainingChange]
    up: list[RankChange] = Field(description="근거가 더해진 과목. 자리가 그대로인 과목은 뒤에 온다.")
    down: list[RankChange]
    more: int = Field(description="up과 down에 다 적지 못한 과목 수")
    options: list[TrackOption] | None = Field(description="지금 조합이 맨 앞이다. 트랙을 고르지 않았으면 null")


class FixLine(BaseModel):
    id: Literal["A", "B", "C"]
    text: str


class FixExplanation(BaseModel):
    """수정안의 차이 설명. mode가 rules면 AI 없이 계산한 값으로 쓴 것이고, 까닭이 notice에 온다."""
    mode: Literal["ai", "cached", "rules"]
    notice: str | None
    usage: dict[str, int | None] | None
    remainingToday: int
    summary: str
    options: list[FixLine]


class Checks(BaseModel):
    """checks·progress는 docs/contracts/planning-domain-v1.md의 도메인 결과다. 서버가 checks.limits와 문제마다 key·fixes·fixedWith를 더한다."""
    studentId: str
    roadmapId: str
    version: int
    checks: dict[str, Any]
    progress: dict[str, Any]


class ComparedPlan(BaseModel):
    roadmap: Roadmap
    plannedCredits: float
    plannedCreditsByTerm: dict[str, float]
    issues: list[dict[str, str]] = Field(description="그 계획의 문제 [{message, status}]. 급한 것부터다.")
    areas: list[dict[str, Any]] = Field(description="졸업 점검의 학점과 비교과 포인트 항목 [{areaId, label, metric, minimum, projected}]. projected는 지금까지의 값에 이 계획을 더한 값이다.")


class PlanComparison(BaseModel):
    studentId: str
    plans: list[ComparedPlan]


class PortfolioWriting(BaseModel):
    """학생이 쓴 글. 저장할 때마다 version이 1씩 늘고, 저장한 적이 없으면 0이다."""
    studentId: str
    version: int
    intro: str
    entries: list[dict[str, str | None]] = Field(description="대표 경험 [{key, title, term, text}]. 이력에서 없어진 기록이면 key가 courses와 activities에 없다.")


class Portfolio(PortfolioWriting):
    """포트폴리오 한 부에 싣는 것. 이수한 과목만 있고 미이수, 취소, 수강 중인 과목은 없다."""
    asOf: str
    goal: str | None
    interests: list[str]
    student: dict[str, Any] = Field(description="{isSynthetic, year, graduationMonth, tracks: [{name, skills}]}. skills는 학교가 안내하는 트랙의 역량이다.")
    fromSchool: bool = Field(description="취득 학점이 학교 성적 화면의 값인지. 아니면 적은 이력의 합이고 성적을 넣을 수 없다.")
    gpa: float | None = Field(description="평균평점. grades=true일 때만 채운다.")
    earnedCredits: float
    terms: list[dict[str, Any]] = Field(description="학기마다 이수한 학점 [{term, year, major, general, other, gpa}]. gpa는 grades=true일 때만 채운다.")
    courses: list[dict[str, Any]] = Field(description="이수한 과목 [{key, term, title, credits, category, group, fromSchool, grade}]. grade는 grades=true일 때만 채운다.")
    activities: list[dict[str, Any]] = Field(description="최근 것부터 [{key, type, title, term, date, points, url, summary, fromSchool}]. 학교 비교과 기록에서 온 것만 date와 points가 있다.")
    points: dict[str, Any] | None = Field(description="비교과 {recognized, years: [{year, points, count}]}. 학교 기록을 불러온 적이 없으면 null")
    skills: list[dict[str, Any]] = Field(description="역량마다의 근거 [{skill, courses: [{title, basis}], activities}]. 능력을 평가한 값이 아니다.")
    checkedAt: str | None = Field(description="학교 기록을 불러온 시각")


class ConsultationQuestion(BaseModel):
    id: str
    text: str
    why: str = Field(description="이 질문을 만든 까닭")


class Consultation(BaseModel):
    """상담 자료 한 장. 점검 결과는 참고용이며 공식 졸업 판정이 아니다."""
    studentId: str
    asOf: str
    goal: str | None
    interests: list[str]
    student: dict[str, Any] = Field(description="{isSynthetic, year, term, cohortYear, graduationMonth, tracks}. 앱이 모르는 이름과 학번은 없다.")
    plan: dict[str, Any] | None = Field(description="학기별 과목과 활동 {name, isMain, version, updatedAt, plannedCredits, terms}. 계획이 없으면 null")
    record: dict[str, Any] = Field(description="{earnedCredits, fromSchool, unconfirmedCredits, gpa, courses, activities}. gpa와 과목의 grade는 grades=true일 때만 채운다. unconfirmedCredits는 학교 기록으로 확인하지 못해 areas에 세지 않은 학점이다.")
    areas: list[dict[str, Any]]
    issues: list[dict[str, str]]
    questions: list[ConsultationQuestion]
    notes: dict[str, list[str]] = Field(description="{hidden, own}")
    sources: list[dict[str, str | None]] = Field(description="자료마다의 기준일 [{label, date, url}]")
    counsel: dict[str, Any] = Field(description="학교의 트랙 상담 제도와 공고")


class ConsultationIdeas(BaseModel):
    """AI가 제안한 질문. mode가 rules면 AI를 쓰지 못한 것이고 까닭이 notice에 온다. 저장하지 않는다."""
    mode: Literal["ai", "cached", "rules"]
    notice: str | None
    questions: list[str]
    remainingToday: int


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


class SchoolPreview(Request):
    username: Annotated[str, Field(min_length=1,max_length=40)]
    password: Annotated[str, Field(min_length=1,max_length=128,repr=False)]
    includeGrades: bool = True
    includePoints: bool = True

class SchoolApply(Request):
    studentId: Id
    expectedHistoryVersion: int = Field(ge=0)
    token: Annotated[str, Field(min_length=1,max_length=100)]


class EclassPreview(Request):
    username: Annotated[str, Field(min_length=1, max_length=40)]
    password: Annotated[str, Field(min_length=1, max_length=128, repr=False)]


class EclassApply(Request):
    studentId: Id
    token: Annotated[str, Field(min_length=1, max_length=100)]


class Tally(BaseModel):
    name: str
    people: int


class OperationsYear(BaseModel):
    year: int | None
    people: int
    fresh: int = Field(description="계획이 있고 최근 30일 안에 저장한 학생")
    stale: int = Field(description="계획은 있지만 30일 넘게 저장하지 않은 학생")


class OperationsWeek(BaseModel):
    start: date = Field(description="그 주의 월요일")
    made: int = Field(description="계획을 처음 만든 학생")
    edited: int = Field(description="만들어 둔 계획을 고치거나 다른 안을 더한 학생")


class OperationsTerm(BaseModel):
    term: str
    people: int = Field(description="이 학기에 과목을 담은 학생")
    courses: int = Field(description="담은 과목의 수. 두 학생이 같은 과목을 담으면 둘로 센다")
    taken: int = Field(description="신청했거나 이수한 과목")
    missed: int = Field(description="신청에 실패했거나 취소한 과목")
    top: list[Tally]


class OperationsDay(BaseModel):
    day: date
    people: int


class Operations(BaseModel):
    sample: bool = Field(description="가상 학생의 기록으로 만든 예시인지")
    asOf: date
    people: int = Field(description="가입한 학생")
    planned: int = Field(description="대표 계획에 과목을 담은 학생")
    lately: int = Field(description="그 가운데 최근 30일 안에 저장한 학생")
    used: int = Field(description="최근 30일 안에 쓴 학생")
    years: list[OperationsYear]
    weeks: list[OperationsWeek]
    terms: list[OperationsTerm]
    combos: list[Tally]
    goals: list[Tally]
    gaps: list[Tally] = Field(description="졸업 기준이 없어 졸업 점검이 '확인 필요'로 나오는 학생 수. 까닭별로 센다")
    days: list[OperationsDay]
    pages: list[Tally]
    often: list[Tally] = Field(description="최근 30일 동안 쓴 날의 수")


class FileProblem(BaseModel):
    line: int | None = Field(description="표의 줄 번호. 파일 전체의 문제면 null")
    message: str


class FileReading(BaseModel):
    """운영자가 올린 표 파일을 읽은 결과. 고칠 곳이 있으면 아무것도 저장하지 않는다."""
    problemCount: int
    problems: list[FileProblem] = Field(description="고칠 곳. 앞의 50개까지 온다.")
    unread: list[str] = Field(description="쓰지 않아 읽지 않은 열의 이름")
    saved: bool


class RenamedCourse(BaseModel):
    written: str = Field(description="파일에 적은 이름")
    course: str = Field(description="과목코드가 가리키는 앱의 과목 이름")


class RoadmapUpload(FileReading):
    preview: SharedRoadmap | None = Field(description="학생에게 보일 모습. 고칠 곳이 있으면 null")
    unmatched: list[str] = Field(description="앱의 과목 목록에서 찾지 못한 과목. 학생이 가져갈 때 빠진다.")
    renamed: list[RenamedCourse]


class UnknownValue(BaseModel):
    column: str
    value: str
    rows: int


class CatalogChanges(BaseModel):
    term: str
    courses: int
    sections: int
    added: int = Field(description="새로 들어가는 분반")
    updated: int = Field(description="내용이 바뀌는 분반")
    unchanged: int
    unlisted: int = Field(description="지금 목록에는 있고 이 파일에는 없는 분반. 지우지 않고 '확인 필요'로 바꾼다.")
    missingObjective: int = Field(description="수업목표가 없는 분반")
    renamed: list[str] = Field(description="이름이나 학점이 바뀌는 과목")


class CatalogUpload(FileReading):
    changes: CatalogChanges | None
    unknown: list[UnknownValue] = Field(description="앱이 모르는 이수구분과 트랙. 그 칸만 빼고 분반은 넣는다.")


class LoadedCatalog(BaseModel):
    catalogId: str
    term: str
    checkedOn: date
    verified: bool = Field(description="확인한 곳의 주소가 있는 목록인지")
    sourceUrl: str | None
    courses: int
    sections: int


class GraduationRule(BaseModel):
    label: str
    metric: str
    minimum: float | None
    cohorts: list[int] | None = Field(description="적용하는 첫 입학 연도와 마지막 입학 연도. 입학 연도로 나누지 않는 기준이면 null")
    verified: bool
    sourceUrl: str


class AcademicSource(BaseModel):
    name: str
    about: str
    checkedOn: date
    url: str | None


class AiUse(BaseModel):
    today: int
    limit: int
    perAccount: int


class Materials(BaseModel):
    """자료 올리기 화면. 누구의 기록도 담지 않는다."""
    sample: bool = Field(description="시연인지. 시연에서는 올린 로드맵이 그 시연 안에서만 보이고 과목 목록은 넣지 않는다.")
    roadmaps: list[SharedCard]
    catalogs: list[LoadedCatalog]
    nextTerm: str = Field(description="지금 계획하는 첫 학기")
    cohorts: list[int] = Field(description="졸업 기준이 있는 첫 입학 연도와 마지막 입학 연도")
    rules: list[GraduationRule]
    sources: list[AcademicSource] = Field(description="앱과 함께 배포하는 학사 자료")
    ai: AiUse
    freeMb: int = Field(description="남은 저장 공간(MB)")
    reservedMb: int = Field(description="남은 공간이 이보다 적으면 학습 자료를 받지 않는다(MB)")
