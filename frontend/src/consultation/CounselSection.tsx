import type { ReactNode } from "react";
import { plainTime } from "../roadmap/labels";
import type { Counsel, CounselNotice } from "./consultationApi";

const labels: Record<CounselNotice["status"], string> = { open: "신청 받는 중", upcoming: "곧 신청", unknown: "기간 확인 필요", closed: "마감" };
const period = ({ opensAt, closesAt }: CounselNotice) => (opensAt && closesAt ? `신청 ${plainTime(opensAt)}부터 ${plainTime(closesAt)}까지` : "신청 기간은 공고에서 확인하세요.");

/** 트랙을 정하기 전에 받을 수 있는 상담 (기획서의 전공트랙팀상담 제안). 공고가 없으면 신청할 수 있는 것처럼 적지 않는다. */
export function CounselSection({ title, counsel, children }: { title: string; counsel: Counsel; children?: ReactNode }) {
  const { notices, listedOn, listUrl } = counsel;
  const last = notices.find(({ status }) => status === "closed");
  const open = notices.filter(({ status }) => status !== "closed");
  return (
    <section aria-labelledby="counsel-title" data-testid="counsel" className="no-print">
      <h2 id="counsel-title">{title}</h2>
      <p>
        <b>{counsel.title}</b>은 {counsel.message}{" "}
        <a href={counsel.sourceUrl} target="_blank" rel="noreferrer">
          {counsel.sourceTitle}
        </a>
      </p>
      {open.length > 0 ? (
        <ul className="plan-rows">
          {open.map((notice) => (
            <li key={notice.url} data-status={notice.status}>
              <div className="row-text">
                <b>
                  <a href={notice.url} target="_blank" rel="noreferrer">
                    {notice.title}
                  </a>
                </b>
                <small>
                  {notice.organizer} · {period(notice)}
                </small>
              </div>
              <span className="tag">{labels[notice.status]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="notice">
          {listedOn && `${listedOn}에 확인한 비교과 목록에는 `}지금 신청할 수 있는 트랙 상담 공고가 없습니다.{" "}
          {last && (
            <>
              마지막 공고는{" "}
              <a href={last.url} target="_blank" rel="noreferrer">
                {last.title}
              </a>
              이고 {plainTime(last.closesAt!)}에 마감했습니다.{" "}
            </>
          )}
          새 공고는{" "}
          <a href={listUrl} target="_blank" rel="noreferrer">
            학교 비교과 목록
          </a>
          에서 확인하세요.
        </p>
      )}
      <p className="sub">
        문의{" "}
        <a href={counsel.officeUrl} target="_blank" rel="noreferrer">
          {counsel.office}
        </a>{" "}
        {counsel.phone} · {counsel.place}
      </p>
      {children}
    </section>
  );
}
