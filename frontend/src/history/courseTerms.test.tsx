import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CourseTerms } from "./CourseTerms";
import { PointsPanel } from "./PointsPanel";
import { groupByTerm } from "./terms";

afterEach(cleanup);
const course = (term: string, status = "completed", grade: string | null = "A+") => ({ term, courseCode: `SYN-${term}`, title: `합성 ${term}`, credits: 3, category: null, status, grade });

it("휴학한 해를 세지 않고 정규학기 수로 학년을 묶으며 계절학기는 앞 학기 학년에 둔다", () => {
  const terms = ["2026-2", "2023-1", "2023-W", "2023-S", "2023-2", "2026-1", "2024-1"].map((term) => course(term));
  expect(groupByTerm(terms).map((g) => [g.term, g.year])).toEqual([["2023-1", 1], ["2023-S", 1], ["2023-2", 1], ["2023-W", 1], ["2024-1", 2], ["2026-1", 2], ["2026-2", 3]]);
  expect(groupByTerm([course("2023-1", "cancelled"), course("2024-1")]).map((g) => g.year)).toEqual([1, 1]);
});
it("학년을 고르면 그 학년만 보이고, 학교가 주지 않은 학기 평점은 만들지 않는다", () => {
  render(<CourseTerms courses={[course("2025-1"), course("2025-2"), course("2026-1", "registered", null)]} summaries={{ "2025-1": { gpa: 4.5, earnedCredits: 3 } }} profileYear={3} />);
  const first = screen.getByRole("region", { name: "1학년 2025학년도 1학기" });
  expect(first.textContent).toContain("평점 4.50");
  expect(screen.getByRole("region", { name: "1학년 2025학년도 2학기" }).textContent).not.toContain("평점");
  const now = screen.getByRole("region", { name: "2학년 2026학년도 1학기" });
  expect(now.textContent).toContain("취득 0학점 · 수강 중 3학점");
  expect(within(now).getByText("—")).toBeTruthy();
  expect(screen.getByText(/가입할 때 고른 3학년과 다릅니다/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "2학년" }));
  expect(screen.queryByRole("region", { name: "1학년 2025학년도 1학기" })).toBeNull();
});
it("예전에 저장한 비교과는 날짜만 보이고 활동별 점수를 지어내지 않는다", () => {
  const { rerender } = render(<PointsPanel required={100} points={{ recognizedPoints: 40, totalPoints: 90, sourceUrl: "", activities: [{ title: "합성 특강", url: "https://example.test/1", summary: "최종 지급일 2025-03-02" }] }} />);
  expect(screen.getByRole("region", { name: "2025년 비교과" }).textContent).toContain("03.02");
  expect(screen.queryByText(/^\+/)).toBeNull();
  expect(screen.getByText(/60pt 남음/)).toBeTruthy();
  rerender(<PointsPanel points={{ recognizedPoints: 40, totalPoints: 90, sourceUrl: "", awards: [{ title: "합성 특강", url: "https://example.test/1", points: 50, date: "2025-03-02" }] }} />);
  expect(screen.getByText("+50pt")).toBeTruthy();
});
