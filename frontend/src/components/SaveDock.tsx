import type { ReactNode } from "react";

/**
 * 화면 아래에 늘 보이는 저장 막대. 편집하는 영역의 맨 끝에 두면, 어디까지 내려가 있어도 저장할 것과 저장 단추가 보인다.
 * 저장 결과·충돌·오류도 여기에서 알려 학생이 찾으러 올라가지 않게 한다.
 */
export function SaveDock({ children }: { children: ReactNode }) {
  return (
    <div className="save-dock" data-testid="save-dock">
      {children}
    </div>
  );
}
