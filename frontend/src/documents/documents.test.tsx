import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, json, students, type Handler } from "../test/fakeServer";
import type { Student } from "../session/sessionApi";
import type { DocumentDetail, Job, JobStatus } from "./documentsApi";
import { pollTiming } from "./pdfRules";

/*
 * 테스트 전용 가짜 서버. 응답 모양·오류 코드는 재겸 PR #3(0d74bcb) 실제 서버에 실제 PDF를 올려 확인한 값에 맞췄다.
 * 추출 결과는 계획(plan)대로 흉내 낼 뿐 원광 엔진을 대신하지 않는다. 실제 서버 검증은 보고서에 따로 적는다.
 */

const A = students.noGoal;
const B = students.withGoal;
const saved = { ...pollTiming };

beforeEach(() => {
  pollTiming.intervalMs = 10;
  pollTiming.limitMs = 5000;
});

afterEach(() => {
  cleanup();
  Object.assign(pollTiming, saved);
});

const courses = [
  { courseId: "SYN-COURSE-01", title: "자료구조 학습 실습", credits: 3, sourceStatus: "synthetic", applicabilityStatus: "applies" },
  { courseId: "SYN-COURSE-02", title: "소프트웨어 검증 실습", credits: 3, sourceStatus: "synthetic", applicabilityStatus: "applies" },
  { courseId: "SYN-COURSE-03", title: "진로 프로젝트 실습", credits: 2, sourceStatus: "synthetic", applicabilityStatus: "applies" },
];

const textPages = (count: number) => Array.from({ length: count }, (_, i) => ({ pageNumber: i + 1, text: `${i + 1}쪽 본문: 검증 기법 설명` }));

/** 업로드·재시도마다 하나씩 쓰는 추출 결과 계획. steps는 끝나기 전 조회마다 보여 줄 작업 상태다. */
type Plan = {
  steps?: JobStatus[];
  outcome: "ready" | { failureCode: string; canRetry: boolean };
  pages?: { pageNumber: number; text: string }[];
  /** 첫 작업 조회 응답을 테스트가 직접 보낼 때까지 붙잡는다(늦은 응답 재현). */
  hold?: boolean;
};

let seq = 0;

