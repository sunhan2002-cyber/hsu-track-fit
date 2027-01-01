import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { ErrorNotice } from "../components/ErrorNotice";
import { Icon } from "../components/Icon";
import { useReloadPlan } from "../plan/PlanProvider";
import { useAction } from "../session/useAction";
import { PlanComparison } from "./PlanComparison";
import type { NewPlan, Roadmap } from "./roadmapApi";
import { useRoadmapApi } from "./useRoadmapApi";

const MAX_NAME = 30;
/** 이 계획을 여는 주소. 새로고침하거나 뒤로 가도 같은 계획을 본다. */
export const planLink = ({ roadmapId }: Roadmap) => ({ search: `?${new URLSearchParams({ plan: roadmapId })}` });

type Props = {
  /** 대표 계획이 맨 앞이다. */
  plans: readonly Roadmap[];
  selected: Roadmap;
  nameOf(courseId: string): string;
  /** 바뀐 목록을 알린다. open이 있으면 그 계획을 연다. */
  onChange(plans: readonly Roadmap[], open?: Roadmap): void;
};

/** 계획을 여러 안으로 만들어 고르고, 이름을 바꾸고, 대표를 정하고, 나란히 비교한다. 계획의 내용은 바꾸지 않는다. */
export function PlanPicker({ plans, selected, nameOf, onChange }: Props) {
  const id = useId();
  const roadmapApi = useRoadmapApi();
  const reloadPlan = useReloadPlan();
  const { working, error, run } = useAction();
  const [asking, setAsking] = useState<"new" | "name" | "delete" | null>(null);
  const [comparing, setComparing] = useState(false);
  const several = plans.length > 1;
  const main = plans.find(({ isMain }) => isMain) ?? plans[0]!;
  const close = () => setAsking(null);
  const finish = (next: readonly Roadmap[], open?: Roadmap) => {
    close();
    onChange(next, open);
    reloadPlan(); // '내 계획' 패널은 대표 계획을 보여 준다
  };
  const others = ({ roadmapId }: Roadmap) => plans.filter((plan) => plan.roadmapId !== roadmapId);
  const create = (plan: Omit<NewPlan, "studentId">) => run(() => roadmapApi.create({ studentId: selected.studentId, ...plan }), (next) => finish([...plans, next], next));
  const rename = (name: string) =>
    run(() => roadmapApi.setSettings(selected.roadmapId, { name }), (next) => finish(plans.map((plan) => (plan.roadmapId === next.roadmapId ? next : plan))));
  const makeMain = (plan: Roadmap) =>
    run(() => roadmapApi.setSettings(plan.roadmapId, { isMain: true }), (next) => finish([next, ...others(next).map((other) => ({ ...other, isMain: false }))]));
  const remove = () =>
    run(async () => {
      await roadmapApi.remove(selected.roadmapId, selected.version);
      return roadmapApi.list(); // 대표를 지웠으면 서버가 다른 계획을 대표로 정한다
    }, (next) => finish(next, next[0]));

  return (
    <section className="plan-picker" aria-labelledby={id}>
      <header className="section-head">
        <h2 id={id}>내 계획안</h2>
        <div className="buttons">
          {several && (
            <button type="button" className="small" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
              {comparing ? "비교 접기" : "나란히 비교"}
            </button>
          )}
          <button type="button" className="small" aria-expanded={asking === "new"} onClick={() => setAsking(asking === "new" ? null : "new")}>
            <Icon name="plus" size={18} />
            다른 안 만들기
          </button>
        </div>
      </header>
      {asking === "new" && <NewPlanForm base={selected} working={working} onCreate={create} onCancel={close} />}
      {several ? (
        <>
          <nav className="chips" aria-label="계획안 고르기">
            {plans.map((plan) => {
              const text = (
                <>
                  {plan.name}
                  {plan.isMain && <small>대표</small>}
                </>
              );
              return plan === selected ? (
                <a key={plan.roadmapId} aria-current="page">
                  {text}
                </a>
              ) : (
                <Link key={plan.roadmapId} to={planLink(plan)}>
                  {text}
                </Link>
              );
            })}
          </nav>
          <div className="plan-about">
            <p className="sub" data-testid="main-plan">
              {selected === main ? "대표 계획입니다." : `대표 계획은 '${main.name}'입니다.`} 졸업 점검, 이번 주 할 일, 추천은 대표 계획을 기준으로 합니다.
            </p>
            <div className="buttons">
              {selected !== main && (
                <button type="button" className="small" disabled={working} onClick={() => makeMain(selected)}>
                  대표로 정하기
                </button>
              )}
              <button type="button" className="small bare" disabled={working} aria-expanded={asking === "name"} onClick={() => setAsking("name")}>
                이름 바꾸기
              </button>
              <button type="button" className="small bare" disabled={working} aria-expanded={asking === "delete"} onClick={() => setAsking("delete")}>
                지우기
              </button>
            </div>
          </div>
        </>
      ) : (
        asking !== "new" && <p className="sub">지금은 계획이 하나입니다. 다른 안을 만들면 학점과 문제를 나란히 비교하고 하나를 대표로 정할 수 있습니다.</p>
      )}
      <p className="sub">
        <Link to={paths.explore}>다른 로드맵을 찾아</Link> 계획안으로 가져오거나, 이 계획을 <Link to={{ pathname: paths.explore, search: `?${new URLSearchParams({ share: selected.roadmapId })}` }}>익명으로 공개</Link>할 수 있습니다.
      </p>
      {asking === "name" && <NameForm key={selected.roadmapId} plan={selected} working={working} onRename={rename} onCancel={close} />}
      {asking === "delete" && (
        <div className="confirm-box" role="group" aria-label="계획 지우기 확인">
          <p>
            '{selected.name}' 계획을 지울까요? 담은 과목과 저장본 이력이 함께 지워지고 되돌릴 수 없습니다. 이 계획을 공개했다면 공개한 것도 함께 내려갑니다.
            {selected === main && " 대표 계획이라, 지우면 가장 최근에 고친 다른 안이 대표가 됩니다."}
          </p>
          <button type="button" className="primary" disabled={working} onClick={remove}>
            {working ? "지우는 중…" : "지우기"}
          </button>
          <button type="button" disabled={working} onClick={close}>
            지우지 않기
          </button>
        </div>
      )}
      {error !== null && <ErrorNotice title="계획안을 바꾸지 못했습니다" error={error} />}
      {several && comparing && <PlanComparison plans={plans} selected={selected} main={main} nameOf={nameOf} working={working} onMain={makeMain} />}
    </section>
  );
}

