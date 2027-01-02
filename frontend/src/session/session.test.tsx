import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { buildRoutes } from "../app/router";
import { apiError, createFakeServer, deferred, doubleClick, json, sessionRequired, students, type Handler } from "../test/fakeServer";
import type { Student } from "./sessionApi";
import { SessionProvider, useSession, type ScopeCheck, type SessionContextValue } from "./SessionProvider";

afterEach(cleanup);

const A = students.noGoal; // SYN-STU-01, 목표 미정
const B = students.withGoal; // SYN-STU-02

/** 기록까지 들어 있는 시연용 학생. 고르면 서버가 그 시연만의 번호를 붙여 준다. */
const ready = ["SYN-HSU-T1", "SYN-HSU-T2"].map((studentId, index): Student => ({
  ...A, studentId, year: index + 1, demo: { title: `${index + 1}학년, 합성 학생`, story: `합성 이야기 ${index + 1}` },
}));
const opened = (student: Student): Student => (student.demo ? { ...student, studentId: `${student.studentId}-1a2b`, demo: { ...student.demo, id: student.studentId } } : student);

/** 가짜 서버: 쿠키 세션의 현재 학생을 `current`로 흉내 낸다(null이면 세션 없음). */
function sessionServer(initial: Student | null, overrides: Record<string, Handler> = {}, list = [A, B]) {
  // scopeId: 서버의 세션 범위 표식(GH-R3-01 제안). null이면 지금 서버처럼 보내지 않는다.
  const box = { current: initial, scopeId: null as string | null };
  const payload = (student: Student) => (box.scopeId === null ? { student } : { student, scopeId: box.scopeId });
  const byId = (id: unknown) => list.filter((s) => s.studentId === id).map(opened)[0];
  const server = createFakeServer({
    "GET /demo/students": () => json(200, list),
    "GET /demo/sessions/current": () => (box.current ? json(200, payload(box.current)) : sessionRequired()),
    "POST /demo/sessions": ({ body }) => {
      const student = byId((body as { studentId: string }).studentId);
      if (!student) return apiError(400, "UNKNOWN_STUDENT", "선택할 수 없는 가상 학생입니다.");
      box.current = student;
      return json(201, payload(student));
    },
    "PUT /demo/sessions/current": ({ body }) => {
      if (!box.current) return sessionRequired();
      const student = byId((body as { studentId: string }).studentId);
      if (!student) return apiError(400, "UNKNOWN_STUDENT", "선택할 수 없는 가상 학생입니다.");
      box.current = student;
      return json(200, payload(student));
    },
    "GET /students/me": () => (box.current ? json(200, box.current) : sessionRequired()),
    ...overrides,
  });
  return { ...server, box };
}