function documentsServer(initial: Student = A, overrides: Record<string, Handler> = {}) {
  const box = { current: initial };
  const docs: Record<string, DocumentDetail[]> = { [A.studentId]: [], [B.studentId]: [] };
  const plans: Plan[] = [];
  const held = deferred<Response>();
  const failures = { jobPolls: 0 };
  const stamp = () => new Date(Date.UTC(2026, 11, 16, 3, 0, ++seq)).toISOString();
  const summary = ({ pages: _pages, ...rest }: DocumentDetail) => rest;
  const mine = (doc: DocumentDetail) => doc.studentId === box.current.studentId && docs[doc.studentId].includes(doc);
  const notFound = (what: string) => apiError(404, `${what}_NOT_FOUND`, "찾을 수 없습니다.");

  function finish(doc: DocumentDetail, job: Job, plan: Plan) {
    job.finishedAt = stamp();
    if (plan.outcome === "ready") {
      job.status = "succeeded";
      Object.assign(doc, { status: "ready", failureCode: null, canRetry: false, pages: plan.pages ?? textPages(3) });
    } else {
      job.status = "failed";
      job.errorCode = plan.outcome.failureCode;
      Object.assign(doc, { status: "failed", failureCode: plan.outcome.failureCode, canRetry: plan.outcome.canRetry });
    }
  }

  function startJob(doc: DocumentDetail, plan: Plan) {
    const jobId = `J-${++seq}`;
    const steps = [...(plan.steps ?? ["running"])];
    const job: Job = { jobId, documentId: doc.documentId, stage: "extract", status: "queued", errorCode: null, questIds: [], createdAt: stamp(), finishedAt: null };
    let first = true;
    server.routes[`GET /jobs/${jobId}`] = () => {
      if (!mine(doc)) return notFound("JOB"); // 실제 서버처럼 현재 학생의 작업이 아니면 404
      if (failures.jobPolls > 0) {
        failures.jobPolls -= 1;
        throw new TypeError("Failed to fetch");
      }
      if (plan.hold && first) {
        first = false;
        return held.promise;
      }
      const next = steps.shift();
      if (next) {
        job.status = next;
        doc.status = next === "running" ? "extracting" : "uploaded";
      } else if (job.status !== "succeeded" && job.status !== "failed") {
        finish(doc, job, plan);
      }
      return json(200, { ...job });
    };
    return json(202, { documentId: doc.documentId, jobId, status: "queued" });
  }

  function addDoc(student: Student, fields: Partial<DocumentDetail> & { filename: string; courseId: string }): DocumentDetail {
    const doc: DocumentDetail = {
      documentId: `D-${++seq}`,
      studentId: student.studentId,
      byteSize: 46274,
      status: "uploaded",
      failureCode: null,
      canRetry: false,
      createdAt: stamp(),
      pages: [],
      ...fields,
    };
    docs[student.studentId].unshift(doc);
    const path = `/documents/${doc.documentId}`;
    server.routes[`GET ${path}`] = () => (mine(doc) ? json(200, doc) : notFound("DOCUMENT"));
    server.routes[`DELETE ${path}`] = () => {
      if (!mine(doc)) return notFound("DOCUMENT");
      docs[doc.studentId] = docs[doc.studentId].filter((d) => d !== doc);
      return new Response(null, { status: 204 });
    };
    server.routes[`POST ${path}/retry`] = () => {
      if (!doc.canRetry) return apiError(409, "RETRY_NOT_ALLOWED", "다시 시도할 수 없는 자료입니다. 파일을 확인해 새로 올리세요.");
      Object.assign(doc, { status: "uploaded", failureCode: null, canRetry: false });
      return startJob(doc, plans.shift() ?? { outcome: "ready" });
    };
    server.routes[`POST ${path}/quests`] = () =>
      doc.status === "ready"
        ? json(202, { documentId: doc.documentId, jobId: `G-${++seq}`, status: "queued" })
        : apiError(409, "DOCUMENT_NOT_READY", "본문 추출이 끝난 자료만 문항을 만들 수 있습니다.");
    return doc;
  }

  const server = createFakeServer({
    "GET /demo/sessions/current": () => json(200, { student: box.current }),
    "GET /demo/students": () => json(200, [A, B]),
    "GET /catalog": () => json(200, { courses, rules: [], calendar: [] }),
    "GET /roadmaps": () =>
      json(200, [
        {
          roadmapId: `RM-${box.current.studentId}`,
          studentId: box.current.studentId,
          version: 1,
          sourceRoadmapId: "SYN-ROADMAP",
          updatedAt: "2026-12-16T02:00:00+00:00",
          items: [
            { itemId: "I-1", courseId: "SYN-COURSE-01", term: "2027-1", kind: "course", status: "planned", recognitionStatus: "needs_review" },
            { itemId: "I-2", courseId: "SYN-COURSE-02", term: "2027-1", kind: "course", status: "planned", recognitionStatus: "needs_review" },
          ],
        },
      ]),
    "GET /documents": () => json(200, docs[box.current.studentId].map(summary)),
    "POST /documents": ({ body }) => {
      const form = body as FormData;
      const file = form.get("file") as File;
      const courseId = String(form.get("courseId"));
      if (file.name === "fake.pdf") return apiError(415, "NOT_PDF", "파일 내용이 PDF가 아닙니다.");
      if (file.name === "server-big.pdf") {
        return json(413, { code: "FILE_TOO_LARGE", message: "파일이 허용 크기를 넘습니다.", requestId: "req-413", details: { maxFileBytes: 5 * 1024 * 1024 } });
      }
      return startJob(addDoc(box.current, { courseId, filename: file.name, byteSize: file.size }), plans.shift() ?? { outcome: "ready" });
    },
    ...overrides,
  });
  return { ...server, box, docs, plans, held, failures, addDoc };
}

