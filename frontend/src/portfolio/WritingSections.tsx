import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { paths } from "../app/paths";
import { termName } from "../roadmap/terms";
import { MAX_ENTRIES, MAX_INTRO, MAX_TEXT, type Entry, type Portfolio, type Writing } from "./portfolioApi";
import { activityNote, entryNote } from "./portfolioText";

/** 글을 적는 자리. 소개와 새 경험이 아니면 그 경험의 key다. */
export const INTRO = "intro";
export const NEW = "new";

type Props = {
  sheet: Portfolio;
  drafts: Record<string, string>;
  /** 저장하는 중. 두 번 보내지 않게 단추를 막는다. */
  working: boolean;
  /** 저장하지 못한 자리와 그 까닭. 누른 단추 곁에서 알린다. */
  problem: { place: string; notice: ReactNode } | null;
  onDraft(place: string, text: string | null): void;
  onSave(change: Partial<Pick<Writing, "intro" | "entries">>, place: string): void;
};

/** 나를 소개하는 글. 비어 있으면 종이에 나오지 않는다. */
export function IntroSection({ sheet: { intro }, drafts, working, problem, onDraft, onSave }: Props) {
  const draft = drafts[INTRO];
  const opener = useOpener(draft !== undefined);
  return (
    <section aria-labelledby="portfolio-intro" className={intro ? undefined : "no-print"}>
      <h2 id="portfolio-intro">소개</h2>
      {intro && <p className={draft === undefined ? "resume-text" : "resume-text print-only"}>{intro}</p>}
      {draft === undefined ? (
        <button ref={opener} type="button" className="small more-button" onClick={() => onDraft(INTRO, intro)}>
          {intro ? "소개 고치기" : "소개 쓰기"}
        </button>
      ) : (
        <TextForm
          label="나를 소개하는 글"
          placeholder="어떤 일을 하고 싶은지, 무엇을 꾸준히 해 왔는지 두세 문장으로 적으세요."
          value={draft}
          max={MAX_INTRO}
          working={working}
          ready={draft.trim() !== intro}
          action="소개 저장"
          onChange={(text) => onDraft(INTRO, text)}
          onClose={() => onDraft(INTRO, null)}
          onSubmit={() => onSave({ intro: draft }, INTRO)}
        />
      )}
      {problem?.place === INTRO && problem.notice}
    </section>
  );
}

const EXAMPLE = "예: 네 명이 예약 앱을 만들 때 화면 설계를 맡았다. 사용자 다섯 명에게 시험해 보고 예약 단계를 줄였다.";

