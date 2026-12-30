import { csvColumns } from "./csv";

/** Guidance only: school login stays on the official site; the importer still accepts CSV. */
export function HistoryImportGuide({onChooseFile,disabled}:{onChooseFile():void;disabled:boolean}) {
 return <div className="history-import-guide" aria-label="학교 이수내역 가져오기 안내">
  <div className="import-guide-intro"><div><h3>과목이 많다면, 파일로 한 번에 입력하세요</h3><p>지난 학기 이수내역과 이번 학기 수강신청 내역을 준비해 미리보기에서 확인하세요.</p></div>
   <div className="import-guide-actions"><a href="https://info.hansung.ac.kr/" target="_blank" rel="noopener noreferrer">종합정보시스템 열기 ↗</a><button type="button" disabled={disabled} onClick={onChooseFile}>준비한 CSV 올리기</button></div>
  </div>
  <ol className="import-guide-steps">
   <li><strong>학교에서 내역 확인</strong><p>새 창에서 학교 계정으로 로그인한 뒤 성적·이수내역 조회 기능에서 전체 학기 내역을 확인하세요. 이번 학기 신청 과목은 수강신청 내역도 확인하세요.</p></li>
   <li><strong>CSV 파일 준비</strong><p>학교 화면에서 엑셀·CSV 다운로드를 제공하면 파일을 받은 뒤, 아래 양식에 열을 맞춰 ‘CSV UTF-8’로 저장하세요. 제공하지 않으면 내역을 확인하며 양식을 채울 수 있습니다.</p></li>
   <li><strong>미리보기에서 확인</strong><p>파일을 골라 과목명·학기·학점·상태와 중복·오류 행을 확인하고, 가져올 행을 선택하세요. 이미 저장한 이력도 그대로 비교합니다.</p></li>
   <li><strong>확인하고 저장</strong><p>고른 행을 편집본에 넣은 뒤 변경 내용을 확인하고 저장하세요. 파일을 선택하는 것만으로 저장되지는 않습니다.</p></li>
  </ol>
  <details><summary>파일 형식과 상태 입력 방법</summary>
   <p>현재는 CSV만 지원합니다. 엑셀(.xlsx·.xls), PDF, 사진을 그대로 올리는 자동 변환은 아직 지원하지 않습니다. 학교 다운로드 파일도 열 이름을 먼저 맞춰주세요.</p>
   <p>필요한 열: <code>{Object.keys(csvColumns).join(", ")}</code></p>
   <ul><li>이미 이수한 과목: 상태를 ‘이수’로 입력합니다.</li><li>신청했거나 수강 중인 과목: ‘수강 중’으로 입력해 취득 학점과 구분합니다.</li><li>F 등 이수하지 못한 과목: ‘미이수’로 입력하며, 이수한 것으로 바꾸지 마세요.</li><li>이수구분이나 트랙을 모르면 해당 칸을 비워 두세요. 임의로 필수·선택을 판단하지 않습니다.</li><li>아래 양식 예시의 합성 과목 행은 지우고 본인 내역으로 바꿔주세요. 이름·학번 등 불필요한 정보는 제외해도 됩니다.</li></ul>
  </details>
  <p className="hint">바로가기는 학교 시스템의 시작 화면입니다. 내부 메뉴명과 다운로드 제공 여부는 학교 화면에 따라 다를 수 있습니다. 학교 로그인과 파일 다운로드는 새 창에서 직접 진행하며 자동 연동은 아닙니다.</p>
 </div>;
}
