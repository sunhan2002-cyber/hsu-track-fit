import { csvColumns } from "./csv";

/** Guidance only: school login stays on the official site; academic files are previewed before saving. */
export function HistoryImportGuide({onChooseFile,disabled}:{onChooseFile():void;disabled:boolean}) {
 return <div className="history-import-guide" aria-label="학교 이수내역 가져오기 안내">
  <div className="import-guide-intro"><div><h3>과목이 많다면, 파일로 한 번에 입력하세요</h3><p>지난 학기 이수내역과 이번 학기 수강신청 내역을 준비해 미리보기에서 확인하세요.</p></div>
   <div className="import-guide-actions"><a href="https://info.hansung.ac.kr/" target="_blank" rel="noopener noreferrer">종합정보시스템 열기 ↗</a><button type="button" disabled={disabled} onClick={onChooseFile}>엑셀·PDF 올리기</button></div>
  </div>
  <details><summary>파일로 가져오는 순서</summary><ol className="import-guide-steps">
   <li><strong>학교에서 내역 확인</strong><p>새 창에서 학교 계정으로 로그인한 뒤 성적조회(누적)에서 전체 학기 내역을 확인하세요. 이번 학기 신청 과목은 수강신청 내역도 확인하세요.</p></li>
   <li><strong>엑셀 또는 PDF 준비</strong><p>학교에서 받은 엑셀은 변환 없이 올리세요. 성적조회(누적) 화면에서 인쇄 → ‘PDF로 저장’ → 용지 A4·방향 ‘가로’를 선택하세요. 세로 인쇄에서는 교과코드 열이 숨겨질 수 있습니다. 미리보기에서 모든 학기와 교과코드 열이 보이는지 확인한 뒤 저장하세요.</p></li>
   <li><strong>미리보기에서 확인</strong><p>파일을 골라 과목명·학기·학점·상태와 중복·오류 행을 확인하고, 가져올 행을 선택하세요. 이미 저장한 이력도 그대로 비교합니다.</p></li>
   <li><strong>확인하고 저장</strong><p>고른 행을 편집본에 넣은 뒤 변경 내용을 확인하고 저장하세요. 파일을 선택하는 것만으로 저장되지는 않습니다.</p></li>
  </ol></details>
  <details><summary>파일 형식과 상태 입력 방법</summary>
   <p>엑셀(.xlsx·.xls)과 글자를 선택할 수 있는 PDF를 지원합니다. 사진·스캔 PDF, 암호 파일은 읽지 않습니다. PDF는 20페이지·10MB까지, 엑셀은 10MB까지입니다. 표에 없는 학기·상태는 미리보기에서 확인해 입력하세요.</p>
   <p>CSV로 올리는 경우 필요한 열: <code>{Object.keys(csvColumns).join(", ")}</code></p>
   <ul><li>계절학기는 하계 YYYY-S, 동계 YYYY-W로 표시하며 정규학기와 별도로 저장합니다.</li><li>이미 이수한 과목: 상태를 ‘이수’로 입력합니다.</li><li>신청했거나 수강 중인 과목: ‘수강 중’으로 입력해 취득 학점과 구분합니다.</li><li>F 등 이수하지 못한 과목: ‘미이수’로 입력하며, 이수한 것으로 바꾸지 마세요.</li><li>이수구분이나 트랙을 모르면 해당 칸을 비워 두세요. 임의로 필수·선택을 판단하지 않습니다.</li><li>아래 양식 예시의 합성 과목 행은 지우고 본인 내역으로 바꿔주세요. 이름·학번 등 불필요한 정보는 제외해도 됩니다.</li></ul>
  </details>
  <p className="hint">파일로 가져오는 경우 학교 로그인과 PDF 저장은 공식 사이트에서 진행합니다. 위의 학교 자료 조회에서는 비밀번호를 이번 조회에만 사용하며 저장하지 않습니다. 파일 원본과 이름·학번은 이력 DB에 저장하지 않으며 AI에도 전송하지 않습니다.</p>
 </div>;
}
