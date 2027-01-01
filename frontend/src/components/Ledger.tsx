/** 학기와 학점, 그 학기의 과목을 한 줄씩. 종이에 옮기는 자료가 함께 쓴다. */
export function Ledger({ rows, testId }: { rows: readonly { term: string; credits: string; text: string }[]; testId: string }) {
  return (
    <table className="data-table consult-ledger" data-testid={testId}>
      <tbody>
        {rows.map(({ term, credits, text }) => (
          <tr key={term}>
            <th scope="row">
              {term} <span>{credits}</span>
            </th>
            <td>{text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
