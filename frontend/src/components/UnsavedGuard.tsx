import { useEffect, type RefObject } from "react";
import { useBlocker } from "react-router";

type Props = {
  dirty: boolean;
  /** 이 주소 값이 바뀌면 편집본이 사라진다. 그 밖의 주소 값(예: ?term=2027-2)은 막지 않는다. */
  param?: string;
  /** 방금 저장해서 옮겨 가는 중이면 true. 편집본이 아직 화면에 남아 있어도 묻지 않는다. */
  leaving?: RefObject<boolean>;
};

/** 저장하지 않은 편집이 있을 때, 다른 메뉴로 옮기거나 창을 닫기 전에 묻는다. */
export function UnsavedGuard({ dirty, param, leaving }: Props) {
  const place = ({ pathname, search }: { pathname: string; search: string }) => JSON.stringify([pathname, param && new URLSearchParams(search).get(param)]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving?.current && place(currentLocation) !== place(nextLocation));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (blocker.state !== "blocked") return null;
  return (
    <div className="guard" onKeyDown={(event) => event.key === "Escape" && blocker.reset()}>
      <div className="confirm-box" role="alertdialog" aria-label="저장하지 않은 변경">
        <p>저장하지 않은 변경이 있습니다. 이동하면 사라집니다.</p>
        <div className="buttons">
          <button type="button" className="primary" autoFocus onClick={() => blocker.reset()}>
            여기 남기
          </button>
          <button type="button" onClick={() => blocker.proceed()}>
            변경을 버리고 이동
          </button>
        </div>
      </div>
    </div>
  );
}
