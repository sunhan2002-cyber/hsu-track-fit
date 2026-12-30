import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LatestTerm, type LatestTermState } from "./LatestTerm";

afterEach(cleanup);
const latest: LatestTermState = { term: "2026-2", status: "graded", graded: 6, total: 6, source: "semester" };

it("2026-2 성적을 반영했는지와 누적값에 빠졌는지를 따로 알린다", () => {
  const { rerender } = render(<LatestTerm latest={{ ...latest, source: "cumulative" }} />);
  expect(screen.getByRole("status").textContent).toBe("2026학년도 2학기 확정 성적 6과목을 반영했습니다.");
  rerender(<LatestTerm latest={latest} excluded="2026-2" />);
  expect(screen.getByRole("status").textContent).toContain("2026학년도 2학기 성적 6과목을 학교의 성적조회(현학기) 화면에서 가져왔습니다. 학교가 최종 확정하기 전에는 바뀔 수 있습니다.");
  expect(screen.getByRole("status").textContent).toContain("누적 평점과 취득 학점은 2026학년도 2학기 이전까지의 값입니다");
  expect(screen.getByRole("status").textContent).not.toContain("맞는지 확인하세요");
  rerender(<LatestTerm latest={{ ...latest, assumed: true }} />);
  expect(screen.getByRole("status").textContent).toContain("학기가 적혀 있지 않아 2026학년도 2학기로 넣었으니 과목이 맞는지 확인하세요");
  rerender(<LatestTerm latest={{ ...latest, status: "partial", graded: 4 }} />);
  expect(screen.getByRole("status").textContent).toContain("6과목 중 4과목만");
  rerender(<LatestTerm latest={{ ...latest, status: "missing", graded: 0, total: 0 }} />);
  expect(screen.getByRole("status").textContent).toContain("성적조회(현학기)에서도 과목을 읽지 못했습니다");
  expect(screen.queryByText("확인한 학교 화면")).toBeNull();
  rerender(<LatestTerm />);
  expect(screen.queryByRole("status")).toBeNull();
});

it("읽지 못했으면 학교가 적은 안내와 확인한 화면을 함께 보여 준다", () => {
  render(<LatestTerm latest={{ ...latest, status: "missing", graded: 0, total: 0, source: "cumulative", notice: "조회 기간이 아닙니다.",
    checked: ["학교 메뉴 · 성적 메뉴 성적조회(누적)", "성적조회(현학기) · /synthetic.jsp · 표 0개"] }} />);
  expect(screen.getByText("학교 안내: “조회 기간이 아닙니다.”")).toBeTruthy();
  const details = screen.getByText("확인한 학교 화면").closest("details")!;
  expect(details.open).toBe(false);
  expect([...details.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
    "학교 메뉴 · 성적 메뉴 성적조회(누적)", "성적조회(현학기) · /synthetic.jsp · 표 0개"]);
});
