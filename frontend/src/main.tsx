import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { createAppRouter } from "./app/router";
import "./styles.css";
import "./features/quests/quiz.css";
import "./portal.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("#root 요소가 없습니다. index.html을 확인하세요.");
}

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={createAppRouter()} />
  </StrictMode>,
);
