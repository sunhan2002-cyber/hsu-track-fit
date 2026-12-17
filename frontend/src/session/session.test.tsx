import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, json, sessionRequired, students, type Handler } from "../test/fakeServer";
import type { Student } from "./sessionApi";

afterEach(cleanup);

const A = students.noGoal; // SYN-STU-01, 목표 미정
const B = students.withGoal; // SYN-STU-02

/** 가짜 서버: 쿠키 세션의 현재 학생을 `current`로 흉내 낸다(null이면 세션 없음). */
function sessionServer(initial: Student | null, overrides: Record<string, Handler> = {}) {
  const box = { current: initial };
  const byId = (id: unknown) => [A, B].find((s) => s.studentId === id);
  const server = createFakeServer({
    "GET /demo/students": () => json(200, [A, B]),
    "GET /demo/sessions/current": () => (box.current ? json(200, { student: box.current }) : sessionRequired()),
    "POST /demo/sessions": ({ body }) => {
      const student = byId((body as { studentId: string }).studentId);
      if (!student) return apiError(400, "UNKNOWN_STUDENT", "선택할 수 없는 가상 학생입니다.");
      box.current = student;
      return json(201, { student });
    },
    "PUT /demo/sessions/current": ({ body }) => {
      if (!box.current) return sessionRequired();
      const student = byId((body as { studentId: string }).studentId);
      if (!student) return apiError(400, "UNKNOWN_STUDENT", "선택할 수 없는 가상 학생입니다.");
      box.current = student;
      return json(200, { student });
    },
    "GET /students/me": () => (box.current ? json(200, box.current) : sessionRequired()),
    ...overrides,
  });
  return { ...server, box };
}

function renderHome(server: ReturnType<typeof createFakeServer>) {
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/"] });
  render(<RouterProvider router={router} />);
}

async function chooseAndSubmit(studentId: string, buttonName: string) {
  fireEvent.click(await screen.findByRole("radio", { name: new RegExp(studentId) }));
  fireEvent.click(screen.getByRole("button", { name: buttonName }));
}

/** 학적 카드가 해당 학생으로 표시될 때까지 기다린다. */
async function profileOf(studentId: string) {
  await screen.findByText(studentId, { selector: "dd" });
  return screen.getByTestId("student-profile");
}

const badge = () => screen.getByRole("link", { name: /학생 |세션 / });

/** 다른 탭이 보낸 세션 변경 신호(scopeEvents와 같은 채널, 다른 탭 표시). */
function signalFromOtherTab() {
  const channel = new BroadcastChannel("trackfit:session-changed");
  channel.postMessage({ type: "changed", from: "other-tab" });
  channel.close();
}

