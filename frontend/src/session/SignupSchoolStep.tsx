import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import type { History } from "../history/historyApi";
import { SchoolRecordsImport } from "../history/SchoolRecordsImport";
import { useSession } from "./SessionProvider";

const count = (history: History, status: string) => history.courses.filter((course) => course.status === status).length;

/**
 * 회원가입 2단계(선택): 방금 만든 계정에 학교 성적·비교과를 불러온다.
 * 계정이 먼저 만들어진 뒤 로그인된 요청으로만 학교를 조회하므로, 조회가 실패하거나 건너뛰어도 가입은 유지된다.
 * 조회·미리보기·확인 저장은 '내 이력'의 가져오기를 그대로 쓴다.
 */
export function SignupSchoolStep({ studentId, onDone }: { studentId: string; onDone(): void }) {
  const { api } = useSession();
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState<History | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [saved]);

  // 화면에 적는 과목 수는 미리보기가 아니라 서버에 실제로 저장된 이력에서 센다.
  function showSaved() {
    setSaved(true);
    api.request<History>("/history").then((value) => { if (value.studentId === studentId) setHistory(value); }, () => undefined);
  }

  if (saved) {
    return (
      <div className="signup-step" data-testid="signup-school-saved">
        <h2 className="headline" ref={heading} tabIndex={-1}>학교 자료를 저장했습니다</h2>
        {history && (
          <p role="status">
            이수 {count(history, "completed")}과목 · 수강 중 {count(history, "registered")}과목 · 미이수 {count(history, "failed")}과목과 비교과 활동{" "}
            {history.activities.length}개를 내 이력에 넣었습니다.
          </p>
        )}
        <p>추천에서는 이미 이수했거나 수강 중인 과목을 제외합니다.</p>
        <p className="signup-actions">
          <button type="button" className="primary" onClick={onDone}>시작하기</button>
          <Link to={paths.mypage}>학년·학기별 수강과목 보기</Link>
        </p>
      </div>
    );
  }
  return (
    <>
      <div className="signup-step">
        <p className="sub">회원가입 2 / 2 · 선택</p>
        <h2 className="headline" ref={heading} tabIndex={-1}>학교 성적과 비교과를 불러올까요?</h2>
        <p>
          계정은 만들어졌습니다. 학교 학번과 비밀번호로 조회하면 과목을 직접 적지 않아도 수강·이수 과목과 비교과 활동이 채워집니다. 미리보기를 확인하고
          저장하기 전에는 아무것도 저장하지 않습니다.
        </p>
        <p className="signup-actions">
          <button type="button" onClick={onDone}>나중에 하기</button>
          <span className="hint">건너뛰어도 ‘내 이력’에서 언제든 불러올 수 있습니다.</span>
        </p>
      </div>
      <SchoolRecordsImport studentId={studentId} version={0} disabled={false} onSaved={showSaved} />
    </>
  );
}
