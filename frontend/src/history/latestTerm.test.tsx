import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LatestTerm, type LatestTermState } from "./LatestTerm";
import { totalsNote, totalsOf } from "./schoolTotals";

afterEach(cleanup);
const latest: LatestTermState = { term: "2026-2", status: "graded", graded: 6, total: 6, source: "semester" };

it("2026-2 성적을 반영했는지, 어느 화면에서 왔는지 알린다", () => {
  const { rerender } = render(<LatestTerm latest={{ ...latest, source: "cumulative" }} />);
  expect(screen.getByRole("status").textContent).toBe("2026학년도 2학기 확정 성적 6과목을 반영했습니다.");
  rerender(<LatestTerm latest={latest} />);
  expect(screen.getByRole("status").textContent).toContain("2026학년도 2학기 성적 6과목을 학교의 성적조회(현학기) 화면에서 가져왔습니다. 학교가 최종 확정하기 전에는 바뀔 수 있습니다.");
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

it("누적값에 최근 학기를 더한 합계를 쓰고, 어떻게 더했는지 알린다", () => {
  const summary = { earnedCredits: 90, attemptedCredits: 93, gpa: 3.5, requiredCredits: 130 };
  expect(totalsOf({ summary })).toEqual(summary);
  expect(totalsNote({ summary })).toBe("");
  const combined = { term: "2026-2", earnedCredits: 108, attemptedCredits: 111, gpa: 3.58 };
  expect(totalsOf({ summary, combined })).toMatchObject({ earnedCredits: 108, attemptedCredits: 111, gpa: 3.58, requiredCredits: 130 });
  expect(totalsNote({ summary, combined })).toContain("취득 90학점 · 평균평점 3.50)에 2026학년도 2학기 성적을 더해 계산했습니다");
  // 재수강처럼 평점을 정확히 계산할 수 없으면 학교 값을 그대로 쓰고 이유를 적는다.
  const unsure = { ...combined, gpa: null };
  expect(totalsOf({ summary, combined: unsure }).gpa).toBe(3.5);
  expect(totalsNote({ summary, combined: unsure })).toContain("평균평점은 재수강 등으로 정확히 계산할 수 없어");
});
