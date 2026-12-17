import { useEffect, useRef, useState } from "react";
import { usePageTitle } from "../app/usePageTitle";
import { type Selection } from "../features/quests/contracts";
import { Notice, QuestionCard } from "../features/quests/QuizUi";
import { applySelection } from "../features/quests/selection";
import "./mirror.css";

const sample = {
  questId: "lab-mirror-card",
  version: 1,
  prompt: "3D 카드에서 선지를 선택하세요.",
  options: [{ optionId: "left", text: "왼쪽 카드" }, { optionId: "center", text: "가운데 카드" }, { optionId: "right", text: "오른쪽 카드" }],
};

type Camera = "off" | "starting" | "on" | "failed";

export function MirrorExperiment() {
  usePageTitle("3D·미러 실험");
  const [camera, setCamera] = useState<Camera>("off");
  const [selected, setSelected] = useState<Selection>();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef(0);

  function release() {
    request.current += 1;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }

  useEffect(() => release, []);

  async function start() {
    const ticket = ++request.current;
    setCamera("starting");
    try {
      const incoming = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      if (request.current !== ticket || !video.current) {
        incoming.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = incoming;
      incoming.getVideoTracks().forEach((track) => track.addEventListener("ended", () => {
        if (request.current === ticket) {
          release();
          setCamera("failed");
        }
      }, { once: true }));
      video.current.srcObject = incoming;
      await video.current.play();
      if (request.current === ticket) setCamera("on");
    } catch {
      if (request.current === ticket) {
        release();
        setCamera("failed");
      }
    }
  }

  return <section className="quiz quiz-stack">
    <h1>3D·미러 실험</h1>
    <p>실험용 카드입니다. 영상은 현재 기기에서 미러 화면에만 사용합니다.</p>
    <div className="quiz-actions">
      {camera === "on" || camera === "starting"
        ? <button type="button" onClick={() => { release(); setCamera("off"); }}>카메라 끄기</button>
        : <button type="button" onClick={() => void start()}>카메라 켜기</button>}
    </div>
    {camera === "starting" && <Notice>카메라 권한을 확인하고 있습니다…</Notice>}
    {camera === "failed" && <Notice>카메라를 사용할 수 없습니다. 2D 카드로 계속 선택할 수 있습니다.</Notice>}
    <div className="mirror-stage" data-camera={camera}>
      <video ref={video} autoPlay muted playsInline aria-hidden="true" />
      <QuestionCard quest={sample} selected={selected?.optionId ?? ""} onSelect={(event) => applySelection(sample, event, setSelected)} />
    </div>
    {selected && <Notice>{sample.options.find((option) => option.optionId === selected.optionId)?.text} 선택됨</Notice>}
  </section>;
}
