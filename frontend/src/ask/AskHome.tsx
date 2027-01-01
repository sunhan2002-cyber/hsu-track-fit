import { Link, useNavigate } from "react-router";
import { studentChanged } from "../api/client";
import { paths } from "../app/paths";
import { usePageTitle } from "../app/usePageTitle";
import { Boogi } from "../components/Boogi";
import { dueText, dueThisWeek, type EclassSaved } from "../eclass/view";
import { usePlan } from "../plan/PlanProvider";
import { summarize, type PlanRecords } from "../plan/records";
import { useSession, useSessionResource } from "../session/SessionProvider";
import type { Question } from "./advice";
import { AskBox } from "./AskBox";
import { useAsk } from "./AskProvider";
import { PastAsks } from "./PastAsks";

type Idea = { title: string; note: string } & ({ question: Question } | { to: string });

/** 들어오면 처음 보는 화면. 적거나 카드를 누르면 추천 화면에서 답이 이어진다. */
export function AskHome() {
  usePageTitle("물어보기");
  const { ask, busy } = useAsk();
  const { state } = useSession();
  const navigate = useNavigate();
  const plan = usePlan();
  const send = (question: Question, ai: boolean) => {
    ask(question, { ai, fresh: true });
    void navigate(paths.recommendations);
  };
  return (
    <section aria-labelledby="page-title" className="page ask-home" data-testid="ask-home">
      <div className="hello">
        <h1 id="page-title" className="sr-only">
          물어보기
        </h1>
        <p className="headline">무엇부터 정해 볼까요?</p>
        <Boogi />
        <AskBox placeholder="듣고 싶은 과목이나 고민을 편하게 적어 주세요" busy={busy} onAsk={send} />
        <p className="sub">학번과 성적, 이수내역은 AI에 보내지 않아요.</p>
      </div>
      <ul className="ideas">
        {ideasOf(plan?.records ?? null, state.status === "active" && state.student.trackIds?.length === 0).map((idea) => (
          <li key={idea.title}>
            {"to" in idea ? (
              <Link to={idea.to}>
                {idea.title}
                <small>{idea.note}</small>
              </Link>
            ) : (
              <button type="button" disabled={busy} onClick={() => send(idea.question, false)}>
                {idea.title}
                <small>{idea.note}</small>
              </button>
            )}
          </li>
        ))}
      </ul>
      <NextDue />
      <PastAsks />
    </section>
  );
}

/** 저장된 기록에서 확인한 것만 카드로 권한다. 누르면 AI를 쓰지 않고 바로 찾는다. */
function ideasOf(records: PlanRecords | null, trackless: boolean): Idea[] {
  const summary = records && summarize(records, null);
  const gap = summary?.missing[0];
  const points = summary?.parts.find((part) => part.label === "비교과");
  const left = points && points.value !== null && points.minimum !== null ? points.minimum - points.value : null;
  const likes = Boolean(records?.history?.goal) || (records?.history?.interests.length ?? 0) > 0;
  return [
    ...(records?.history && records.history.courses.length === 0 ? [{ title: "들은 과목부터 불러올까요?", note: "학교 성적을 불러오면 이미 들은 과목을 빼고 찾아요", to: paths.history }] : []),
    ...(gap ? [{ title: `${gap.title}, 언제 들을까요?`, note: "아직 이수하거나 계획하지 않은 필수 과목이에요", to: paths.roadmap }] : []),
    ...(trackless ? [{ title: "어떤 트랙 조합이 맞을까요?", note: "관심 분야로 찾고 학점과 진로를 나란히 비교해요", to: paths.tracks }] : []),
    { title: "시험 비중이 낮은 전공을 듣고 싶어요", note: "강의계획서의 평가 비율을 견줘 찾아요", question: { text: "", goals: ["no_exam"], focus: "major" } },
    { title: "과제와 발표가 적은 교양이 궁금해요", note: "교양과 일반선택에서 찾아요", question: { text: "", goals: ["light_work"], focus: "general" } },
    {
      title: left !== null && left > 0 ? `비교과 ${left}점은 어떻게 채울까요?` : "어떤 비교과를 하면 좋을까요?",
      note: left !== null && left > 0 ? `졸업 기준 ${points!.minimum}점 가운데 ${points!.value}점을 인정받았어요` : "내 이력과 가까운 활동부터 보여 드려요",
      question: { text: "비교과 활동 추천", goals: [], focus: "program" },
    },
    ...(likes ? [{ title: "관심 분야에 맞는 전공을 찾고 싶어요", note: "내 이력에 적은 목표와 관심사로 골라요", question: { text: "관심 분야에 맞는 전공 추천", goals: [], focus: "major" } }] : []),
    { title: "발표를 키우는 과목을 찾고 있어요", note: "수업목표에 발표 활동이 있는 과목이에요", question: { text: "", goals: ["presentation"], focus: "any" } },
  ].slice(0, 4) as Idea[];
}

/** 가장 먼저 마감되는 e-Class 할 일 한 줄. 조회한 적이 없으면 조회하러 가는 길을 보인다. */
function NextDue() {
  const { api } = useSession();
  const data = useSessionResource(async (signal, student) => {
    const saved = await api.request<EclassSaved>("/eclass", { signal });
    if (saved.studentId !== student.studentId) throw studentChanged();
    return saved;
  });
  if (data.status !== "ready") return null; // 덧붙이는 한 줄이라 못 읽으면 비워 둔다. 오류는 이번 주 화면에서 알린다
  const saved = data.value;
  const next = saved.status === "ready" ? dueThisWeek(saved)[0] : undefined;
  return (
    <div className="next-due">
      <p>
        {saved.status !== "ready" ? (
          "e-Class를 연결하면 이번 주 강의와 과제를 여기에서 알려 드려요."
        ) : Date.parse(saved.checkedAt) < Date.parse(saved.weekStart) ? (
          "이번 주 e-Class를 아직 조회하지 않았어요."
        ) : next ? (
          <>
            <b>{dueText(next.dueAt!, saved.asOf)}까지</b> {next.title} · {next.courseTitle}
          </>
        ) : (
          "이번 주까지 남은 e-Class 할 일이 없어요."
        )}
      </p>
      <Link className="button" to={paths.today}>
        이번 주 할 일 보기
      </Link>
    </div>
  );
}