describe("가상 학생 세션 (W1R2-GH-02)", () => {
  it("쿠키 세션이 있으면 새로 만들지 않고 같은 학생으로 복원한다(새로고침 복원)", async () => {
    const server = sessionServer(B);
    renderHome(server);
    const card = await profileOf("SYN-STU-02");
    expect(within(card).getByText("웹 서비스 개발 탐색")).toBeTruthy();
    expect(badge().textContent).toBe("학생 SYN-STU-02 (가상)");
    expect(server.count("POST", "/demo/sessions")).toBe(0);
  });

  it("세션이 없으면(401) 목표 직무 없는 학생을 골라 시작할 수 있다(goal=null)", async () => {
    const server = sessionServer(null);
    renderHome(server);
    await chooseAndSubmit("SYN-STU-01", "이 학생으로 시작");
    const card = await profileOf("SYN-STU-01");
    expect(within(card).getByText("미정 (목표 직무 없이 시작)")).toBeTruthy();
    expect(within(card).getByText("아직 선택하지 않음")).toBeTruthy();
    expect(server.calls.find((c) => c.method === "POST")?.body).toEqual({ studentId: "SYN-STU-01" });
    expect(badge().textContent).toBe("학생 SYN-STU-01 (가상)");
  });

  it("시작 버튼을 여러 번 눌러도 세션 생성 요청은 1번이다", async () => {
    const slow = deferred<Response>();
    const server = sessionServer(null);
    server.routes["POST /demo/sessions"] = () => {
      server.box.current = A;
      return slow.promise;
    };
    renderHome(server);
    await chooseAndSubmit("SYN-STU-01", "이 학생으로 시작");
    const form = screen.getByRole("button", { name: "시작하는 중…" }).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await act(async () => slow.resolve(json(201, { student: A })));
    await profileOf("SYN-STU-01");
    expect(server.count("POST", "/demo/sessions")).toBe(1);
  });

  it.each([
    ["네트워크 실패", () => Promise.reject(new TypeError("Failed to fetch")), "NETWORK_ERROR"],
    ["서버 500", () => apiError(500, "INTERNAL_ERROR", "서버 오류가 발생했습니다.", "req-500"), "INTERNAL_ERROR"],
  ] as const)("세션 확인이 %s이면 실패로 표시하고 새 세션을 만들지 않으며, 다시 시도로 복원한다", async (_name, failure, code) => {
    let fail = true;
    const server = sessionServer(B, {
      "GET /demo/sessions/current": () => (fail ? failure() : json(200, { student: B })),
    });
    renderHome(server);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("세션 상태를 확인하지 못했습니다");
    expect(alert.textContent).toContain(code);
    expect(screen.queryByTestId("student-profile")).toBeNull();
    expect(server.count("POST", "/demo/sessions")).toBe(0);
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    await profileOf("SYN-STU-02");
    expect(server.count("POST", "/demo/sessions")).toBe(0);
  });

  it("없는 학생으로 시작하면(400) 오류 코드·요청 ID를 보여 주고 선택 화면에 남는다", async () => {
    const server = sessionServer(null, {
      "POST /demo/sessions": () => apiError(400, "UNKNOWN_STUDENT", "선택할 수 없는 가상 학생입니다.", "req-xyz"),
    });
    renderHome(server);
    await chooseAndSubmit("SYN-STU-01", "이 학생으로 시작");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("세션을 시작하지 못했습니다");
    expect(alert.textContent).toContain("UNKNOWN_STUDENT");
    expect(alert.textContent).toContain("req-xyz");
    expect(screen.queryByTestId("student-profile")).toBeNull();
    expect(screen.getByRole("button", { name: "이 학생으로 시작" })).toBeTruthy();
  });

  it("학적 조회가 404면 실패로 표시한다(성공 화면 아님)", async () => {
    const server = sessionServer(A, { "GET /students/me": () => apiError(404, "STUDENT_NOT_FOUND", "요청한 자료를 찾을 수 없습니다.") });
    renderHome(server);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("학적 정보를 불러오지 못했습니다");
    expect(alert.textContent).toContain("STUDENT_NOT_FOUND");
    expect(screen.queryByTestId("student-profile")).toBeNull();
  });

  it("A 학생 응답을 지연시킨 뒤 B로 전환하면, 늦게 온 A 응답이 B를 덮어쓰지 않는다", async () => {
    const lateA = deferred<Response>();
    let meCalls = 0;
    const server = sessionServer(A);
    server.routes["GET /students/me"] = () => {
      meCalls += 1;
      return meCalls === 1 ? lateA.promise : json(200, server.box.current);
    };
    renderHome(server);
    await screen.findByText("학적 정보를 불러오는 중…");
    await chooseAndSubmit("SYN-STU-02", "이 학생으로 전환");
    const card = await profileOf("SYN-STU-02");

    // 가짜 fetch는 취소를 무시하므로 A 응답이 실제로 도착한다.
    await act(async () => {
      lateA.resolve(json(200, A));
      await lateA.promise;
    });
    expect(screen.getByTestId("student-profile").dataset.studentId).toBe("SYN-STU-02");
    expect(within(card).getByText("웹 서비스 개발 탐색")).toBeTruthy();
    expect(within(card).queryByText("SYN-STU-01")).toBeNull();
    expect(badge().textContent).toBe("학생 SYN-STU-02 (가상)");
    expect(server.count("PUT", "/demo/sessions/current")).toBe(1);
  });

  it("전환 중에는 다른 전환을 받지 않는다(동시 전환 1번만 전송)", async () => {
    const slow = deferred<Response>();
    const server = sessionServer(A);
    server.routes["PUT /demo/sessions/current"] = () => {
      server.box.current = B;
      return slow.promise;
    };
    renderHome(server);
    await profileOf("SYN-STU-01");
    await chooseAndSubmit("SYN-STU-02", "이 학생으로 전환");
    const form = screen.getByRole("button", { name: "전환하는 중…" }).closest("form")!;
    fireEvent.submit(form);
    expect(badge().textContent).toBe("학생 전환 중…");
    await act(async () => slow.resolve(json(200, { student: B })));
    await profileOf("SYN-STU-02");
    expect(server.count("PUT", "/demo/sessions/current")).toBe(1);
  });

  it("전환 응답을 받지 못하면 실패를 알리고, 서버의 실제 현재 학생으로 다시 맞춘다", async () => {
    const server = sessionServer(A);
    server.routes["PUT /demo/sessions/current"] = () => {
      server.box.current = B; // 서버는 처리했지만 응답이 끊긴 경우
      return Promise.reject(new TypeError("Failed to fetch"));
    };
    renderHome(server);
    await profileOf("SYN-STU-01");
    await chooseAndSubmit("SYN-STU-02", "이 학생으로 전환");
    await profileOf("SYN-STU-02");
    expect(screen.getByText("전환 결과를 확인하지 못해, 서버의 현재 학생으로 다시 맞췄습니다.")).toBeTruthy();
    expect(badge().textContent).toBe("학생 SYN-STU-02 (가상)");
  });

  it("전환 직후 다른 탭이 학생을 되돌려 응답 학생이 다르면, 그 자료를 보이지 않고 서버 학생으로 맞춘다", async () => {
    const server = sessionServer(A);
    server.routes["PUT /demo/sessions/current"] = () => json(200, { student: B }); // 응답은 B, 서버는 그사이 A로 되돌아감
    renderHome(server);
    await profileOf("SYN-STU-01");
    await chooseAndSubmit("SYN-STU-02", "이 학생으로 전환");
    expect(await screen.findByText("화면의 학생과 서버의 현재 학생이 달라, 서버의 현재 학생으로 다시 맞췄습니다.")).toBeTruthy();
    const card = await profileOf("SYN-STU-01");
    expect(card.dataset.studentId).toBe("SYN-STU-01");
    expect(badge().textContent).toBe("학생 SYN-STU-01 (가상)");
  });

  it("사용 중 401을 받으면 세션 만료를 알리고 학생 선택으로 돌아간다", async () => {
    const server = sessionServer(A);
    renderHome(server);
    await profileOf("SYN-STU-01");
    server.box.current = null; // 서버에서 세션 만료
    server.routes["GET /students/me"] = () => sessionRequired();
    fireEvent.click(screen.getByRole("radio", { name: /SYN-STU-02/ }));
    fireEvent.click(screen.getByRole("button", { name: "이 학생으로 전환" }));
    expect((await screen.findByRole("alert")).textContent).toContain("세션이 만료되었거나 끝났습니다");
    // 시작용 선택 화면은 학생 목록을 새로 불러온 뒤 나타난다.
    expect(await screen.findByRole("button", { name: "이 학생으로 시작" })).toBeTruthy();
    expect(badge().textContent).toBe("세션 만료 — 다시 시작");
    expect(screen.queryByTestId("student-profile")).toBeNull();
  });

  it("다른 탭에서 학생이 바뀌면 화면으로 돌아올 때 서버 학생으로 맞춘다", async () => {
    const server = sessionServer(A);
    renderHome(server);
    await profileOf("SYN-STU-01");
    server.box.current = B; // 다른 탭에서 전환
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await profileOf("SYN-STU-02");
    expect(screen.getByText("다른 탭이나 창에서 학생이 바뀌어, 서버의 현재 학생으로 다시 맞췄습니다.")).toBeTruthy();
  });

  it("다른 탭이 학생을 바꿨다는 신호를 받으면, 이 탭이 계속 보이는 상태여도 서버 학생으로 맞춘다 (W1-FIX-GH-04)", async () => {
    const server = sessionServer(A);
    renderHome(server);
    await profileOf("SYN-STU-01");
    server.box.current = B; // 다른 탭에서 전환. 이 탭에는 visibilitychange가 오지 않는다(창을 나란히 띄운 경우)
    await act(async () => signalFromOtherTab());
    await profileOf("SYN-STU-02");
    expect(screen.getByText("다른 탭이나 창에서 학생이 바뀌어, 서버의 현재 학생으로 다시 맞췄습니다.")).toBeTruthy();
    expect(server.count("PUT", "/demo/sessions/current")).toBe(0); // 이 탭은 아무것도 바꾸지 않는다
  });

  it("이 탭이 보낸 전환 신호로는 서버를 다시 확인하지 않는다 (W1-FIX-GH-04)", async () => {
    const server = sessionServer(A);
    renderHome(server);
    await profileOf("SYN-STU-01");
    const checks = server.count("GET", "/demo/sessions/current");
    await chooseAndSubmit("SYN-STU-02", "이 학생으로 전환");
    await profileOf("SYN-STU-02");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(server.count("GET", "/demo/sessions/current")).toBe(checks);
  });

  it("세션이 없던 탭은 다른 탭이 시작한 세션을 신호로 복원하고, 새 세션을 만들지 않는다 (W1-FIX-GH-04)", async () => {
    const server = sessionServer(null);
    renderHome(server);
    await screen.findByRole("radio", { name: /SYN-STU-01/ });
    server.box.current = A; // 다른 탭에서 시작
    await act(async () => signalFromOtherTab());
    await profileOf("SYN-STU-01");
    expect(server.count("POST", "/demo/sessions")).toBe(0);
  });
});
