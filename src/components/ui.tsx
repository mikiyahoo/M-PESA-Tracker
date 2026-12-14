import { STATUS, STATUS_KEYS, type StatusKey } from "@/lib/report";

export function Stack({ counts, height }: { counts: Record<StatusKey, number>; height?: number }) {
  const total = STATUS_KEYS.reduce((s, k) => s + counts[k], 0);
  return (
    <div className="stack" style={height ? { height } : undefined}>
      {total
        ? STATUS_KEYS.filter((k) => counts[k]).map((k) => (
            <i key={k} style={{ width: `${(counts[k] / total) * 100}%`, background: STATUS[k][1] }} title={`${STATUS[k][0]}: ${counts[k]}`} />
          ))
        : null}
    </div>
  );
}

export function Legend({ keys = STATUS_KEYS, counts }: { keys?: StatusKey[]; counts?: Record<StatusKey, number> }) {
  return (
    <div className="legend">
      {keys.map((k) => (
        <span key={k}>
          <i style={{ background: STATUS[k][1] }} />
          {STATUS[k][0]}
          {counts ? ` ${counts[k]}` : ""}
        </span>
      ))}
    </div>
  );
}

export function Kpi({ value, label, warn }: { value: React.ReactNode; label: string; warn?: boolean }) {
  return (
    <div className={"kpi" + (warn ? " warn" : "")}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
