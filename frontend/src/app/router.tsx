import { createBrowserRouter, type RouteObject } from "react-router";
import { api as defaultApi, type ApiClient } from "../api/client";
import { ConsultationPage } from "../pages/ConsultationPage";
import { DocumentsPage } from "../pages/DocumentsPage";
import { ExplorePage } from "../pages/ExplorePage";
import { HistoryPage } from "../pages/HistoryPage";
import { HomePage } from "../pages/HomePage";
import { InterestsPage } from "../pages/InterestsPage";
import { MaterialsPage } from "../pages/MaterialsPage";
import { MyPage } from "../pages/MyPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { OperationsPage } from "../pages/OperationsPage";
import { PortfolioPage } from "../pages/PortfolioPage";
import { ProgressPage } from "../pages/ProgressPage";
import { QuestsPage } from "../pages/QuestsPage";
import { RecommendationsPage } from "../pages/RecommendationsPage";
import { ResultsPage } from "../pages/ResultsPage";
import { ReviewPage } from "../pages/ReviewPage";
import { RoadmapPage } from "../pages/RoadmapPage";
import { TodayPage } from "../pages/TodayPage";
import { TracksPage } from "../pages/TracksPage";
import { SessionProvider } from "../session/SessionProvider";
import { AppLayout } from "./AppLayout";
import { appConfig } from "./config";
import { AppError, LabError, RouteLoading } from "./RouteErrors";

/** 실험 경로 모듈. 본 흐름 번들과 분리되도록 동적 import로만 불러온다. */
export type LabModule = typeof import("../lab/LabPages");
const importLab = (): Promise<LabModule> => import("../lab/LabPages");

type BuildOptions = {
  labEnabled: boolean;
  /** 테스트에서 실험 모듈 로딩 실패를 흉내 낼 때만 바꾼다. */
  loadLab?: () => Promise<LabModule>;
  /** 공통 API client. 테스트에서는 가짜 응답을 주는 client를 넣는다. */
  api?: ApiClient;
};

export function buildRoutes({ labEnabled, loadLab = importLab, api = defaultApi }: BuildOptions): RouteObject[] {
  const children: RouteObject[] = [
    { index: true, Component: HomePage },
    { path: "mypage", Component: MyPage },
    { path: "history", Component: HistoryPage },
    { path: "review", Component: ReviewPage },
    { path: "portfolio", Component: PortfolioPage },
    { path: "recommendations", Component: RecommendationsPage },
    { path: "interests", Component: InterestsPage },
    { path: "roadmap", Component: RoadmapPage },
    { path: "explore", Component: ExplorePage },
    { path: "tracks", Component: TracksPage },
    { path: "consultation", Component: ConsultationPage },
    { path: "today", Component: TodayPage },
    { path: "progress", Component: ProgressPage },
    { path: "documents", Component: DocumentsPage },
    { path: "quests", Component: QuestsPage },
    { path: "results", Component: ResultsPage },
    { path: "operations", Component: OperationsPage },
    { path: "materials", Component: MaterialsPage },
  ];

  if (labEnabled) {
    children.push({
      path: "lab",
      // 실험 경로의 실패(모듈 로딩 실패 포함)는 이 경계 안에서만 표시된다.
      // 이 경로는 lazy로 만들지 않는다. React Router는 lazy 로딩이 실패한 경로를 lazy 상태로 남겨 두고
      // 렌더링 때 그 경로부터 아래를 생략하므로, 경계가 lazy 경로에 있으면 오류 화면 대신 빈 본문이 된다.
      // 경계를 정적인 바깥 경로에 두면 오류가 여기서 멈추고 아래의 lazy 경로는 렌더링되지 않는다.
      ErrorBoundary: LabError,
      children: [
        {
          lazy: async () => ({ Component: (await loadLab()).LabLayout }),
          children: [
            { index: true, lazy: async () => ({ Component: (await loadLab()).LabHomePage }) },
            { path: "3d-mirror", lazy: async () => ({ Component: (await loadLab()).Lab3DMirrorPage }) },
            { path: "input", lazy: async () => ({ Component: (await loadLab()).LabInputPage }) },
          ],
        },
      ],
    });
  }

  children.push({ path: "*", Component: NotFoundPage });

  return [
    {
      path: "/",
      // 세션은 모든 화면이 공유한다(가상 학생·늦은 응답 차단 기준).
      element: (
        <SessionProvider api={api}>
          <AppLayout labEnabled={labEnabled} />
        </SessionProvider>
      ),
      ErrorBoundary: AppError,
      HydrateFallback: RouteLoading,
      children,
    },
  ];
}

export function createAppRouter() {
  return createBrowserRouter(buildRoutes({ labEnabled: appConfig.labEnabled }));
}
