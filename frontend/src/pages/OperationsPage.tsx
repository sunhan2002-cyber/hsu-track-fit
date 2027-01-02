import { OperationsWorkspace } from "../operations/OperationsWorkspace";
import { OperatorPage } from "../operations/OperatorPage";

/** 운영 현황: 학생들의 로드맵과 사용 기록을 모아 센다. */
export const OperationsPage = () => <OperatorPage title="운영 현황">{() => <OperationsWorkspace />}</OperatorPage>;
