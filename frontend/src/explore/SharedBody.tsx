import { Fragment, useId, type ReactNode } from "react";
import { activityKindLabel, courseCategories, credits, expected, oneLine } from "../roadmap/labels";
import { termName } from "../roadmap/terms";
import type { SharedCard, SharedCourse, SharedRoadmap } from "./exploreApi";

/** "2-1"을 2학년 1학기로. 4학년을 넘기면 몇 년 차인지로 적는다. */
export const levelName = (level: string) => {
  const [grade, half] = level.split("-");
  return Number(grade) > 4 ? `${grade}년 차 ${half}학기` : `${grade}학년 ${half}학기`;
};

/** 담은 것의 수. 예: 과목 28개(84학점), 활동 3개 */
export const amountText = ({ courseCount, credits: amount, activityCount }: Pick<SharedRoadmap, "courseCount" | "credits" | "activityCount">) =>
  [courseCount > 0 && `과목 ${courseCount}개(${credits(amount)})`, activityCount > 0 && `활동 ${activityCount}개`].filter(Boolean).join(", ");

/** 본 계정과 가져간 계정의 수. */
export const usedText = ({ views, imports }: Pick<SharedCard, "views" | "imports">) => (views > 0 ? `${views}명이 보고 ${imports}명이 가져감` : "아직 본 사람 없음");
export const jobLabel = ({ kind }: Pick<SharedCard, "kind">) => ({ school: "트랙의 진로", center: "진로", student: "희망 진로" })[kind];

/** 눈에 띄게 알릴 것만 꼬리표로 단다. */
export function Tags({ of: { label, popular, mine, hidden } }: { of: SharedCard }): ReactNode {
  const tags = [label, popular && "많이 가져간 로드맵", mine && "내가 공개함", hidden && "신고로 내려감"].filter(Boolean);
  return tags.length > 0 && (
    <p className="tags">
      {tags.map((tag) => (
        <span key={String(tag)} className="tag">
          {tag}
        </span>
      ))}
    </p>
  );
}

function Card({ title, amount, children }: { title: string; amount?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="term" aria-labelledby={id}>
      <header>
        <h3 id={id}>{title}</h3>
        {amount && <span>{amount}</span>}
      </header>
      <ul>{children}</ul>
    </section>
  );
}

const Row = ({ title, line }: { title: string; line: string }) => (
  <li>
    <div className="row-text">
      <b>{title}</b>
      <small>{line}</small>
    </div>
  </li>
);

/** 공개 로드맵의 내용. 찾아볼 때와 공개하기 전에 미리 볼 때 같은 모습이다. */
export function SharedBody({ roadmap }: { roadmap: SharedRoadmap }) {
  const { kind, intro, tracks, job, terms, after } = roadmap;
  const facts: [string, string][] = [["트랙", tracks.join(", ") || "정하지 않음"], [jobLabel(roadmap), job], ["담은 내용", amountText(roadmap)]];
  // 트랙이 하나면 과목마다 트랙을 적지 않는다.
  const line = ({ track, category, credits: amount, courseId }: SharedCourse) =>
    [tracks.length > 1 && track, category ? (courseCategories[category] ?? category) : "이수구분 모름", credits(amount), courseId === null && (kind === "center" ? "과목 목록에 없음" : "직접 적은 과목")].filter(Boolean).join(" · ");
  return (
    <>
      {intro && <p>{intro}</p>}
      <dl className="facts">
        {facts.filter(([, value]) => value).map(([name, value]) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <div className="term-grid" data-testid="shared-terms">
        {terms.map(({ level, courses, activities }) => (
          <Card key={level} title={levelName(level)} amount={credits(courses.reduce((sum, course) => sum + course.credits, 0))}>
            {courses.map((course, index) => (
              <Row key={course.courseId ?? index} title={course.title} line={line(course)} />
            ))}
            {activities.map(({ kind, title, points }, index) => (
              <Row key={index} title={title} line={[activityKindLabel(kind), expected(points)].filter(Boolean).join(" · ")} />
            ))}
          </Card>
        ))}
        {after.length > 0 && (
          <Card title="졸업 후 5년 계획">
            {after.map(({ term, title }, index) => (
              <Row key={index} title={oneLine(title)} line={termName(term)} />
            ))}
          </Card>
        )}
      </div>
    </>
  );
}
