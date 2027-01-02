"""진로 검사(공모전 안내의 '진로적성 검사로 전공 추천'). 끌리는 일을 고르면 이어지는 트랙을 공식 진로 이름과 함께 보여 준다.

문항과 순서는 domain.planning.interests가 정한다. 여기서는 이 학생이 고를 수 없는 트랙을 뺀다. 답과 결과는 저장하지 않고 AI도 쓰지 않는다.
"""
from domain.planning import PlanningError
from domain.planning.interests import MIN_LIKED, load_items, matching_tracks
from domain.planning.tracks import check_pair, load_facts

from . import sessions, tracks
from .errors import ApiError

PROBLEMS = {"UNKNOWN_ITEM": "문항이 바뀌었습니다. 화면을 새로고침한 뒤 다시 골라 주세요.", "BOTH_ANSWERS": "한 문항에는 한 가지만 답할 수 있습니다.",
            "TOO_FEW_LIKED": f"끌리는 일을 {MIN_LIKED}개 이상 골라 주세요."}


def questions(scope):
    test, facts = load_items(), load_facts()
    return {"studentId": scope.student_id, "items": [{key: item[key] for key in ("id", "text", "interest")} for item in test["items"]],
            "minLiked": MIN_LIKED, "checkedOn": facts["checkedOn"], "official": test["official"]}


def _closed(student):
    """어느 트랙과 묶어도, 어느 자리에 두어도 고를 수 없는 트랙. 조건이 붙는 트랙은 트랙 조합 화면에서 확인하게 남긴다."""
    codes = [track["code"] for track in load_facts()["tracks"]]
    mine = {"held": tracks.held(student), "college": tracks.college(student), "cohort": student.get("cohortYear")}
    return {code for code in codes if all(check_pair(*pair, **mine)["status"] == "blocked"
                                          for other in codes if other != code for pair in ((code, other), (other, code)))}


def result(conn, scope, body):
    sessions.expect_student(scope, body["studentId"])
    try:
        found = matching_tracks(body["liked"], body["disliked"])
    except PlanningError as error:
        raise ApiError(400, error.code, PROBLEMS[error.code]) from error
    student, listed = sessions.student(conn, scope.student_id), load_facts()["tracks"]
    closed, held, labels = _closed(student), tracks.held(student), {item["id"]: item["interest"] for item in load_items()["items"]}
    return {"studentId": scope.student_id, "held": [{"code": code, "name": load_facts()["byCode"][code]["name"]} for code in held],
            "tracks": [{**{key: row["track"][key] for key in ("code", "name", "college", "introUrl")}, "interests": [labels[item] for item in row["items"]],
                        **{key: row[key] for key in ("total", "liked", "disliked")}} for row in found if row["track"]["code"] not in closed],
            "closed": [track["name"] for track in listed if track["code"] in closed],
            "unlisted": [track["name"] for track in listed if not track["jobs"]]}
