import { Fragment } from "react";
import { Page } from "../components/Page";
import { EclassWeek } from "../eclass/EclassWeek";
import { TodayWorkspace } from "../roadmap/TodayWorkspace";
import { RequireSession } from "../session/RequireSession";

/** 이번 주 할 일 (W1R2-GH-04). 수강 중인 과목의 e-Class 할 일과 저장한 로드맵의 할 일을 함께 보인다. 우선순위·준비량 계산은 김선한 도메인이 한다. */
export function TodayPage() {
  return (
    <Page title="이번 주 할 일">
      <RequireSession>
        {(student, epoch) => (
          <Fragment key={`${student.studentId}:${epoch}`}>
            <EclassWeek />
            <TodayWorkspace />
          </Fragment>
        )}
      </RequireSession>
    </Page>
  );
}
