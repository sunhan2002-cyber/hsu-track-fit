import type { ReactNode } from "react";

/** label은 좁은 화면에서 칸마다 적는 안의 이름이다. */
export type CompareColumn<T> = { id: string; label: string; head: ReactNode; value: T };
export type CompareRow<T> = [label: string, cell: (value: T) => ReactNode];

/** 여러 안을 항목마다 나란히 놓는 표. 나란히 들어가지 않는 폭에서는 항목마다 안을 아래로 쌓는다. */
export function CompareTable<T>({ columns, rows, testId }: { columns: readonly CompareColumn<T>[]; rows: readonly CompareRow<T>[]; testId: string }) {
  return (
    <div className="compare-table">
      <table data-testid={testId}>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">항목</span>
            </th>
            {columns.map(({ id, head }) => (
              <th key={id} scope="col">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([row, cell]) => (
            <tr key={row}>
              <th scope="row">{row}</th>
              {columns.map(({ id, label, value }) => (
                <td key={id} data-column={id} data-label={label}>
                  <div>{cell(value)}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
