import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { type Attempt, type QuestApi, type ReviewQuest } from "./contracts";
import { QuestScreen } from "./QuestScreen";
import { ResultsScreen } from "./ResultsScreen";

afterEach(cleanup);

const review: ReviewQuest = {
  questId: "Q-1", version: 1, status: "draft", validationErrors: [],
  objective: "자료 구조", prompt: "먼저 들어온 자료는?", explanation: "선입선출", correctOptionId: "o1",
  options: [{ optionId: "o1", text: "첫 자료" }, { optionId: "o2", text: "마지막 자료" }],
  sources: [{ pageNumber: 1, quote: "선입선출을 따른다." }],
};
const playable = {
  questId: "Q-1", version: 1, courseId: "C-1", documentId: "D-1",
  prompt: review.prompt, options: review.options,
};
const attempt: Attempt = {
  ...playable, attemptId: "A-1", questVersion: 1, attemptNumber: 1, isLatest: true,
  selectedOptionId: "o1", correctOptionId: "o1", isCorrect: true,
  feedback: "선입선출", sources: review.sources, submittedAt: "2026-12-16T01:00:00Z",
};

function apiWith(overrides: Partial<QuestApi>): QuestApi {
  return {
    courses: async () => [{ courseId: "C-1", title: "동명 과목" }, { courseId: "C-2", title: "동명 과목" }],
    documents: async () => [{ documentId: "D-1", courseId: "C-1", filename: "fixture.pdf", status: "ready" }],
    generationJob: async () => ({ documentId: "D-1", stage: "generate", status: "succeeded", errorCode: null }),
    review: async () => [review],
    save: async (_id, version, fields) => ({ ...review, ...fields, version: version + 1 }),
    approve: async () => ({ ...review, status: "approved" }),
    playable: async () => [playable],
    submit: async () => attempt,
    history: async () => [attempt],
    attempt: async () => attempt,
    pages: async () => ({ pages: [{ pageNumber: 1, text: "fixture 본문" }] }),
    ...overrides,
  };
}

