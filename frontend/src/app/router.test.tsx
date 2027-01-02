import { act, cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createFakeServer, json, sessionRequired, students } from "../test/fakeServer";
import { PlaceholderPage } from "../pages/PlaceholderPage";
import { buildRoutes, type LabModule } from "./router";

afterEach(cleanup);

function renderAt(path: string, options: Parameters<typeof buildRoutes>[0] = { labEnabled: true }) {
  // 경로 검사에서는 세션이 없는 서버(401)를 가짜로 둔다. 세션 동작은 session.test.tsx에서 검사한다.
  const { api } = createFakeServer({
    "GET /demo/sessions/current": sessionRequired,
    "GET /demo/students": () => json(200, [students.noGoal, students.withGoal]),
  });
  const router = createMemoryRouter(buildRoutes({ api, ...options }), { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

describe("앱 경로 (W1R2-GH-01)", () => {
  it.each([
    ["/", "시작하기"],
    ["/mypage", "마이페이지"],
    ["/history", "내 이력"],
    ["/review", "학기 돌아보기"],
    ["/portfolio", "포트폴리오"],
    ["/recommendations", "추천"],
    ["/interests", "진로 검사"],
    ["/roadmap", "로드맵"],
    ["/explore", "로드맵 찾기"],
    ["/tracks", "트랙 조합"],
    ["/consultation", "상담 자료"],
    ["/today", "이번 주 할 일"],
    ["/progress", "로드맵 현황"],
    ["/documents", "학습 자료"],
    ["/quests", "문항 검수·풀이"],
    ["/results", "결과·기록"],
  ])("%s 로 바로 들어가면 '%s' 화면과 주요 메뉴가 보인다", async (path, title) => {
    renderAt(path);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "주요 메뉴" })).toBeTruthy();
    expect(document.title).toBe(`${title} · 트랙 fit`);
  });

  it("메뉴는 다섯 묶음이고, 묶음 안의 화면은 본문 위 탭으로 옮겨 다닌다", async () => {
    const router = renderAt("/quests");
    const menu = within(await screen.findByRole("navigation", { name: "주요 메뉴" }));
    expect(menu.getAllByRole("link").map((link) => link.textContent)).toEqual(["물어보기", "로드맵", "이번 주", "공부", "내 기록"]);
    expect(menu.getByRole("link", { name: "공부" }).getAttribute("aria-current")).toBe("page");
    const tabs = within(screen.getByRole("navigation", { name: "공부 안의 화면" }));
    expect(tabs.getByRole("link", { name: "문항 검수·풀이" }).getAttribute("aria-current")).toBe("page");
    await act(async () => tabs.getByRole("link", { name: "결과·기록" }).click());
    expect(router.state.location.pathname).toBe("/results");
    await act(() => router.navigate("/no-such-page"));
    expect(screen.queryByRole("navigation", { name: /안의 화면$/ })).toBeNull(); // 묶음에 없는 주소에는 탭이 없다
  });

  it("기능이 없는 화면은 '기능 미구현' 상태를 표시한다", () => {
    // 화면들이 차례로 실제 기능으로 바뀌므로 특정 경로 대신 자리 표시 컴포넌트 자체를 검사한다.
    render(<PlaceholderPage title="예시 화면" summary="아직 기능이 없는 화면" owners={["담당 W1R2-XX-00"]} />);
    expect(screen.getByText("경로만 연결됨 · 기능 미구현")).toBeTruthy();
    expect(screen.getByText("담당 W1R2-XX-00")).toBeTruthy();
  });

  it("없는 경로는 404 화면을 보여 준다", async () => {
    renderAt("/no-such-page");
    expect(await screen.findByRole("heading", { level: 1, name: "페이지를 찾을 수 없습니다" })).toBeTruthy();
    expect(screen.getByText("/no-such-page")).toBeTruthy();
  });
});

describe("실험 경로 분리 (W1R2-GH-01)", () => {
  // 화면은 이 모듈을 지연 로딩한다. 느린 PC에서는 첫 변환만으로 findBy의 제한(1초)을 넘길 수 있어 미리 불러 둔다.
  beforeAll(async () => {
    await import("../lab/LabPages");
  });

  it.each([
    ["/lab", "실험 경로"],
    ["/lab/3d-mirror", "3D·미러 실험"],
    ["/lab/input", "손·음성 입력 실험"],
  ])("%s 는 지연 로딩된 실험 모듈의 '%s' 화면을 보여 준다", async (path, title) => {
    renderAt(path);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "실험 하위 메뉴" })).toBeTruthy();
  });

  it("실험 모듈을 불러오지 못해도 메뉴는 남고 오류는 실험 자리에만 표시된다", async () => {
    const failingLab = (): Promise<LabModule> => Promise.reject(new Error("실험 모듈 로딩 실패(테스트)"));
    renderAt("/lab/3d-mirror", { labEnabled: true, loadLab: failingLab });
    expect(
      await screen.findByRole("heading", { level: 1, name: "실험 경로를 불러오지 못했습니다" }),
    ).toBeTruthy();
    const mainNav = screen.getByRole("navigation", { name: "주요 메뉴" });
    expect(within(mainNav).getByRole("link", { name: "로드맵" })).toBeTruthy();
  });

  it("실험 모듈 실패 뒤에도 본 흐름 화면으로 이동할 수 있다", async () => {
    const failingLab = (): Promise<LabModule> => Promise.reject(new Error("실험 모듈 로딩 실패(테스트)"));
    const router = renderAt("/lab", { labEnabled: true, loadLab: failingLab });
    await screen.findByRole("heading", { level: 1, name: "실험 경로를 불러오지 못했습니다" });
    await act(() => router.navigate("/roadmap"));
    expect(await screen.findByRole("heading", { level: 1, name: "로드맵" })).toBeTruthy();
  });

  it("VITE_ENABLE_LAB=false 로 끄면 실험 메뉴가 없고 /lab 은 404 다", async () => {
    renderAt("/lab", { labEnabled: false });
    expect(await screen.findByRole("heading", { level: 1, name: "페이지를 찾을 수 없습니다" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "실험 메뉴" })).toBeNull();
  });
});