function NewPlanForm({ base, working, onCreate, onCancel }: { base: Roadmap; working: boolean; onCreate(plan: Omit<NewPlan, "studentId">): void; onCancel(): void }) {
  const [name, setName] = useState("");
  const [copy, setCopy] = useState(true);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onCreate({ name: name.trim() || undefined, copyFrom: copy ? base.roadmapId : undefined });
  };
  return (
    <form className="add-item" aria-label="다른 안 만들기" onSubmit={submit}>
      <label>
        이름 (선택)
        <input value={name} maxLength={MAX_NAME} placeholder="예: 빅데이터 중심" autoFocus disabled={working} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        시작할 내용
        <select value={copy ? "copy" : "empty"} disabled={working} onChange={(e) => setCopy(e.target.value === "copy")}>
          <option value="copy">{base.name}의 저장된 계획 복사</option>
          <option value="empty">빈 계획</option>
        </select>
      </label>
      <button type="submit" className="primary" disabled={working}>
        {working ? "만드는 중…" : "만들기"}
      </button>
      <button type="button" disabled={working} onClick={onCancel}>
        취소
      </button>
      <p className="hint">지금 고치고 있는 내용으로 새 안을 만들려면, 저장할 때 '새 안으로 저장'을 누르세요.</p>
    </form>
  );
}

function NameForm({ plan, working, onRename, onCancel }: { plan: Roadmap; working: boolean; onRename(name: string): void; onCancel(): void }) {
  const [name, setName] = useState(plan.name);
  return (
    <form
      className="add-item"
      aria-label="계획 이름 바꾸기"
      onSubmit={(event) => {
        event.preventDefault();
        onRename(name.trim());
      }}
    >
      <label>
        계획 이름
        <input value={name} maxLength={MAX_NAME} required autoFocus disabled={working} onChange={(e) => setName(e.target.value)} />
      </label>
      <button type="submit" className="primary" disabled={working || !name.trim() || name.trim() === plan.name}>
        {working ? "저장하는 중…" : "이름 저장"}
      </button>
      <button type="button" disabled={working} onClick={onCancel}>
        취소
      </button>
    </form>
  );
}
