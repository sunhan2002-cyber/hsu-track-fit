import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LatestTerm, type LatestTermState } from "./LatestTerm";

afterEach(cleanup);
const latest: LatestTermState = { term: "2026-2", status: "graded", graded: 6, total: 6, source: "semester" };

it("2026-2 성적을 반영했는지와 누적값에 빠졌는지를 따로 알린다", () => {
  const { rerender } = render(<LatestTerm latest={latest} />);
  expect(screen.getByRole("status").textContent).toBe("2026학년도 2학기 확정 성적 6과목을 반영했습니다.");
  rerender(<LatestTerm latest={latest} excluded="2026-2" />);
  expect(screen.getByRole("status").textContent).toContain("누적 평점과 취득 학점은 2026학년도 2학기 이전까지의 값입니다");
  rerender(<LatestTerm latest={{ ...latest, status: "partial", graded: 4 }} />);
  expect(screen.getByRole("status").textContent).toContain("6과목 중 4과목만");
  rerender(<LatestTerm latest={{ ...latest, status: "missing", graded: 0, total: 0 }} />);
  expect(screen.getByRole("status").textContent).toContain("아직 없습니다");
  rerender(<LatestTerm />);
  expect(screen.queryByRole("status")).toBeNull();
});
