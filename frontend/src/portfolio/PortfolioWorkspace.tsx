import { useMemo, useState } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { isApiError } from "../api/client";
import { useCopyText } from "../components/CopyText";
import { ErrorNotice } from "../components/ErrorNotice";
import { Ledger } from "../components/Ledger";
import { useHeadline } from "../components/Page";
import { UnsavedGuard } from "../components/UnsavedGuard";
import { GpaLine } from "../history/GpaLine";
import { credits, plainDay, safeSourceUrl } from "../roadmap/labels";
import { useAcademicsKey, useSession, useSessionResource } from "../session/SessionProvider";
import type { Student } from "../session/sessionApi";
import { useAction } from "../session/useAction";
import { useLatest } from "../session/useLatest";
import { Bars } from "./Bars";
import { createPortfolioApi, type Portfolio, type PortfolioApi, type Writing } from "./portfolioApi";
import { aboutText, activityNote, courseRows, groupNames, portfolioText, pt, skillRows, sourceText, termCredits, tiles, yearTerm, type CourseScope } from "./portfolioText";
import { EntriesSection, INTRO, IntroSection } from "./WritingSections";

/**
 * 포트폴리오: 이수 결과와 활동을 그림과 글로 모으고, 학생이 고른 경험을 붙여 인쇄한다.
 * 화면에 보이는 그대로 종이에 옮기고, 고르는 칸과 단추는 나오지 않는다. 성적은 학생이 넣겠다고 할 때만 불러온다.
 */
export function PortfolioWorkspace({ student }: { student: Student }) {
  const { api } = useSession();
  const portfolioApi = useMemo(() => createPortfolioApi(api, student.studentId), [api, student.studentId]);
  const [grades, setGrades] = useState(false);
  const loaded = useSessionResource((signal) => portfolioApi.get(grades, signal), [grades, useAcademicsKey()]);
  const sheet = useLatest(loaded);
  const [saved, setSaved] = useState<Writing | null>(null);
  const failed = loaded.status === "error" && <ErrorNotice title="이수 결과와 활동을 불러오지 못했습니다" error={loaded.error} onRetry={loaded.reload} />;
  if (!sheet) return failed || <p role="status">이수 결과와 활동을 모으는 중…</p>;
  if (sheet.courses.length + sheet.activities.length === 0) {
    return (
      <p className="empty-box">
        아직 내 이력에 이수한 과목이나 활동이 없습니다. <Link to={paths.history}>내 이력</Link>에서 학교 자료를 불러오거나 직접 적으면 여기에 모입니다.
      </p>
    );
  }
  // 저장한 뒤 자료를 다시 불러오면 더 새로운 쪽의 글을 쓴다.
  const shown = saved && saved.version > sheet.version ? { ...sheet, ...saved } : sheet;
  return (
    <>
      {failed /* 적고 있던 글이 사라지지 않게 전에 받은 내용을 그대로 둔다 */}
      <Sheet sheet={shown} api={portfolioApi} ready={loaded.status === "ready"} grades={grades} onGrades={setGrades} onSaved={setSaved} onReload={loaded.reload} />
    </>
  );
}

type SheetProps = {
  sheet: Portfolio;
  api: PortfolioApi;
  /** 다시 불러오는 동안에는 false. 바뀌기 전 내용을 인쇄하지 않게 한다. */
  ready: boolean;
  grades: boolean;
  onGrades(on: boolean): void;
  onSaved(next: Writing): void;
  onReload(): void;
};

