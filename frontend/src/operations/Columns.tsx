import { useState } from "react";

/** 막대 한 묶음. values는 parts와 같은 차례이고, tick은 아래에 적는 짧은 이름(없으면 빈칸)이다. */
export type ColumnRow = { name: string; tick: string; values: readonly number[] };
type Part = { key: string; name: string };

/** 눈금 두 개에서 넷으로 떨어지는 값들. 아래부터 차례로 온다. */
export function ticksFor(most: number): number[] {
  const top = Math.max(most, 1);
  const size = 10 ** Math.floor(Math.log10(top));
  const step = Math.max(1, [0.5, 1, 2, 5].map((times) => times * size).find((value) => top / value <= 4)!);
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, index) => index * step);
}

/**
 * 날짜 차례로 세우는 막대. 가리키거나 누른 때의 값을 위에 적고, 아무것도 고르지 않으면 가장 많았던 때를 적는다.
 * 그림은 화면낭독기에 읽히지 않고, 모든 값은 아래의 표에 있다.
 */
export function Columns({ label, when, parts, rows }: { label: string; when: string; parts: readonly Part[]; rows: readonly ColumnRow[] }) {
  const [picked, setPicked] = useState<number | null>(null);
  const sums = rows.map(({ values }) => values.reduce((sum, value) => sum + value, 0));
  const ticks = ticksFor(Math.max(...rows.flatMap(({ values }) => values)));
  const top = ticks.at(-1)!;
  const shown = rows[picked ?? sums.indexOf(Math.max(...sums))]!;
  return (
    <div className="columns">
      <h3>{label}</h3>
      {parts.length > 1 && (
        <ul className="bar-legend" aria-hidden="true">
          {parts.map(({ key, name }) => (
            <li key={key}>
              <i data-part={key} />
              {name}
            </li>
          ))}
        </ul>
      )}
      {/* 값의 길이가 달라져도 아래 그림이 움직이지 않게 늘 두 줄로 적는다. */}
      <p className="sub" data-testid="picked">
        {picked === null && "가장 많았던 때는 "}
        <b>{shown.name}</b>
        <br />
        {parts.map(({ name }, index) => `${name} ${shown.values[index]!.toLocaleString("ko-KR")}명`).join(", ")}
      </p>
      <div className="plot" aria-hidden="true">
        <ol className="ticks">
          {ticks.map((tick) => (
            <li key={tick}>{tick.toLocaleString("ko-KR")}</li>
          ))}
        </ol>
        {/* 손가락으로 누르면 떼는 순간 벗어난 것으로 세므로, 누른 묶음은 click에서 다시 고른다. */}
        <ol className="cols" style={{ backgroundSize: `100% ${100 / (ticks.length - 1)}%` }} onPointerLeave={() => setPicked(null)}>
          {rows.map(({ name, tick, values }, index) => (
            <li key={name} data-picked={index === picked || undefined} onPointerEnter={() => setPicked(index)} onClick={() => setPicked(index)}>
              {values.map((value, part) => (
                <i key={parts[part]!.key} data-part={parts[part]!.key} style={{ height: `${(value / top) * 100}%` }} />
              ))}
              {tick && <span>{tick}</span>}
            </li>
          ))}
        </ol>
      </div>
      <details>
        <summary>표로 보기</summary>
        <table className="data-table">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              <th scope="col">{when}</th>
              {parts.map(({ key, name }) => (
                <th key={key} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, values }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {values.map((value, part) => (
                  <td key={parts[part]!.key}>{value.toLocaleString("ko-KR")}명</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
