import {
  BarChart,
  Bar,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  ResponsiveContainer,
} from "recharts";
import type { Ball, Match } from "./data";
export default function Chart({ m, balls }: { m: Match; balls: Ball[] }) {
  if (!balls.length)
    return <p className="empty">Waiting for the first delivery.</p>;
  const rows = Array.from(
    { length: Math.max(...balls.map((b) => b.over)) },
    (_, j) =>
      Object.fromEntries([
        ["over", j + 1],
        ...m.innings.map((i) => {
          const group = balls.filter(
            (b) => b.innings === i.number && b.over === j + 1,
          );
          return [
            i.team,
            group.length ? group.reduce((n, b) => n + b.runs, 0) : null,
          ];
        }),
      ]),
  );
  return (
    <>
      <ResponsiveContainer width="100%" height={250}>
        <BarChart data={rows}>
          <CartesianGrid vertical={false} stroke="#293445" />
          <XAxis dataKey="over" stroke="#b1bed0" />
          <YAxis width={32} stroke="#b1bed0" />
          <Tooltip
            cursor={{ fill: "#233346" }}
            contentStyle={{ background: "#101923" }}
            labelFormatter={(v) => "Over " + v}
          />
          {m.innings.map((i) => (
            <Bar
              key={i.team}
              dataKey={i.team}
              isAnimationActive={false}
              fill={i.number === 1 ? "#53edb0" : "#b69aff"}
              radius={[4, 4, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
      {m.innings.map((i) => (
        <details key={i.team}>
          <summary style={{ color: i.number === 1 ? "#53edb0" : "#b69aff" }}>
            {i.team} · over totals
          </summary>
          {rows.map(
            (r) =>
              r[i.team] != null && (
                <p key={r.over}>
                  Over {r.over} · {r[i.team]} runs
                </p>
              ),
          )}
        </details>
      ))}
    </>
  );
}
