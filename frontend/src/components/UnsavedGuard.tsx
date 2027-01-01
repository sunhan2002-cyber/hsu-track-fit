import { useEffect } from "react";
import { useBlocker } from "react-router";

/**
 * 저장하지 않은 편집이 있을 때, 다른 메뉴로 옮기거나 창을 닫기 전에 묻는다.
 * 같은 화면의 주소 값 변경(예: ?term=2027-2)은 편집본을 지우지 않으므로 막지 않는다.
 */
export function UnsavedGuard({ dirty }: { dirty: boolean }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);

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
