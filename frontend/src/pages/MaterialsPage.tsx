import { MaterialsWorkspace } from "../materials/MaterialsWorkspace";
import { OperatorPage } from "../operations/OperatorPage";

/** 자료 올리기: 센터가 추천·졸업생 로드맵과 학기 과목 목록을 올린다. */
export const MaterialsPage = () => <OperatorPage title="자료 올리기">{(student) => <MaterialsWorkspace student={student} />}</OperatorPage>;