function Sheet({ sheet, api, ready, grades, onGrades, onSaved, onReload }: SheetProps) {
  const { terms, points, activities, earnedCredits } = sheet;
  const [person, setPerson] = useState({ name: "", contact: "" });
  const [scope, setScope] = useState<CourseScope>("all");
  const [withActivities, setWithActivities] = useState(true);
  /** 열어 둔 글 {자리: 적고 있는 글}. 저장하기 전에 다른 칸을 열어도 남는다. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(INTRO);
  const { working, error, run, clear } = useAction();
  const { copy, result: copied } = useCopyText(portfolioText(sheet, person, { scope, activities: withActivities }));
  const gained = [earnedCredits > 0 && credits(earnedCredits), activities.length > 0 && `활동 ${activities.length}개`].filter(Boolean).join("과 ");
  useHeadline(gained ? `지금까지 ${gained}${activities.length > 0 ? "를" : "을"} 쌓았어요` : null);

  const draft = (place: string, text: string | null) => setDrafts(({ [place]: _, ...rest }) => (text === null ? rest : { ...rest, [place]: text }));
  const before = (place: string) => (place === INTRO ? sheet.intro : (sheet.entries.find(({ key }) => key === place)?.text ?? ""));
  const save = (change: Partial<Pick<Writing, "intro" | "entries">>, place: string) => {
    const { intro, entries } = { ...sheet, ...change };
    setTried(place);
    void run(
      () => api.save({ expectedVersion: sheet.version, intro, entries: entries.map(({ key, text }) => ({ key, text })) }),
      (next) => {
        onSaved(next);
        draft(place, null);
      },
    );
  };
  const refresh = () => {
    clear();
    onReload();
  };
  const old = isApiError(error, "VERSION_CONFLICT") || isApiError(error, "UNKNOWN_RECORD");
  const notice = <ErrorNotice title="저장하지 못했습니다" error={error} {...(old && { onRetry: refresh, retryLabel: "최신 내용 불러오기" })} />;
  const writing = { sheet, drafts, working, problem: error === null ? null : { place: tried, notice }, onDraft: draft, onSave: save };
  const rows = courseRows(sheet, scope);
  const skills = skillRows(sheet);
  const averages = terms.flatMap(({ term, year, gpa }) => (gpa === null ? [] : [{ term, year, average: gpa }]));
  const parts = (["major", "general", "other"] as const).map((key) => ({ key, name: groupNames[key] }));

  return (
    <>
      <UnsavedGuard dirty={Object.entries(drafts).some(([place, text]) => text.trim() !== before(place))} />
      <section aria-label="포트폴리오 내보내기" className="no-print">
        <div className="check-options">
          <label>
            이름
            <input value={person.name} maxLength={40} autoComplete="name" onChange={(event) => setPerson({ ...person, name: event.target.value })} />
          </label>
          <label>
            연락처
            <input value={person.contact} maxLength={80} placeholder="메일이나 전화번호" onChange={(event) => setPerson({ ...person, contact: event.target.value })} />
          </label>
          <label>
            이수 과목
            <select value={scope} onChange={(event) => setScope(event.target.value as CourseScope)}>
              <option value="all">모두 넣기</option>
              <option value="major">전공만 넣기</option>
              <option value="none">넣지 않기</option>
            </select>
          </label>
          {sheet.fromSchool && (
            <label className="check-line">
              <input type="checkbox" checked={grades} onChange={(event) => onGrades(event.target.checked)} /> 성적 넣기
            </label>
          )}
          {activities.length > 0 && (
            <label className="check-line">
              <input type="checkbox" checked={withActivities} onChange={(event) => setWithActivities(event.target.checked)} /> 활동 목록 넣기
            </label>
          )}
          <div className="buttons">
            <button type="button" className="primary" disabled={!ready} onClick={() => window.print()}>
              인쇄하거나 PDF로 저장
            </button>
            <button type="button" disabled={!ready} onClick={copy}>
              글로 복사
            </button>
          </div>
          <p className="hint">이름과 연락처는 이 화면에서만 쓰고 저장하지 않습니다.</p>
        </div>
        {copied}
      </section>

      <header className="resume-head">
        <h2>{person.name.trim() || <span className="resume-blank">이름</span>}</h2>
        {person.contact.trim() && <p>{person.contact.trim()}</p>}
        <p className="sub">{aboutText(sheet)}</p>
        {sheet.goal && <p className="say">{sheet.goal}</p>}
        {sheet.interests.length > 0 && <p className="sub">관심 분야 {sheet.interests.join(", ")}</p>}
      </header>

      <IntroSection {...writing} />

      <section aria-labelledby="portfolio-result">
        <h2 id="portfolio-result">이수 결과</h2>
        <dl className="point-tiles" data-testid="portfolio-tiles">
          {tiles(sheet).map(({ label, value, unit }, index) => (
            <div key={label} className={index === 0 ? "main" : undefined}>
              <dt>{label}</dt>
              <dd>
                {value}
                <small>{unit}</small>
              </dd>
            </div>
          ))}
        </dl>
        <div className="figures">
          {terms.length > 0 && (
            <Bars
              label="학기마다 이수한 학점"
              parts={parts}
              rows={terms.map((term) => ({
                name: yearTerm(term),
                values: [term.major, term.general, term.other],
                total: credits(termCredits(term)),
                detail: parts.filter(({ key }) => term[key] > 0).map(({ key, name }) => `${name} ${credits(term[key])}`).join(", "),
              }))}
            />
          )}
          {averages.length > 1 && (
            <div>
              <h3>학기마다의 평균평점</h3>
              <GpaLine points={averages} />
            </div>
          )}
          {points && points.years.length > 0 && (
            <Bars label="해마다 받은 비교과 포인트" rows={points.years.map(({ year, points: got, count }) => ({ name: `${year}년`, values: [got], total: pt(got), detail: `활동 ${count}개` }))} />
          )}
        </div>
      </section>

      <EntriesSection {...writing} />

      {skills.length > 0 && (
        <section aria-labelledby="portfolio-skills">
          <h2 id="portfolio-skills">역량과 근거</h2>
          <table className="data-table consult-ledger" data-testid="portfolio-skills">
            <tbody>
              {skills.map(({ name, lines }) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>
                    {lines.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">트랙의 역량은 학교 안내에서, 나머지는 강의계획서의 수업목표와 평가 비율, 내가 적은 활동에서 찾았습니다. 능력을 평가한 값이 아닙니다.</p>
        </section>
      )}

      {withActivities && activities.length > 0 && (
        <section aria-labelledby="portfolio-activities">
          <h2 id="portfolio-activities">활동과 자격</h2>
          <ul className="resume-list resume-activities" data-testid="portfolio-activities">
            {activities.map((activity) => {
              const link = safeSourceUrl(activity.url);
              return (
                <li key={activity.key}>
                  <b>{link ? <a href={link} target="_blank" rel="noreferrer">{activity.title}</a> : activity.title}</b>
                  <small>{activityNote(activity)}</small>
                  {activity.summary && <p>{activity.summary}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {rows.length > 0 && (
        <section aria-labelledby="portfolio-courses">
          <h2 id="portfolio-courses">{scope === "major" ? "전공 과목" : "이수 과목"}</h2>
          <Ledger rows={rows} testId="portfolio-courses" />
        </section>
      )}

      <p className="hint" data-testid="portfolio-source">
        {sourceText(sheet)} 트랙 fit에서 {plainDay(sheet.asOf)}에 만들었습니다.
      </p>
    </>
  );
}