function open(path: string, api: QuestApi) {
  const router = createMemoryRouter([
    { path: "/quests", element: <QuestScreen api={api} /> },
    { path: "/results", element: <ResultsScreen api={api} /> },
  ], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

it("수정 실패 뒤 내용을 유지하고 저장된 버전으로만 승인한다", async () => {
  const save = vi.fn<QuestApi["save"]>().mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce({ ...review, version: 2, prompt: "수정한 문제" });
  const approve = vi.fn<QuestApi["approve"]>().mockResolvedValue({ ...review, version: 2, status: "approved" });
  open("/quests?courseId=C-1&documentId=D-1&questId=Q-1", apiWith({ save, approve }));
  const prompt = await screen.findByRole("textbox", { name: "문제" }) as HTMLTextAreaElement;
  fireEvent.change(prompt, { target: { value: "수정한 문제" } });
  expect((screen.getByRole("button", { name: "문항 승인" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
  await screen.findByRole("alert");
  expect(prompt.value).toBe("수정한 문제");
  fireEvent.click(screen.getByRole("button", { name: "수정 저장" }));
  await screen.findByText("변경을 저장했습니다.");
  fireEvent.click(screen.getByRole("button", { name: "문항 승인" }));
  expect(await screen.findByText(/문항을 승인했습니다/)).toBeTruthy();
  expect(approve).toHaveBeenCalledWith("Q-1", 2, expect.any(AbortSignal));
});

it("선택 전에 제출이 잠기고 응답을 잃어도 같은 요청 ID로 재시도한다", async () => {
  let fail!: (error: Error) => void;
  const submit = vi.fn<QuestApi["submit"]>()
    .mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }))
    .mockResolvedValueOnce(attempt);
  open("/quests?mode=play&courseId=C-1", apiWith({ submit }));
  const answer = await screen.findByRole("radio", { name: "첫 자료" });
  const button = screen.getByRole("button", { name: "답안 제출" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(answer, { detail: 1 });
  expect(screen.queryByText(/정답입니다/)).toBeNull();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(submit).toHaveBeenCalledTimes(1);
  await act(() => fail(new Error("lost response")));
  fireEvent.click(await screen.findByRole("button", { name: "같은 답으로 다시 제출" }));
  expect(submit.mock.calls[0][0]).toEqual(submit.mock.calls[1][0]);
  expect(await screen.findByRole("link", { name: "채점 결과 보기" })).toBeTruthy();
});

it("과목을 전환하면 늦게 도착한 기존 과목 기록을 표시하지 않는다", async () => {
  let finish!: (attempts: Attempt[]) => void;
  const history = vi.fn<QuestApi["history"]>((id) => id === "C-1"
    ? new Promise((resolve) => { finish = resolve; })
    : Promise.resolve([]));
  open("/results?courseId=C-1", apiWith({ history }));
  const filter = await screen.findByRole("combobox", { name: "과목" });
  await waitFor(() => expect(history).toHaveBeenCalledTimes(1));
  fireEvent.change(filter, { target: { value: "C-2" } });
  await screen.findByText("저장된 풀이 기록이 없습니다.");
  expect(history.mock.calls[0][1].aborted).toBe(true);
  await act(() => finish([attempt]));
  expect(screen.queryByText(attempt.prompt)).toBeNull();
});

it("재생성 상태를 조회하고 완료 후 새 목록을 불러온다", async () => {
  const generationJob = vi.fn<QuestApi["generationJob"]>()
    .mockResolvedValueOnce({ documentId: "D-1", stage: "generate", status: "running", errorCode: null })
    .mockResolvedValue({ documentId: "D-1", stage: "generate", status: "succeeded", errorCode: null });
  const loadReview = vi.fn<QuestApi["review"]>()
    .mockResolvedValueOnce([])
    .mockResolvedValue([review]);
  const router = open("/quests?courseId=C-1&documentId=D-1&jobId=J-1", apiWith({ generationJob, review: loadReview }));
  await screen.findByText("문항을 생성하고 있습니다…");
  expect(generationJob).toHaveBeenCalledWith("J-1", expect.any(AbortSignal));
  const refresh = await screen.findByRole("button", { name: "생성 문항 목록 갱신" }, { timeout: 4000 });
  fireEvent.click(refresh);
  await screen.findByRole("option", { name: /검수 대기.*먼저 들어온 자료/ });
  expect(router.state.location.search).not.toContain("jobId");
});

it("근거 본문을 열지 못해도 결과를 유지하고 같은 문서로 재시도한다", async () => {
  const pages = vi.fn<QuestApi["pages"]>()
    .mockRejectedValueOnce(new Error("failed source"))
    .mockResolvedValueOnce({ pages: [{ pageNumber: 1, text: "복구된 근거 본문" }] });
  open("/results?courseId=C-1&attemptId=A-1", apiWith({ pages }));
  fireEvent.click(await screen.findByRole("button", { name: "1쪽 본문 보기" }));
  await screen.findByRole("alert");
  expect(screen.getByText("정답입니다.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
  await screen.findByText("복구된 근거 본문");
  expect(pages.mock.calls.map(([documentId]) => documentId)).toEqual(["D-1", "D-1"]);
});

it("작업 상태 조회를 재시도한 뒤 생성 실패를 완료로 표시하지 않는다", async () => {
  const generationJob = vi.fn<QuestApi["generationJob"]>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ documentId: "D-1", stage: "generate", status: "queued", errorCode: null })
    .mockResolvedValue({ documentId: "D-1", stage: "generate", status: "failed", errorCode: "MODEL_RATE_LIMIT" });
  open("/quests?courseId=C-1&documentId=D-1&jobId=J-1", apiWith({ generationJob, review: async () => [] }));
  fireEvent.click(await screen.findByRole("button", { name: "다시 불러오기" }));
  await screen.findByText("문항 생성 순서를 기다리고 있습니다.");
  await screen.findByText(/MODEL_RATE_LIMIT/, {}, { timeout: 4000 });
  expect(generationJob.mock.calls.map(([id]) => id)).toEqual(["J-1", "J-1", "J-1"]);
  expect(screen.queryByRole("button", { name: "생성 문항 목록 갱신" })).toBeNull();
});

it("자료를 교체하면 취소를 무시한 이전 생성 상태를 버린다", async () => {
  let deliver!: (job: Awaited<ReturnType<QuestApi["generationJob"]>>) => void;
  const generationJob = vi.fn<QuestApi["generationJob"]>(() => new Promise((resolve) => { deliver = resolve; }));
  const api = apiWith({
    generationJob,
    documents: async () => ["D-1", "D-2"].map((documentId) => ({
      documentId, courseId: "C-1", filename: documentId + ".pdf", status: "ready",
    })),
  });
  open("/quests?courseId=C-1&documentId=D-1&jobId=J-1", api);
  const selector = await screen.findByRole("combobox", { name: "자료" });
  await waitFor(() => expect(generationJob).toHaveBeenCalledTimes(1));
  fireEvent.change(selector, { target: { value: "D-2" } });
  expect(generationJob.mock.calls[0][1].aborted).toBe(true);
  await act(() => deliver({ documentId: "D-1", stage: "generate", status: "succeeded", errorCode: null }));
  expect(screen.queryByRole("button", { name: "생성 문항 목록 갱신" })).toBeNull();
});
