import { useId, useMemo, useRef, useState } from "react";
import { usePageTitle } from "../../app/usePageTitle";
import { type Selection } from "../../features/quests/contracts";
import { Notice, QuestionCard } from "../../features/quests/QuizUi";
import { applySelection } from "../../features/quests/selection";
import { handErrors, watchOnce, type LoadHandDetector } from "./hand";
import { loadHandDetector } from "./handLandmarker";
import { useDeviceSelect, type DeviceSelectProps, type InputRecord } from "./useDeviceSelect";
import { listenOnce, voiceErrors, voiceSupported } from "./voice";
import "./input.css";

const MODES: Record<Selection["inputMode"], string> = { click: "클릭", keyboard: "키보드", hand: "손", voice: "음성" };
/** 고를 번호를 화면이 정해 줘야 잘못 읽었는지 기록만 보고 알 수 있다. */
const TARGETS = [2, 3, 1];
const OPTIONS = [1, 2, 3].map((number) => ({ optionId: `option-${number}`, text: `${number}번 보기` }));

const numberOf = (optionId: string) => OPTIONS.findIndex((option) => option.optionId === optionId) + 1;

type Row = InputRecord & { target: number };

const pickedLabel = ({ picked, target }: Row) =>
  picked === null ? "고르지 않음" : picked === target ? `${picked}번` : `${picked}번 (목표와 다름)`;
const timeLabel = ({ ms }: Row) => ms === null ? "" : `${(ms / 1000).toFixed(1)}초`;

async function permission(name: string) {
  try {
    return (await navigator.permissions.query({ name: name as PermissionName })).state;
  } catch {
    return "확인할 수 없음";
  }
}

async function report(rows: Row[]) {
  return [
    `브라우저: ${navigator.userAgent}`,
    `마이크 권한: ${await permission("microphone")}, 카메라 권한: ${await permission("camera")}`,
    "",
    "| 목표 | 입력 | 읽은 내용 | 고른 번호 | 걸린 시간 |",
    "|---|---|---|---|---|",
    ...rows.map((row) => `| ${row.target}번 | ${MODES[row.mode]} | ${row.read} | ${pickedLabel(row)} | ${timeLabel(row)} |`),
  ].join("\n");
}

function VoiceSelect(props: DeviceSelectProps) {
  const [agreed, setAgreed] = useState(false);
  const { phase, message, start, cancel } = useDeviceSelect("voice", voiceErrors, props);
  const agreeId = useId();
  if (!voiceSupported()) return <section className="quiz-card quiz-stack">
    <h2>음성</h2>
    <Notice>이 브라우저는 음성 인식을 지원하지 않습니다. 클릭이나 키보드로 골라 주세요.</Notice>
  </section>;
  return <section className="quiz-card quiz-stack">
    <h2>음성</h2>
    <p>“두 번째”처럼 말해 주세요. “2번”은 짧아서 알아듣지 못할 때가 있습니다.</p>
    <p className="input-agree">
      <input id={agreeId} type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
      <label htmlFor={agreeId}>말소리가 브라우저 회사의 서버로 전송될 수 있음을 확인했습니다.</label>
    </p>
    <div className="quiz-actions">
      {phase === "idle"
        ? <button type="button" disabled={props.disabled || !agreed} onClick={() => start(listenOnce)}>음성으로 고르기</button>
        : <button type="button" onClick={cancel}>그만 듣기</button>}
    </div>
    {phase === "asking" && <Notice>마이크 권한을 확인하고 있습니다…</Notice>}
    {phase === "reading" && <Notice>듣고 있습니다…</Notice>}
    {message && <Notice>{message}</Notice>}
  </section>;
}

function HandSelect({ load, ...props }: DeviceSelectProps & { load: LoadHandDetector | null }) {
  const { phase, message, start, cancel } = useDeviceSelect("hand", handErrors, props);
  const video = useRef<HTMLVideoElement>(null);
  // 브라우저는 https나 localhost가 아닌 주소에서는 mediaDevices를 주지 않는다.
  if (!load || !navigator.mediaDevices) return <section className="quiz-card quiz-stack">
    <h2>손</h2>
    <Notice>
      {load ? "이 브라우저나 주소에서는 카메라를 쓸 수 없습니다(https 주소가 필요합니다)." : "손 인식 도구를 아직 연결하지 않아 쓸 수 없습니다."}
      {" "}클릭이나 키보드로 골라 주세요.
    </Notice>
  </section>;
  return <section className="quiz-card quiz-stack">
    <h2>손</h2>
    <p>검지부터 차례로 펴서 번호만큼 보여 주세요. 엄지는 세지 않습니다. 영상은 이 기기에서만 쓰고 저장하지 않습니다.</p>
    <video ref={video} className="input-camera" hidden={phase !== "reading"} muted playsInline aria-hidden="true" />
    <div className="quiz-actions">
      {phase === "idle"
        ? <button type="button" disabled={props.disabled} onClick={() => start(watchOnce(video.current!, load))}>손으로 고르기</button>
        : <button type="button" onClick={cancel}>카메라 끄기</button>}
    </div>
    {phase === "asking" && <Notice>카메라를 준비하고 있습니다…</Notice>}
    {phase === "reading" && <Notice>손을 보고 있습니다…</Notice>}
    {message && <Notice>{message}</Notice>}
  </section>;
}