/** 대표 경험. 이력의 과목과 활동에서 고르고 한 일을 적는다. */
export function EntriesSection(props: Props) {
  const { sheet, drafts, working, problem, onDraft, onSave } = props;
  const { entries } = sheet;
  const picker = useId();
  const [picked, setPicked] = useState("");
  const draft = drafts[NEW];
  const opener = useOpener(draft !== undefined);
  const groups = recordGroups(sheet);
  const chosen = groups.some(({ options }) => options.some(({ key }) => key === picked)) ? picked : ""; // 그사이 이력에서 없어졌으면 다시 고른다
  return (
    <section aria-labelledby="portfolio-entries" className={entries.some((entry) => entryNote(entry, sheet)) ? undefined : "no-print"}>
      <h2 id="portfolio-entries">대표 경험</h2>
      {entries.length === 0 && <p className="sub">취업 서류에 쓸 경험을 이력에서 고르고, 맡은 일과 배운 것을 적어 두세요.</p>}
      {entries.length > 0 && (
        <ol className="resume-list" data-testid="portfolio-entries">
          {entries.map((entry, index) => (
            <EntryItem key={entry.key} entry={entry} index={index} {...props} />
          ))}
        </ol>
      )}
      {entries.length >= MAX_ENTRIES ? (
        <p className="hint no-print">경험은 {MAX_ENTRIES}개까지 넣을 수 있습니다.</p>
      ) : draft === undefined ? (
        <button ref={opener} type="button" className="small more-button" onClick={() => onDraft(NEW, "")}>
          경험 더하기
        </button>
      ) : (
        <TextForm
          label="한 일과 배운 것"
          placeholder={EXAMPLE}
          value={draft}
          max={MAX_TEXT}
          working={working}
          ready={chosen !== ""}
          action="경험 넣기"
          onChange={(text) => onDraft(NEW, text)}
          onClose={() => onDraft(NEW, null)}
          onSubmit={() => onSave({ entries: [...entries, { key: chosen, title: "", term: null, text: draft }] }, NEW)}
        >
          <div className="field wide">
            <label htmlFor={picker}>어떤 경험인가요?</label>
            <select id={picker} required autoFocus value={chosen} onChange={(event) => setPicked(event.target.value)}>
              <option value="">내 이력에서 고르기</option>
              {groups.map(({ label, options }) => (
                <optgroup key={label} label={label}>
                  {options.map(({ key, text }) => (
                    <option key={key} value={key}>
                      {text}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <small>
              여기에 없는 활동은 <Link to={paths.history}>내 이력</Link>에 먼저 적으세요.
            </small>
          </div>
        </TextForm>
      )}
      {problem?.place === NEW && problem.notice}
    </section>
  );
}

function EntryItem({ entry, index, sheet, drafts, working, problem, onDraft, onSave }: Props & { entry: Entry; index: number }) {
  const { entries } = sheet;
  const { key, title, text } = entry;
  const note = entryNote(entry, sheet);
  const draft = drafts[key];
  const opener = useOpener(draft !== undefined);
  const swap = (other: number) => onSave({ entries: entries.map((mine, at) => (at === index ? entries[other]! : at === other ? entry : mine)) }, key);
  const actions: [string, boolean, () => void][] = [
    ["위로", index > 0, () => swap(index - 1)],
    ["아래로", index < entries.length - 1, () => swap(index + 1)],
    ["빼기", true, () => onSave({ entries: entries.filter((other) => other !== entry) }, key)],
  ];
  return (
    <li className={note === null ? "no-print" : undefined}>
      <b>{title}</b>
      <small>{note ?? "지금 내 이력에 이수한 기록이 없어 인쇄와 복사에서 빠집니다."}</small>
      {text && <p className={draft === undefined ? "resume-text" : "resume-text print-only"}>{text}</p>}
      {draft === undefined ? (
        <div className="row-actions no-print">
          <button ref={opener} type="button" aria-label={`${title} 글 ${text ? "고치기" : "쓰기"}`} onClick={() => onDraft(key, text)}>
            글 {text ? "고치기" : "쓰기"}
          </button>
          {actions.map(([name, shown, act]) => shown && (
            <button key={name} type="button" disabled={working} aria-label={`${title} ${name}`} onClick={act}>
              {name}
            </button>
          ))}
        </div>
      ) : (
        <TextForm
          label={`${title}에서 한 일과 배운 것`}
          placeholder={EXAMPLE}
          value={draft}
          max={MAX_TEXT}
          working={working}
          ready={draft.trim() !== text}
          action="글 저장"
          onChange={(next) => onDraft(key, next)}
          onClose={() => onDraft(key, null)}
          onSubmit={() => onSave({ entries: entries.map((other) => (other === entry ? { ...entry, text: draft } : other)) }, key)}
        />
      )}
      {problem?.place === key && problem.notice}
    </li>
  );
}

/** 이력에서 아직 고르지 않은 활동과 과목. 최근 것이 앞에 온다. */
function recordGroups({ entries, courses, activities }: Portfolio): { label: string; options: { key: string; text: string }[] }[] {
  const used = new Set(entries.map(({ key }) => key));
  const mine = (major: boolean) => [...courses].reverse().filter(({ group }) => (group === "major") === major).map(({ key, title, term }) => ({ key, text: `${title} (${termName(term)})` }));
  return [
    { label: "활동과 자격", options: activities.map((activity) => ({ key: activity.key, text: `${activity.title} (${activityNote(activity)})` })) },
    { label: "전공 과목", options: mine(true) },
    { label: "교양과 그 밖의 과목", options: mine(false) },
  ]
    .map(({ label, options }) => ({ label, options: options.filter(({ key }) => !used.has(key)) }))
    .filter(({ options }) => options.length > 0);
}

/** 글 적는 칸을 닫으면 그 칸을 열었던 단추로 초점을 돌려준다. */
function useOpener(open: boolean) {
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) button.current?.focus();
    was.current = open;
  }, [open]);
  return button;
}

type TextFormProps = {
  label: string;
  placeholder: string;
  value: string;
  max: number;
  working: boolean;
  /** 저장할 것이 있는지. */
  ready: boolean;
  action: string;
  onChange(text: string): void;
  onClose(): void;
  onSubmit(): void;
  /** 글 위에 놓는 고르는 칸. */
  children?: ReactNode;
};

function TextForm({ label, placeholder, value, max, working, ready, action, onChange, onClose, onSubmit, children }: TextFormProps) {
  const id = useId();
  return (
    <form
      className="add-item no-print"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {children}
      <div className="field wide resume-write">
        <label htmlFor={id}>{label}</label>
        <textarea id={id} autoFocus={!children} value={value} maxLength={max} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
        <small>
          {value.length} / {max}자
        </small>
      </div>
      <button type="submit" className="primary" disabled={!ready || working}>
        {working ? "저장하는 중…" : action}
      </button>
      <button type="button" className="bare" disabled={working} onClick={onClose}>
        닫기
      </button>
    </form>
  );
}
