import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { apiError, createFakeServer, json, type Handler } from "../../test/fakeServer";
import { AdviceBox, type Advice } from "./AdviceBox";

afterEach(cleanup);

const source = { kind: "official" as const, label: "2026-2 강의계획서", checkedOn: "2026-12-30" };
const advice: Advice = {
  mode: "ai", summary: "시험 비중이 낮은 데이터 과목을 골랐습니다.", notice: null, usage: { inputTokens: 1800, outputTokens: 200 },
  remainingToday: 9, candidates: 24, evaluationNote: "평가 비율은 강의계획서에 적힌 값입니다.",
  picks: [
    { type: "course", reason: "시험이 없고 과제로 평가합니다.", program: null,
      course: { id: "course:V024001", courseId: "V024001", title: "데이터 시각화", kind: "major", term: "2026-2", offering: "past", tags: [], reason: "", source,
        credits: 3, category: "major_elective", otherTrack: false, evaluation: "과제 60% · 출석 20% · 발표 20%" } },
    { type: "program", reason: "데이터 분석을 직접 해 봅니다.", course: null,
      program: { id: "P1", title: "데이터 분석 캠프", organizer: "한성대학교", tags: [], eligibility: "unknown", application: null,
        source: { ...source, label: "학교 공고", url: "https://hsportal.hansung.ac.kr/ko/program/all/view/1" } } },
  ],
};

function open(answer: Handler) {
  const server = createFakeServer({ "POST /advice": answer });
  const onToggle = vi.fn();
  render(<AdviceBox client={server.api} studentId="A" isChosen={() => false} onToggle={onToggle} />);
  return { server, onToggle, bodies: () => server.calls.filter((c) => c.path === "/advice").map((c) => c.body) };
}
const ask = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("적은 질문과 고른 조건을 한 번만 보내고, 고른 이유와 평가 비율을 보여 준다", async () => {
  const { bodies, onToggle } = open(() => json(200, advice));
  expect(screen.getByRole("button", { name: "AI에게 추천받기" }).hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText("원하는 것 적기"), { target: { value: "  데이터 분석 과목  " } });
  fireEvent.click(screen.getByLabelText("시험 비중이 낮은 과목"));
  fireEvent.click(screen.getByLabelText("전공"));
  ask("AI에게 추천받기");
  ask("AI가 고르는 중…"); // 두 번 눌러도 한 번만 묻는다
  const result = within(await screen.findByTestId("advice-result"));
  expect(bodies()).toEqual([{ studentId: "A", text: "데이터 분석 과목", goals: ["no_exam"], focus: "major", useAi: true }]);
  expect(result.getByText("전공선택 · 3학점 · V024001")).toBeTruthy();
  expect(result.getByText("평가 비율: 과제 60% · 출석 20% · 발표 20%")).toBeTruthy();
  expect(result.getByText(/오늘 AI를 9번 더 쓸 수 있습니다/)).toBeTruthy();
  fireEvent.click(result.getByRole("button", { name: "데이터 시각화 담기" }));
  expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ kind: "major", id: "course:V024001", courseId: "V024001", reason: "시험이 없고 과제로 평가합니다.", source }));
  fireEvent.click(result.getByRole("button", { name: "데이터 분석 캠프 담기" }));
  expect(onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "program", id: "P1" }));
});

it("AI 없이도 조건만 골라 찾을 수 있고, 조건은 다섯 개까지 고른다", async () => {
  const { bodies } = open(() => json(200, { ...advice, mode: "rules", usage: null }));
  const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
  for (const box of boxes.slice(0, 5)) fireEvent.click(box);
  expect(boxes[5].disabled).toBe(true);
  ask("AI 없이 바로 찾기");
  expect((await screen.findByTestId("advice-result")).dataset.mode).toBe("rules");
  expect(screen.queryByText(/오늘 AI를/)).toBeNull();
  expect(bodies()[0]).toMatchObject({ useAi: false, text: "", goals: ["easy", "no_exam", "light_work", "presentation", "writing"] });
});

it("실패하면 이전 결과를 남겨 두고 오류를 알린다", async () => {
  let fail = false;
  open(() => (fail ? apiError(500, "INTERNAL_ERROR", "서버 오류") : json(200, advice)));
  fireEvent.click(screen.getByLabelText("평가 부담이 적은 과목"));
  ask("AI에게 추천받기");
  await screen.findByTestId("advice-result");
  fail = true;
  ask("AI에게 추천받기");
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("추천을 받지 못했습니다"));
  expect(screen.getByTestId("advice-result")).toBeTruthy();
});
