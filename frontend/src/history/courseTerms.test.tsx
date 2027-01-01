import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CourseTerms } from "./CourseTerms";
import { PointsPanel } from "./PointsPanel";
import { GpaLine, termAverages } from "./GpaLine";
import { GradeAverages } from "./GradeAverages";
import { gradeAverage, groupByTerm } from "./terms";

afterEach(cleanup);
const course = (term: string, status = "completed", grade: string | null = "A+") => ({ term, courseCode: `SYN-${term}`, title: `합성 ${term}`, credits: 3, category: null, status, grade });

it("휴학한 해를 세지 않고 정규학기 수로 학년을 묶으며 계절학기는 앞 학기 학년에 둔다", () => {
  const terms = ["2026-2", "2023-1", "2023-W", "2023-S", "2023-2", "2026-1", "2024-1"].map((term) => course(term));
  expect(groupByTerm(terms).map((g) => [g.term, g.year])).toEqual([["2023-1", 1], ["2023-S", 1], ["2023-2", 1], ["2023-W", 1], ["2024-1", 2], ["2026-1", 2], ["2026-2", 3]]);
  expect(groupByTerm([course("2023-1", "cancelled"), course("2024-1")]).map((g) => g.year)).toEqual([1, 1]);
});
it("학년을 고르면 그 학년만 보이고, 학교가 준 학기 평점이 없으면 계산한 값을 쓴다", () => {
  render(<CourseTerms courses={[course("2025-1"), course("2025-2"), course("2026-1", "registered", null)]} summaries={{ "2025-1": { gpa: 4.2, earnedCredits: 3 } }} profileYear={3} />);
  const first = screen.getByRole("region", { name: "1학년 2025학년도 1학기" });
  expect(first.textContent).toContain("평점 4.20");
  expect(screen.getByRole("region", { name: "1학년 2025학년도 2학기" }).textContent).toContain("평점 4.50");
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
it("평점평균은 F를 0점으로 넣고 P·수강 중은 빼며 둘째 자리 아래를 버린다", () => {
  const graded = (grade: string | null, credits: number, status = "completed") => ({ ...course("2026-1", status, grade), credits });
  expect(gradeAverage([graded("A+", 3), graded("B0", 2), graded("P", 1), graded(null, 3, "registered")])).toBe(3.9);
  expect(gradeAverage([graded("A+", 3), graded("F", 3, "failed")])).toBe(2.25);
  expect(gradeAverage([graded("A0", 3), graded("B+", 3), graded("B+", 3)])).toBe(3.66);
  expect(gradeAverage([graded("P", 3)])).toBeNull();
  expect(gradeAverage([graded("A+", 3), graded("?", 3)])).toBeNull();
});
it("학년·학기별 평균을 보여 주고 학교 누적 평점과 다르면 알린다", () => {
  const list = [course("2025-1", "completed", "A+"), course("2025-2", "completed", "B0"), course("2026-1", "registered", null)];
  const { rerender } = render(<GradeAverages courses={list} official={3.75} />);
  const first = screen.getByRole("region", { name: "1학년 평균 성적" });
  expect(first.textContent).toContain("평균 3.75");
  expect(first.textContent).toContain("1학기4.50");
  expect(screen.getByRole("region", { name: "2학년 평균 성적" }).textContent).toContain("성적 나오기 전");
  expect(screen.getByText(/학교 누적 평점과 일치합니다/)).toBeTruthy();
  rerender(<GradeAverages courses={list} official={3.1} />);
  expect(screen.getByText(/학교 누적 평점 3.10와 다르니 참고용/)).toBeTruthy();
});
it("학기별 성적 그래프는 성적이 다 나온 정규학기만 그리고, 학교가 0.00으로 적은 P 학기는 평점으로 보지 않는다", () => {
  const list = [course("2025-1", "completed", "B0"), course("2025-S"), course("2025-2", "completed", "P"), course("2026-1"), course("2026-2", "registered", null)];
  const points = termAverages(list, { "2025-1": { gpa: 3.1, earnedCredits: 3 }, "2025-2": { gpa: 0, earnedCredits: 3 } });
  expect(points).toEqual([{ term: "2025-1", year: 1, average: 3.1 }, { term: "2026-1", year: 2, average: 4.5 }]);
  const { container, rerender } = render(<GpaLine points={points} />);
  const rows = within(screen.getByRole("list", { name: "학기별 평균평점" })).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual(["1학년 1학기3.101-1", "2학년 1학기4.502-1"]);
  rerender(<GpaLine points={points.slice(1)} />);
  expect(container.innerHTML).toBe(""); // 학기가 하나뿐이면 추이가 없다
});
