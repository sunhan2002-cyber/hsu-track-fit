import type { ReactNode } from "react";

/** 후보 한 줄. 왼쪽은 무엇인지와 고른 이유, 오른쪽은 담기 단추다. 담은 것은 저장 전이며 '내 계획'에 모인다. */
export function CandidateRow({ heading: Heading = "h4", title, line, aside, chosen, disabled, labels = ["담기", "담았어요"], onToggle, children }: {
  heading?: "h3" | "h4";
  title: string;
  line?: ReactNode;
  aside?: ReactNode;
  chosen: boolean;
  disabled?: boolean;
  /** 담기 전과 담은 뒤의 단추 글자. */
  labels?: readonly [string, string];
  onToggle(): void;
  children?: ReactNode;
}) {
  const action = labels[chosen ? 1 : 0];
  return (
    <article className="pick">
      <div className="pick-body">
        <Heading>{title}</Heading>
        {line && <p className="sub">{line}</p>}
        {children}
      </div>
      {aside}
      <button type="button" className={chosen ? undefined : "primary"} aria-pressed={chosen} aria-label={`${title} ${action}`} disabled={disabled} onClick={onToggle}>
        {action}
      </button>
    </article>
  );
}
