/** 서버가 e-Class에서 읽어 정리한 이번 주 할 일 (`/eclass`). 상태와 기준 시각은 서버 값을 그대로 쓴다. */
export type Kind = "video" | "assignment" | "quiz";
export type ItemState = "done" | "missed" | "unchecked" | "week" | "later" | "undated";
export type EclassItem = {
  kind: Kind; courseId: string; courseTitle: string; label: string; title: string; url: string;
  opensAt: string | null; dueAt: string | null; dueText: string | null; done: boolean | null; state: ItemState;
  requiredTime: string | null; watchedTime: string | null;
};
export type EclassCourse = {
  courseId: string; title: string; week: { label: string; start: string; end: string } | null; missing: string[];
  attendance: { week: number; attended: boolean | null; endsAt: string | null }[];
};
export type EclassView = {
  asOf: string; weekStart: string; weekEnd: string; courses: EclassCourse[]; items: EclassItem[];
  communityCourses: number; skippedCourses: number;
};
export type EclassSaved = { studentId: string; status: "not_imported"; checkedAt: null } | (EclassView & { studentId: string; status: "ready"; checkedAt: string });

const DAY = 86_400_000;
const korean = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", ...options });
const dayFormat = korean({ month: "numeric", day: "numeric", weekday: "short" });
const longDayFormat = korean({ month: "long", day: "numeric", weekday: "long" });
const timeFormat = korean({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const day = (value: string | number) => dayFormat.format(new Date(value));
export const longDay = (value: string) => longDayFormat.format(new Date(value));
export const clock = (value: string) => `${day(value)} ${timeFormat.format(new Date(value))}`;

/** 한국 날짜로 며칠 남았는지. 기기 시계가 아니라 서버가 준 기준 시각을 쓴다. */
const kstDay = (value: string) => Math.floor((Date.parse(value) + 9 * 3_600_000) / DAY);
export const daysLeft = (dueAt: string, asOf: string) => kstDay(dueAt) - kstDay(asOf);

export function remaining(dueAt: string, asOf: string) {
  const days = daysLeft(dueAt, asOf);
  if (Date.parse(dueAt) < Date.parse(asOf)) return "마감 지남";
  return days === 0 ? "오늘 마감" : days === 1 ? "내일 마감" : `D-${days}`;
}

/** 마감 시각을 말하듯이. '오늘 23:59', '내일 18:00', '12. 19. (토) 18:00' */
export function dueText(dueAt: string, asOf: string) {
  const days = daysLeft(dueAt, asOf);
  const time = timeFormat.format(new Date(dueAt));
  return days === 0 ? `오늘 ${time}` : days === 1 ? `내일 ${time}` : clock(dueAt);
}

/** 이번 주까지 남은 일을 마감이 빠른 순서로. */
export const dueThisWeek = ({ items }: EclassView) =>
  items.filter((item) => item.state === "week" && item.dueAt).sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