type Server = ReturnType<typeof documentsServer>;

function renderDocuments(server: Server, path = "/documents") {
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

const pdf = (name: string, size?: number) => {
  const file = new File(["%PDF-1.4 합성 자료"], name, { type: "application/pdf" });
  if (size !== undefined) Object.defineProperty(file, "size", { value: size });
  return file;
};

const uploadForm = () => screen.getByRole("form", { name: "PDF 올리기" });
const uploadButton = () => within(uploadForm()).getByRole("button", { name: /올리기|올리는 중/ });

async function choose(courseId: string, file: File) {
  const form = await screen.findByRole("form", { name: "PDF 올리기" });
  fireEvent.change(within(form).getByRole("combobox", { name: "과목" }), { target: { value: courseId } });
  fireEvent.change(within(form).getByLabelText("PDF 파일"), { target: { files: [file] } });
}

async function upload(courseId: string, file: File) {
  await choose(courseId, file);
  fireEvent.click(uploadButton());
}

const row = (filename: string) => screen.getByText(filename, { selector: "td" }).closest("tr") as HTMLTableRowElement;
const findRow = async (filename: string) => (await screen.findByText(filename, { selector: "td" })).closest("tr") as HTMLTableRowElement;
const statusOf = (filename: string) => row(filename).dataset.status;
const uploads = (server: Server) => server.calls.filter((c) => c.method === "POST" && c.path === "/documents");
const sleep = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe("학습 자료 업로드·작업 상태 (W1-FIX-GH-03)", () => {
  it("서로 다른 PDF 2개를 2과목에 올리면 각각의 작업을 추적해 결과를 따로 보여 준다", async () => {
    const server = documentsServer();
    server.plans.push(
      { steps: ["queued", "queued", "running", "running", "running"], outcome: "ready" },
      { steps: ["running"], outcome: { failureCode: "OCR_REQUIRED", canRetry: false } },
    );
    renderDocuments(server);
    await screen.findByTestId("no-documents");

    await upload("SYN-COURSE-02", pdf("testing.pdf"));
    await waitFor(() => expect(uploads(server)).toHaveLength(1));
    const first = uploads(server)[0].body as FormData;
    expect(first.get("courseId")).toBe("SYN-COURSE-02");
    expect((first.get("file") as File).name).toBe("testing.pdf");

    // 처리 중: 다음 파일·문항 생성·삭제를 막는다.
    const pending = await findRow("testing.pdf");
    expect(["uploaded", "extracting"]).toContain(pending.dataset.status);
    expect(within(pending).queryByRole("button", { name: /문항 만들기/ })).toBeNull();
    expect(within(pending).queryByRole("button", { name: /삭제/ })).toBeNull();
    expect((uploadButton() as HTMLButtonElement).disabled).toBe(true);

    await waitFor(() => expect(statusOf("testing.pdf")).toBe("ready"));
    expect(within(row("testing.pdf")).getByText("소프트웨어 검증 실습 (SYN-COURSE-02)")).toBeTruthy();

    await waitFor(() => expect((uploadButton() as HTMLButtonElement).disabled).toBe(false));
    await upload("SYN-COURSE-01", pdf("structures-scan.pdf"));
    await waitFor(() => expect(statusOf("structures-scan.pdf")).toBe("failed"));
    const failed = row("structures-scan.pdf");
    expect(within(failed).getByText("자료구조 학습 실습 (SYN-COURSE-01)")).toBeTruthy();
    expect(failed.textContent).toContain("이미지(스캔)로 된 PDF");
    expect(within(failed).getByText("OCR_REQUIRED")).toBeTruthy();
    expect(within(failed).queryByRole("button", { name: /다시 시도/ })).toBeNull();
    expect(failed.textContent).toContain("같은 파일로는 다시 시도할 수 없습니다");
    expect(statusOf("testing.pdf")).toBe("ready"); // 다른 자료의 결과가 섞이지 않는다

    // 끝난 작업은 더 조회하지 않는다.
    const polls = server.calls.filter((c) => c.path.startsWith("/jobs/")).length;
    await sleep(80);
    expect(server.calls.filter((c) => c.path.startsWith("/jobs/")).length).toBe(polls);
  });

  it("잘못된 파일·10MiB 초과·서버 거부를 구분해 알리고, 실패 뒤 정상 파일을 다시 올릴 수 있다", async () => {
    const server = documentsServer();
    renderDocuments(server);
    await screen.findByTestId("no-documents");

    await upload("SYN-COURSE-02", new File(["메모"], "notes.txt", { type: "text/plain" }));
    expect(screen.getByRole("alert").textContent).toBe("PDF 파일(.pdf)만 올릴 수 있습니다.");
    await upload("SYN-COURSE-02", pdf("big.pdf", 10 * 1024 * 1024 + 1));
    expect(screen.getByRole("alert").textContent).toContain("최대 10.0MB(10,485,760바이트)를 넘습니다");
    await upload("SYN-COURSE-02", pdf("empty.pdf", 0));
    expect(screen.getByRole("alert").textContent).toContain("빈 파일입니다");
    expect(uploads(server)).toHaveLength(0); // 사전 확인에 걸린 파일은 보내지 않는다

    await upload("SYN-COURSE-02", pdf("fake.pdf"));
    await screen.findByText("파일 내용이 PDF가 아닙니다.");
    expect(screen.getByText("NOT_PDF")).toBeTruthy();
    expect(screen.getByText("PDF 파일인지 확인하고 다른 파일을 고르세요.")).toBeTruthy();

    // 서버 정책이 더 작으면 서버 오류가 최종 판정이다.
    await upload("SYN-COURSE-02", pdf("server-big.pdf", 6 * 1024 * 1024));
    await screen.findByText("서버 허용 크기는 5.0MB입니다. 더 작은 파일로 나눠 올리세요.");
    expect(screen.getByText("FILE_TOO_LARGE")).toBeTruthy();

    await upload("SYN-COURSE-02", pdf("testing.pdf"));
    await waitFor(() => expect(statusOf("testing.pdf")).toBe("ready"));
    expect(screen.queryByText("파일을 올리지 못했습니다.")).toBeNull();
    expect(uploads(server)).toHaveLength(3);
  });

  it("과목을 고르지 않으면 보내지 않는다", async () => {
    const server = documentsServer();
    renderDocuments(server);
    const form = await screen.findByRole("form", { name: "PDF 올리기" });
    fireEvent.change(within(form).getByLabelText("PDF 파일"), { target: { files: [pdf("testing.pdf")] } });
    fireEvent.click(uploadButton());
    expect(screen.getByRole("alert").textContent).toBe("자료를 붙일 과목을 고르세요.");
    expect(uploads(server)).toHaveLength(0);
  });

  it("TIMEOUT처럼 다시 시도할 수 있는 실패만 다시 시도하고, 두 번 눌러도 한 번만 요청한다", async () => {
    const server = documentsServer();
    server.plans.push({ outcome: { failureCode: "TIMEOUT", canRetry: true } }, { steps: ["running", "running"], outcome: "ready" });
    renderDocuments(server);
    await upload("SYN-COURSE-03", pdf("slow.pdf"));
    await waitFor(() => expect(statusOf("slow.pdf")).toBe("failed"));
    expect(row("slow.pdf").textContent).toContain("본문 추출이 제한 시간 안에 끝나지 않았습니다.");
    expect(within(row("slow.pdf")).getByText("TIMEOUT")).toBeTruthy();

    const retry = within(row("slow.pdf")).getByRole("button", { name: "slow.pdf 다시 시도" });
    fireEvent.click(retry);
    fireEvent.click(retry);
    await waitFor(() => expect(statusOf("slow.pdf")).toBe("ready"));
    const documentId = row("slow.pdf").dataset.documentId;
    expect(server.count("POST", `/documents/${documentId}/retry`)).toBe(1);
  });

  it("올리는 중 두 번 눌러도 한 번만 보내고, 응답을 못 받으면 목록을 다시 불러와 확인하게 한다", async () => {
    const lost = deferred<Response>();
    const server = documentsServer(A, { "POST /documents": () => lost.promise });
    renderDocuments(server);
    await screen.findByTestId("no-documents");
    await choose("SYN-COURSE-02", pdf("testing.pdf"));
    fireEvent.click(uploadButton());
    fireEvent.click(uploadButton());
    await waitFor(() => expect(uploads(server)).toHaveLength(1));
    expect(uploadButton().textContent).toBe("올리는 중…");
    expect((uploadButton() as HTMLButtonElement).disabled).toBe(true);

    // 서버는 저장했지만 응답이 끊긴 경우.
    server.addDoc(A, { courseId: "SYN-COURSE-02", filename: "testing.pdf", status: "ready", pages: textPages(3) });
    const listCalls = server.count("GET", "/documents");
    await act(async () => lost.reject(new TypeError("Failed to fetch")));
    await screen.findByText("서버에 연결하지 못했습니다. 네트워크와 서버 실행 상태를 확인하세요.");
    expect(screen.getByText(/서버에 저장됐는지 확인하지 못했습니다/)).toBeTruthy();
    await waitFor(() => expect(server.count("GET", "/documents")).toBe(listCalls + 1));
    expect((await findRow("testing.pdf")).dataset.status).toBe("ready");
    expect((uploadButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("다른 탭에서 학생이 바뀐 것을 화면이 아직 몰라도, 새 학생의 자료로 올리지 않는다", async () => {
    const server = documentsServer();
    renderDocuments(server);
    await screen.findByTestId("no-documents");
    await choose("SYN-COURSE-02", pdf("testing.pdf"));
    server.box.current = B; // 신호 없이 서버 학생만 바뀐 상태
    fireEvent.click(uploadButton());
    await screen.findByText(/서버의 세션으로 다시 맞췄습니다/);
    await screen.findByTestId("no-documents");
    expect(uploads(server)).toHaveLength(0);
    expect(uploadButton().textContent).toBe("올리기");
  });

  it("작업 상태 조회가 실패해도 자료를 실패로 표시하지 않고, 다시 확인하면 이어서 추적한다", async () => {
    const server = documentsServer();
    server.plans.push({ steps: ["running", "running"], outcome: "ready" });
    server.failures.jobPolls = 1;
    renderDocuments(server);
    await upload("SYN-COURSE-02", pdf("testing.pdf"));
    await screen.findByText(/처리 상태를 확인하지 못했습니다\(NETWORK_ERROR\)/);
    expect(statusOf("testing.pdf")).not.toBe("failed");
    expect(row("testing.pdf").textContent).toContain("실패로 처리하지 않았습니다");
    fireEvent.click(within(row("testing.pdf")).getByRole("button", { name: "상태 다시 확인" }));
    await waitFor(() => expect(statusOf("testing.pdf")).toBe("ready"));
  });

  it("자동 확인 상한이 지나면 조회를 멈추고 학생이 다시 확인하게 한다", async () => {
    pollTiming.limitMs = 60;
    const server = documentsServer();
    server.plans.push({ steps: Array<JobStatus>(500).fill("running"), outcome: "ready" });
    renderDocuments(server);
    await upload("SYN-COURSE-02", pdf("long.pdf"));
    await screen.findByText(/자동 확인을 멈췄습니다/);
    const polls = server.calls.filter((c) => c.path.startsWith("/jobs/")).length;
    await sleep(80);
    expect(server.calls.filter((c) => c.path.startsWith("/jobs/")).length).toBe(polls);
    expect(["uploaded", "extracting"]).toContain(statusOf("long.pdf")); // 실패로 바꾸지 않는다
    expect(within(row("long.pdf")).getByRole("button", { name: "상태 다시 확인" })).toBeTruthy();
  });

  it("작업 ID를 모르면(새로고침 뒤) 자료 상태를 직접 조회해 끝날 때까지 추적한다", async () => {
    const server = documentsServer();
    const doc = server.addDoc(A, { courseId: "SYN-COURSE-01", filename: "before-reload.pdf", status: "extracting" });
    let checks = 0;
    server.routes[`GET /documents/${doc.documentId}`] = () => {
      checks += 1;
      if (checks >= 3) Object.assign(doc, { status: "ready", pages: textPages(2) });
      return json(200, doc);
    };
    renderDocuments(server);
    await findRow("before-reload.pdf");
    await waitFor(() => expect(statusOf("before-reload.pdf")).toBe("ready"));
    expect(checks).toBeGreaterThanOrEqual(3);
    expect(server.calls.some((c) => c.path.startsWith("/jobs/"))).toBe(false);
  });

  it("학생이 바뀌면 이전 학생의 늦은 작업 응답이 새 학생 화면을 덮어쓰지 않는다", async () => {
    const server = documentsServer();
    server.plans.push({ hold: true, outcome: "ready" });
    server.addDoc(B, { courseId: "SYN-COURSE-03", filename: "b-notes.pdf", status: "ready", pages: textPages(2) });
    renderDocuments(server);
    await upload("SYN-COURSE-02", pdf("a-material.pdf"));
    await findRow("a-material.pdf");
    await waitFor(() => expect(server.calls.filter((c) => c.path.startsWith("/jobs/")).length).toBe(1));

    server.box.current = B; // 다른 탭에서 B로 전환
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await findRow("b-notes.pdf");
    const listCalls = server.count("GET", "/documents");
    const jobId = server.calls.find((c) => c.path.startsWith("/jobs/"))!.path.slice("/jobs/".length);
    const documentId = server.docs[A.studentId][0].documentId;
    const late = { jobId, documentId, stage: "extract", status: "succeeded", errorCode: null, questIds: [], createdAt: "2026-12-16T03:00:00+00:00", finishedAt: "2026-12-16T03:00:01+00:00" };
    await act(async () => server.held.resolve(json(200, late))); // A 자료의 진짜 완료 응답이 늦게 도착
    await sleep(50);
    expect(screen.queryByText("a-material.pdf", { selector: "td" })).toBeNull();
    expect(statusOf("b-notes.pdf")).toBe("ready");
    expect(server.count("GET", "/documents")).toBe(listCalls); // 늦은 응답이 B의 목록을 다시 불러오게 하지도 않는다
    expect(server.calls.filter((c) => c.path.startsWith("/jobs/")).length).toBe(1);
  });

  it("다른 탭에서 학생이 바뀌어 작업 조회가 404가 되면, 서버의 현재 학생으로 다시 맞추고 그 학생의 자료를 보여 준다", async () => {
    const server = documentsServer();
    server.plans.push({ steps: Array<JobStatus>(500).fill("running"), outcome: "ready" });
    server.addDoc(B, { courseId: "SYN-COURSE-03", filename: "b-notes.pdf", status: "ready", pages: textPages(2) });
    renderDocuments(server);
    await upload("SYN-COURSE-02", pdf("a-material.pdf"));
    await findRow("a-material.pdf");
    server.box.current = B; // 다른 탭에서 B로 전환. 이 탭에는 visibilitychange가 오지 않은 경우
    await findRow("b-notes.pdf");
    expect(screen.queryByText("a-material.pdf", { selector: "td" })).toBeNull();
    expect(screen.getByText("화면의 학생과 서버의 현재 학생이 달라, 서버의 현재 학생으로 다시 맞췄습니다.")).toBeTruthy();
    const polls = server.calls.filter((c) => c.path.startsWith("/jobs/")).length;
    await sleep(60);
    expect(server.calls.filter((c) => c.path.startsWith("/jobs/")).length).toBe(polls); // A의 작업 조회는 멈춘다
  });

  it("추출이 끝나기 전에는 문항 생성을 요청할 수 없고, 끝난 자료에서 고른 쪽으로만 요청한다", async () => {
    const server = documentsServer();
    const pages = textPages(7).map((p) => (p.pageNumber === 4 ? { ...p, text: "" } : p));
    const ready = server.addDoc(A, { courseId: "SYN-COURSE-02", filename: "ready.pdf", status: "ready", pages });
    server.addDoc(A, { courseId: "SYN-COURSE-01", filename: "bad.pdf", status: "failed", failureCode: "DAMAGED_PDF" });
    const waiting = server.addDoc(A, { courseId: "SYN-COURSE-01", filename: "wait.pdf", status: "extracting" });
    server.routes[`GET /documents/${waiting.documentId}`] = () => json(200, waiting); // 계속 처리 중
    renderDocuments(server);

    await findRow("ready.pdf");
    expect(within(row("wait.pdf")).queryByRole("button", { name: /문항 만들기/ })).toBeNull();
    expect(within(row("bad.pdf")).queryByRole("button", { name: /문항 만들기/ })).toBeNull();
    expect(row("bad.pdf").textContent).toContain("파일이 손상되어 열 수 없습니다.");

    fireEvent.click(within(row("ready.pdf")).getByRole("button", { name: "ready.pdf 본문 보기·문항 만들기" }));
    const panel = await screen.findByTestId("document-panel");
    expect(document.activeElement).toBe(panel);
    expect(within(panel).getByTestId("blank-pages").textContent).toContain("4쪽");
    const box = (n: number) => within(panel).getByRole("checkbox", { name: new RegExp(`^${n}쪽`) }) as HTMLInputElement;
    expect(box(4).disabled).toBe(true);
    const request = () => within(panel).getByRole("button", { name: /문항 만들기 요청|요청하는 중/ }) as HTMLButtonElement;
    expect(request().disabled).toBe(true);

    for (const n of [3, 1, 2, 5, 6]) fireEvent.click(box(n));
    expect(box(7).disabled).toBe(true); // 최대 5쪽
    expect(request().textContent).toBe("고른 5쪽으로 문항 만들기 요청");

    // AI 연결이 준비되지 않은 서버: 실패를 성공처럼 보이지 않는다.
    const generatePath = `/documents/${ready.documentId}/quests`;
    const original = server.routes[`POST ${generatePath}`];
    server.routes[`POST ${generatePath}`] = () => apiError(503, "AI_NOT_CONFIGURED", "서버의 문항 생성 연결이 아직 준비되지 않았습니다.");
    fireEvent.click(request());
    await within(panel).findByText("AI_NOT_CONFIGURED");
    expect(within(panel).queryByTestId("generation-requested")).toBeNull();

    server.routes[`POST ${generatePath}`] = original;
    fireEvent.click(request());
    fireEvent.click(request());
    const done = await within(panel).findByTestId("generation-requested");
    const posts = server.calls.filter((c) => c.method === "POST" && c.path.endsWith("/quests"));
    expect(posts.map((c) => c.path)).toEqual([generatePath, generatePath]); // 실패 1번 + 성공 1번(두 번 눌러도 한 번)
    expect(posts[1].body).toEqual({ pageNumbers: [1, 2, 3, 5, 6] });
    expect(done.textContent).toContain("아직 문항이 만들어진 것은 아니며");
    const link = within(done).getByRole("link", { name: "문항 검수 화면" }) as HTMLAnchorElement;
    const params = new URL(link.href).searchParams;
    expect(new URL(link.href).pathname).toBe("/quests");
    expect(params.get("courseId")).toBe("SYN-COURSE-02");
    expect(params.get("documentId")).toBe(ready.documentId);
    expect(params.get("jobId")).toMatch(/^G-/);
  });

  it("자료 삭제는 문항·풀이 기록까지 지워짐을 알리고, 확인해야만 지운다", async () => {
    const server = documentsServer();
    const doc = server.addDoc(A, { courseId: "SYN-COURSE-02", filename: "old.pdf", status: "ready", pages: textPages(1) });
    renderDocuments(server);
    fireEvent.click(within(await findRow("old.pdf")).getByRole("button", { name: "old.pdf 삭제" }));
    const confirm = screen.getByTestId("delete-confirm");
    expect(document.activeElement).toBe(confirm); // 표 아래에 열려도 초점이 옮겨 와 바로 보인다
    expect(confirm.textContent).toContain("이 자료로 만든 문항과 풀이 기록까지");
    expect(confirm.textContent).toContain("되돌릴 수 없습니다");
    fireEvent.click(within(confirm).getByRole("button", { name: "취소" }));
    expect(server.count("DELETE", `/documents/${doc.documentId}`)).toBe(0);

    fireEvent.click(within(row("old.pdf")).getByRole("button", { name: "old.pdf 삭제" }));
    const again = screen.getByTestId("delete-confirm");
    fireEvent.click(within(again).getByRole("button", { name: "영구 삭제" }));
    fireEvent.click(within(again).getByRole("button", { name: /영구 삭제|지우는 중/ }));
    await screen.findByTestId("no-documents");
    expect(server.count("DELETE", `/documents/${doc.documentId}`)).toBe(1);
    expect(screen.getByText(/old.pdf과\(와\) 이 자료로 만든 문항·풀이 기록을 지웠습니다/)).toBeTruthy();
  });

  it("주소의 documentId로 자료 패널을 바로 열고, 패널에서 그 자료의 문항 검수 화면으로 갈 수 있다 (W1-FIX-GH-04)", async () => {
    const server = documentsServer();
    const doc = server.addDoc(A, { courseId: "SYN-COURSE-02", filename: "linked.pdf", status: "ready", pages: textPages(2) });
    const router = renderDocuments(server, `/documents?documentId=${doc.documentId}`);
    const panel = await screen.findByTestId("document-panel");
    expect(within(panel).getByRole("heading", { name: "linked.pdf" })).toBeTruthy();
    const review = await within(panel).findByRole("link", { name: "이 자료로 만든 문항 검수하기" });
    expect(review.getAttribute("href")).toBe(`/quests?courseId=SYN-COURSE-02&documentId=${doc.documentId}`);
    fireEvent.click(within(panel).getByRole("button", { name: "닫기" }));
    expect(screen.queryByTestId("document-panel")).toBeNull();
    expect(router.state.location.search).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "linked.pdf 본문 보기·문항 만들기" }));
    await screen.findByTestId("document-panel");
    expect(router.state.location.search).toBe(`?documentId=${doc.documentId}`); // 새로고침해도 다시 열린다
  });

  it("주소의 자료가 현재 학생의 것이 아니면 열지 않고 알린다 (W1-FIX-GH-04)", async () => {
    const server = documentsServer();
    server.addDoc(A, { courseId: "SYN-COURSE-01", filename: "mine.pdf", status: "ready", pages: textPages(1) });
    const other = server.addDoc(B, { courseId: "SYN-COURSE-03", filename: "other.pdf", status: "ready", pages: textPages(1) });
    renderDocuments(server, `/documents?documentId=${other.documentId}`);
    expect(await screen.findByTestId("linked-missing")).toBeTruthy();
    expect(screen.queryByTestId("document-panel")).toBeNull();
    expect(screen.queryByText("other.pdf", { selector: "td" })).toBeNull();
  });
});
