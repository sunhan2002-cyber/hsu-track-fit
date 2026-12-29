import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ApiClient } from "../../api/client";
import { CourseSyllabus } from "./CourseSyllabus";
afterEach(cleanup);
it("loads only on demand and distinguishes missing objectives and unsafe links", async () => {
  const request = vi.fn(async (path: string) => path.startsWith("/offerings") ? [
    { section: "01", objective: "발표와 토론을 연습한다", syllabusUrl: "https://www.hansung.ac.kr/example", sourceStatus: "verified" },
    { section: "02", objective: null, syllabusUrl: "javascript:alert(1)", sourceStatus: "synthetic" },
  ] : { student: { studentId: "S1" } });
  render(<CourseSyllabus client={{ request } as unknown as ApiClient} studentId="S1" courseId="C1" term="2026-2" />);
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "강의계획서 수업목표 보기" }));
  expect(await screen.findByText("발표와 토론을 연습한다")).toBeTruthy();
  expect(screen.getByText("수업목표 근거 부족")).toBeTruthy();
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(request.mock.calls[0][0]).toBe("/offerings?term=2026-2&courseId=C1");
});
it("rejects an offering response when the active student changed", async () => {
  const request = vi.fn(async (path: string) => path.startsWith("/offerings") ? [
    { section: "01", objective: "이전 학생의 목표", syllabusUrl: null, sourceStatus: "synthetic" },
  ] : { student: { studentId: "OTHER" } });
  render(<CourseSyllabus client={{ request } as unknown as ApiClient} studentId="S1" courseId="C1" term="2026-2" />);
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("이전 학생의 목표")).toBeNull();
});
