/** 막대 한 줄. values는 parts와 같은 차례다. */
export type BarRow = { name: string; values: readonly number[]; total: string; detail?: string };

/** 줄마다 이름, 막대, 값을 적는 가로 막대. 색은 거들 뿐이고 이름과 값은 글로 읽힌다. */
export function Bars({ label, rows, parts = [] }: { label: string; rows: readonly BarRow[]; parts?: readonly { key: string; name: string }[] }) {
  const sums = rows.map(({ values }) => values.reduce((sum, value) => sum + value, 0));
  const most = Math.max(...sums);
  const used = parts.filter((_, index) => rows.some(({ values }) => values[index]! > 0));
  return (
    <div className="bars">
      <h3>{label}</h3>
      {used.length > 1 && (
        <ul className="bar-legend" aria-hidden="true">
          {used.map(({ key, name }) => (
            <li key={key}>
              <i data-part={key} />
              {name}
            </li>
          ))}
        </ul>
      )}
      <ol aria-label={label}>
        {rows.map(({ name, values, total, detail }, index) => (
          <li key={name} title={detail}>
            <span>{name}</span>
            <span className="bar" aria-hidden="true">
              {values.map((value, part) => value > 0 && <i key={part} data-part={parts[part]?.key} style={{ flexGrow: value }} />)}
              {sums[index]! < most && <i data-part="rest" style={{ flexGrow: most - sums[index]! }} />}
            </span>
            <b>{total}</b>
            {detail && <span className="sr-only">{detail}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