export function InputExperiment({ loadDetector = loadHandDetector }: { loadDetector?: LoadHandDetector | null }) {
  usePageTitle("손·음성 입력 실험");
  const [round, setRound] = useState(0);
  const [selected, setSelected] = useState<Selection>();
  const [manualPicks, setManualPicks] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [copied, setCopied] = useState("");

  const target = TARGETS[round % TARGETS.length];
  const quest = useMemo(
    () => ({ questId: `lab-input-${round + 1}`, version: 1, prompt: `${target}번 보기를 골라 보세요.`, options: OPTIONS }),
    [round, target],
  );
  const picked = selected && numberOf(selected.optionId);

  /** 클릭·키보드·손·음성이 모두 지나는 길. 제출은 아래 단추만 한다. */
  const select = (event: Selection) => applySelection(quest, event, setSelected);
  const record = (entry: InputRecord) => {
    setRows((current) => [...current, { ...entry, target }]);
    setCopied("");
  };
  const device: DeviceSelectProps = { quest, disabled: submitted, manualPicks, onSelect: select, onRecord: record };

  async function copy() {
    try {
      await navigator.clipboard.writeText(await report(rows));
      setCopied("기록을 복사했습니다.");
    } catch {
      setCopied("복사하지 못했습니다. 표를 직접 선택해 복사해 주세요.");
    }
  }

  return <section className="quiz quiz-stack" aria-labelledby="page-title">
    <h1 id="page-title">손·음성 입력 실험</h1>
    <p>말이나 손으로 번호를 골라 봅니다. 읽은 번호는 고르기만 하며, 제출은 단추를 눌러야 합니다. 클릭과 키보드로도 언제든 고를 수 있습니다.</p>

    <form className="quiz-card quiz-stack" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }}>
      <QuestionCard quest={quest} selected={selected?.optionId ?? ""} disabled={submitted} onSelect={(event) => {
        select(event);
        setManualPicks(manualPicks + 1);
        record({ mode: event.inputMode, read: "", picked: numberOf(event.optionId), ms: null });
      }} />
      <Notice>
        {!selected ? "아직 고르지 않았습니다."
          : submitted ? `${picked}번으로 제출했습니다. 실험이라 서버에 저장하지 않습니다.`
          : `${picked}번을 골랐습니다(${MODES[selected.inputMode]}). 아직 제출하지 않았습니다.`}
      </Notice>
      <div className="quiz-actions">
        <button type="submit" disabled={!selected || submitted}>답안 제출</button>
        <button type="button" onClick={() => { setRound(round + 1); setSelected(undefined); setSubmitted(false); }}>다음 문항</button>
      </div>
    </form>

    <VoiceSelect {...device} />
    <HandSelect {...device} load={loadDetector} />

    <section className="quiz-card quiz-stack">
      <h2>기록</h2>
      {rows.length === 0 ? <p>아직 기록이 없습니다. 기록은 이 화면을 떠나면 사라집니다.</p> : <>
        <table className="data-table">
          <thead><tr><th>목표</th><th>입력</th><th>읽은 내용</th><th>고른 번호</th><th>걸린 시간</th></tr></thead>
          <tbody>
            {rows.map((row, index) => <tr key={index}>
              <td data-label="목표">{row.target}번</td>
              <td data-label="입력">{MODES[row.mode]}</td>
              <td data-label="읽은 내용">{row.read}</td>
              <td data-label="고른 번호">{pickedLabel(row)}</td>
              <td data-label="걸린 시간">{timeLabel(row)}</td>
            </tr>)}
          </tbody>
        </table>
        <div className="quiz-actions"><button type="button" onClick={() => void copy()}>기록 복사</button></div>
        {copied && <Notice>{copied}</Notice>}
      </>}
    </section>
  </section>;
}
