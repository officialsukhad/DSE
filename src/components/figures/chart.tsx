import table from "../learning/table.module.css";
import styles from "./figures.module.css";

export type ChartPoint = {
  id: string;
  label: string;
  /** Null when there is too little. It is left out of the drawing, and the table says so. */
  value: number | null;
  /** The value in words, or why there is none. */
  shown: string;
};

type ChartProps = {
  kind: "bar" | "line";
  title: string;
  /** Names of the two columns. */
  columns: readonly [string, string];
  points: readonly ChartPoint[];
  /** The top of the scale, such as 100 for a percentage. The highest value without it. */
  highest?: number;
};

const width = 320;
const height = 140;
const edge = 8;

/** One series, from zero. The drawing is an extra for the eye. The table beside it has every number, for everyone. */
export function Chart({ kind, title, columns, points, highest }: ChartProps) {
  const known = points.flatMap(({ value }) => (value === null ? [] : [value]));
  const top = highest ?? Math.max(1, ...known);
  const step = (width - 2 * edge) / Math.max(1, points.length);
  const x = (index: number) => edge + step * (index + 0.5);
  const y = (value: number) => height - edge - (value / top) * (height - 2 * edge);
  /** The line stops at a gap and goes on after it. */
  const line = points.map(({ value }, index) => (value === null ? "" : `${index > 0 && points[index - 1]!.value !== null ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`)).join("");
  const barWidth = Math.min(28, Math.max(2, step - 2));
  return (
    <figure className={styles.chart}>
      <figcaption>{title}</figcaption>
      <div className={styles.both}>
        {known.length > 0 && (
          <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className={styles.drawing}>
            <path d={`M${edge} ${height - edge}H${width - edge}`} className={styles.axis} />
            {kind === "line" && <path d={line} className={styles.line} />}
            {points.map(({ id, label, value, shown }, index) =>
              value === null ? null : kind === "line" ? (
                <circle key={id} cx={x(index)} cy={y(value)} r={4} className={styles.dot}>
                  <title>{`${label}: ${shown}`}</title>
                </circle>
              ) : (
                <path key={id} d={bar(x(index) - barWidth / 2, y(value), barWidth, height - edge)} className={styles.bar}>
                  <title>{`${label}: ${shown}`}</title>
                </path>
              ),
            )}
          </svg>
        )}
        <div className={table.scroll} role="region" aria-label={title} tabIndex={0}>
          <table className={table.table}>
            <thead>
              <tr>
                <th scope="col">{columns[0]}</th>
                <th scope="col">{columns[1]}</th>
              </tr>
            </thead>
            <tbody>
              {points.map(({ id, label, shown }) => (
                <tr key={id}>
                  <th scope="row">{label}</th>
                  <td>{shown}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </figure>
  );
}

/** Round at the top, flat on the line. A value of zero is a thin line. */
function bar(left: number, topAt: number, size: number, bottom: number) {
  const from = Math.min(topAt, bottom - 1);
  const round = Math.min(4, size / 2, bottom - from);
  return `M${left} ${bottom}V${from + round}Q${left} ${from} ${left + round} ${from}H${left + size - round}Q${left + size} ${from} ${left + size} ${from + round}V${bottom}Z`;
}
