import { Link } from "react-router";
import { paths } from "../app/paths";
import { PlaceholderPage } from "./PlaceholderPage";

const firstWeekFlow = [
  { to: paths.home, label: "가상 학생으로 시작 (목표 직무 없이도 시작)" },
  { to: paths.roadmap, label: "과목·학기 로드맵 편집과 서버 저장" },
  { to: paths.today, label: "계획 문제와 이번 주 할 일 확인" },
  { to: paths.documents, label: "같은 과목의 PDF 업로드" },
  { to: paths.quests, label: "AI 문항 검수·승인 후 클릭 풀이" },
  { to: paths.results, label: "결과 저장과 새로고침 후 복원" },
];

export function HomePage() {
  return (
    <PlaceholderPage
      title="시작하기"
      summary="가상 학생을 고르고 세션을 시작하는 화면이 들어올 자리입니다."
      owners={["신기훈 W1R2-GH-02 (화면·공통 client)", "김재겸 W1R2-JG-03 (서버 세션·소유권)"]}
    >
      <h2>1주차 기본 흐름</h2>
      <ol className="flow">
        {firstWeekFlow.map((step) => (
          <li key={step.label}>
            <Link to={step.to}>{step.label}</Link>
          </li>
        ))}
      </ol>
    </PlaceholderPage>
  );
}