function renderHome(server: ReturnType<typeof createFakeServer>, at = "/") {
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: [at] });
  render(<RouterProvider router={router} />);
  return router;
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
function signalFromOtherTab(kind?: "start" | "switch") {
  const channel = new BroadcastChannel("trackfit:session-changed");
  channel.postMessage(kind ? { type: "changed", from: "other-tab", kind } : { type: "changed", from: "other-tab" });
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
    const router = renderHome(server);
    await profileOf("SYN-STU-01");
    server.box.current = null; // 서버에서 세션 만료
    server.routes["GET /students/me"] = () => sessionRequired();
    fireEvent.click(screen.getByRole("radio", { name: /SYN-STU-02/ }));
    fireEvent.click(screen.getByRole("button", { name: "이 학생으로 전환" }));
    expect((await screen.findByRole("alert")).textContent).toContain("세션이 만료되었거나 끝났습니다");
    // 시작용 선택 화면은 학생 목록을 새로 불러온 뒤 나타난다.
    expect(await screen.findByRole("button", { name: "이 학생으로 시작" })).toBeTruthy();
    expect(screen.queryByTestId("student-profile")).toBeNull();
    // 로그인 화면에는 학생 표시가 없다. 다른 화면의 메뉴 아래에서 만료를 알리고 첫 화면으로 보낸다.
    await act(() => router.navigate("/today"));
    expect(screen.getByRole("link", { name: "세션 만료 — 다시 시작" }).getAttribute("href")).toBe("/");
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

/** 공통 세션 값을 테스트에서 직접 읽는다(소비자 화면 흉내). */
function renderProbe(server: ReturnType<typeof createFakeServer>) {
  const ref: { current: SessionContextValue | null } = { current: null };
  function Probe() {
    const value = useSession();
    ref.current = value;
    const state = value.state;
    return (
      <p data-testid="probe" data-epoch={value.epoch}>
        {state.status === "active" ? state.student.studentId : state.status}
        {value.notice && <span>{value.notice}</span>}
      </p>
    );
  }
  render(
    <SessionProvider api={server.api}>
      <Probe />
    </SessionProvider>,
  );
  return ref;
}

async function activeProbe(server: ReturnType<typeof createFakeServer>, studentId: string) {
  const ref = renderProbe(server);
  await waitFor(() => expect(screen.getByTestId("probe").textContent).toContain(studentId));
  return ref;
}

const epochNow = () => Number(screen.getByTestId("probe").dataset.epoch);

async function revalidate(ref: { current: SessionContextValue | null }): Promise<ScopeCheck> {
  let result: ScopeCheck | undefined;
  await act(async () => {
    result = await ref.current!.revalidateScope(ref.current!.epoch, new AbortController().signal);
  });
  return result!;
}

describe("기록이 든 시연용 학생", () => {
  const card = (title: string) => screen.findByRole("button", { name: new RegExp(title) });
  const posted = (server: ReturnType<typeof sessionServer>) => server.calls.filter((call) => call.method !== "GET").map(({ method, body }) => [method, (body as { studentId: string }).studentId]);

  it("한 번 눌러 시작하고, 번호 대신 어떤 학생인지 보여 준다", async () => {
    const slow = deferred<Response>();
    const server = sessionServer(null, {}, [A, ...ready]);
    const answer = server.routes["POST /demo/sessions"];
    server.routes["POST /demo/sessions"] = async (request) => {
      await slow.promise;
      return answer(request);
    };
    renderHome(server);
    const first = await card("1학년, 합성 학생");
    expect(first.textContent).toBe("1학년, 합성 학생합성 이야기 1");
    doubleClick(first);
    expect(await screen.findByText("학생의 기록을 준비하는 중…")).toBeTruthy();
    expect(screen.getByRole("button", { name: /2학년, 합성 학생/ }).hasAttribute("disabled")).toBe(true);
    await act(async () => slow.resolve(json(200, {})));
    const profile = await screen.findByTestId("student-profile");
    expect(posted(server)).toEqual([["POST", "SYN-HSU-T1"]]);
    expect(badge().textContent).toBe("1학년 학생 (가상)");
    expect(profile.parentElement!.textContent).toContain("합성 이야기 1");
    expect(document.body.textContent).not.toContain("SYN-HSU-");
  });

  it("지금 보는 학생은 누를 수 없고, 다른 학생은 같은 세션에서 바꾼다", async () => {
    const server = sessionServer(opened(ready[0]), {}, [A, ...ready]);
    renderHome(server);
    const now = await screen.findByRole("button", { name: /지금 보고 있는 학생입니다/ });
    expect([now.textContent, now.hasAttribute("disabled")]).toEqual(["1학년, 합성 학생지금 보고 있는 학생입니다.", true]);
    fireEvent.click(await card("2학년, 합성 학생"));
    await waitFor(() => expect(badge().textContent).toBe("2학년 학생 (가상)"));
    expect(posted(server)).toEqual([["PUT", "SYN-HSU-T2"]]);
  });

  it("개발용 학생은 접어 두고, 주소에 적힌 학생이면 펼쳐 고른다", async () => {
    const server = sessionServer(null, {}, [A, B, ...ready]);
    renderHome(server);
    const fold = (await screen.findByText("개발용 학생 2명")).closest("details")!;
    expect(fold.open).toBe(false);
    expect(within(fold).getAllByRole("radio", { hidden: true })).toHaveLength(2);
    cleanup();
    renderHome(server, "/?student=SYN-STU-02");
    const radio = (await screen.findByRole("radio", { name: /SYN-STU-02/ })) as HTMLInputElement;
    expect([radio.checked, radio.closest("details")!.open]).toEqual([true, true]);
    fireEvent.click(screen.getByRole("button", { name: "이 학생으로 시작" }));
    await profileOf("SYN-STU-02");
  });

  it("시작하지 못하면 한 번만 알리고 다시 고를 수 있다", async () => {
    const server = sessionServer(null, { "POST /demo/sessions": () => apiError(429, "AUTH_RATE_LIMIT", "시도가 많습니다.") }, [A, ...ready]);
    renderHome(server);
    fireEvent.click(await card("1학년, 합성 학생"));
    expect((await screen.findAllByRole("alert")).map((alert) => alert.textContent)).toEqual([expect.stringContaining("시도가 많습니다.")]);
    expect((await card("1학년, 합성 학생")).hasAttribute("disabled")).toBe(false);
  });
});

describe("세션 범위 재확인 (GH-R3-01)", () => {
  it("동일 범위 유지: 같은 학생·같은 범위 표식이면 same을 돌려주고 epoch를 올리지 않는다", async () => {
    const server = sessionServer(A);
    server.box.scopeId = "scope-1";
    const ref = await activeProbe(server, "SYN-STU-01");
    const before = epochNow();
    expect(await revalidate(ref)).toBe("same");
    expect(await revalidate(ref)).toBe("same");
    expect(epochNow()).toBe(before);
    expect(ref.current!.isCurrentEpoch(before)).toBe(true);
  });

  it("범위 변경: 같은 학생이어도 범위 표식이 바뀌면(새 소유자) changed, epoch를 올려 이전 응답을 버린다", async () => {
    const server = sessionServer(A);
    server.box.scopeId = "scope-1";
    const ref = await activeProbe(server, "SYN-STU-01");
    const before = epochNow();
    server.box.scopeId = "scope-2"; // 다른 탭이 같은 학생으로 새 세션을 시작함
    expect(await revalidate(ref)).toBe("changed");
    expect(epochNow()).toBe(before + 1);
    expect(ref.current!.isCurrentEpoch(before)).toBe(false);
    expect(screen.getByText("같은 학생이지만 세션이 새로 시작되어, 이전 세션의 화면 자료를 비웠습니다.")).toBeTruthy();
    // 새 범위로 다시 확인하면 그때부터는 같은 범위다.
    expect(await revalidate(ref)).toBe("same");
  });

  it("학생 전환: 다른 학생이면 changed", async () => {
    const server = sessionServer(A);
    server.box.scopeId = "scope-1";
    const ref = await activeProbe(server, "SYN-STU-01");
    const before = epochNow();
    server.box.current = B;
    expect(await revalidate(ref)).toBe("changed");
    expect(epochNow()).toBe(before + 1);
    expect(screen.getByTestId("probe").textContent).toContain("SYN-STU-02");
  });

  it("서버가 범위 표식을 주지 않으면(지금 서버) unverified이고 studentId만으로 same이라 하지 않는다", async () => {
    const server = sessionServer(A);
    const ref = await activeProbe(server, "SYN-STU-01");
    const before = epochNow();
    expect(await revalidate(ref)).toBe("unverified");
    expect(epochNow()).toBe(before);
  });

  it("401이면 재확인이 오류로 끝나고 세션 만료로 바뀐다", async () => {
    const server = sessionServer(A);
    server.box.scopeId = "scope-1";
    const ref = await activeProbe(server, "SYN-STU-01");
    server.box.current = null;
    let failed: unknown = null;
    await act(async () => {
      await ref.current!.revalidateScope(ref.current!.epoch, new AbortController().signal).catch((error: unknown) => {
        failed = error;
      });
    });
    expect(failed).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("none"));
  });

  it("범위 표식 형식이 계약과 다르면 성공으로 보지 않는다", async () => {
    const server = sessionServer(A, { "GET /demo/sessions/current": () => json(200, { student: A, scopeId: 42 }) });
    renderProbe(server);
    await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe("error"));
  });

  it("다른 탭의 새 세션 시작 신호는 학생이 같아도(표식 없음) 범위 변경으로 보고 epoch를 올린다", async () => {
    const server = sessionServer(A); // 지금 서버처럼 범위 표식 없음
    await activeProbe(server, "SYN-STU-01");
    const before = epochNow();
    act(() => signalFromOtherTab("start"));
    await waitFor(() => expect(epochNow()).toBe(before + 1));
    expect(screen.getByText("같은 학생이지만 세션이 새로 시작되어, 이전 세션의 화면 자료를 비웠습니다.")).toBeTruthy();
    expect(server.count("POST", "/demo/sessions")).toBe(0);
  });

  it("다른 탭의 학생 전환 신호는 학생이 같으면 epoch를 올리지 않는다", async () => {
    const server = sessionServer(A);
    await activeProbe(server, "SYN-STU-01");
    const before = epochNow();
    act(() => signalFromOtherTab("switch"));
    await waitFor(() => expect(server.count("GET", "/demo/sessions/current")).toBe(2));
    expect(epochNow()).toBe(before);
  });

  it("화면 복귀 확인(visibilitychange): 같은 범위면 epoch 유지, 범위가 바뀌면 epoch를 올린다", async () => {
    const server = sessionServer(A);
    server.box.scopeId = "scope-1";
    await activeProbe(server, "SYN-STU-01");
    const before = epochNow();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(server.count("GET", "/demo/sessions/current")).toBe(2));
    expect(epochNow()).toBe(before);
    server.box.scopeId = "scope-2";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(epochNow()).toBe(before + 1));
  });
});

it("demo entry link selects a student without automatically starting a session", async () => {
  const server = sessionServer(null);
  const { box } = server;
  const router = createMemoryRouter(buildRoutes({ labEnabled: false, api: server.api }), { initialEntries: ["/?student=" + B.studentId] });
  render(<RouterProvider router={router} />);
  const radio = await screen.findByRole("radio", { name: new RegExp(B.studentId) });
  expect((radio as HTMLInputElement).checked).toBe(true);
  expect(box.current).toBeNull();
});
