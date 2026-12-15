import { PlaceholderPage } from "./PlaceholderPage";

/** 김우영의 검수·승인·풀이 기능이 들어올 자리. 신기훈은 경로·client·세션 주입만 맡는다(GH-06). */
export function QuestsPage() {
  return (
    <PlaceholderPage
      title="문항 검수·풀이"
      summary="AI가 만든 draft 문항의 검수·승인과 클릭 풀이가 들어올 자리입니다."
      owners={["김우영 W1R2-WY-03·04·05 (검수·승인·풀이 기능)", "신기훈 W1R2-GH-06 (앱 연결)"]}
    />
  );
}
