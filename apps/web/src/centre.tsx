import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Activity, ChevronRight, Sparkles } from "lucide-react";
import { api, type Ball, type Match, type Innings, type Summary } from "./data";
import { Crest, Stadium } from "./art";
import { History, Retry } from "./widgets";
const Chart = lazy(() => import("./chart"));
const rate = (n: number | null) => n?.toFixed(2) ?? "—";
function Chip({ play }: { play: string | number }) {
  return <span className={"chip p" + play}>{play}</span>;
}
export function Score({
  m,
  balls,
  live,
}: {
  m: Match;
  balls: Ball[];
  live: boolean;
}) {
  const i = m.innings.at(-1)!;
  const last = balls.at(-1);
  const current = balls.filter(
    (b) => b.innings === i.number && b.over === last?.over,
  );
  const runs = current.reduce((n, b) => n + b.runs, 0);
  const win =
    m.result === "tie"
      ? "Match tied"
      : m.teams[m.result === "home" ? 0 : 1]?.name + " won";
  return (
    <section className="score" aria-label="Match score">
      <div className="scene">
        <Stadium />
        <div className="veil" />
        <div className="eyebrow">
          <span className={"pulse " + (live ? "on" : "")}>
            {m.result ? "Final" : live ? "Live" : "Paused"}
          </span>{" "}
          T20 <span>•</span> Match {m.cycle} <span>•</span>{" "}
          {i.number === 1 ? "1st" : "2nd"} innings
        </div>
        <h1 className="sr-only">
          {m.teams.map((t) => t.name).join(" versus ")}
        </h1>
        <div className="teams" aria-live="polite" aria-atomic="true">
          {m.teams.map((team, k) => {
            const inn = m.innings[k];
            return (
              <div
                className={"team " + (inn === i ? "batting" : "")}
                key={team.name}
              >
                <Crest away={!!k} />
                <strong>{team.name}</strong>
                {inn ? (
                  <div className="total">
                    <motion.b
                      key={inn.runs}
                      initial={{ opacity: 0.68 }}
                      animate={{ opacity: 1 }}
                    >
                      {inn.runs}/{inn.wickets}
                    </motion.b>
                    <span>({inn.overs} ov)</span>
                  </div>
                ) : (
                  <span className="wait">Yet to bat</span>
                )}
              </div>
            );
          })}
        </div>
        <div className="situation">
          {m.result
            ? win
            : i.target
              ? i.team +
                " need " +
                (i.target - i.runs) +
                " from " +
                i.ballsRemaining +
                " balls"
              : i.team + " batting first"}
          {i.freeHit && " · Free hit"}
        </div>
      </div>
      <div className="stats">
        <span>
          CRR <b>{rate(i.currentRunRate)}</b>
        </span>
        {i.target && (
          <>
            <span>
              Target <b>{i.target}</b>
            </span>
            <span>
              RRR <b>{rate(i.requiredRunRate)}</b>
            </span>
          </>
        )}
        <div className="over">
          <span>Over {current.length ? last?.over : 1}</span>
          {current.map((b) => (
            <Chip key={b.seq} play={b.play} />
          ))}
          {Array.from(
            { length: 6 - current.filter((b) => b.legal).length },
            (_, k) => (
              <span className="pending" key={k} />
            ),
          )}
          <b>
            {runs} run{runs !== 1 ? "s" : ""}
          </b>
        </div>
      </div>
    </section>
  );
}
function Tables({ i, short = false }: { i: Innings; short?: boolean }) {
  const active = i.batting.filter((b) =>
    ["not_out", "striker"].includes(b.status),
  );
  const bat = short ? active : i.batting;
  return (
    <>
      <table aria-label={i.team + " batting"}>
        <thead>
          <tr>
            <th>Batter</th>
            <th>R</th>
            <th>B</th>
            <th>4s</th>
            <th>6s</th>
            <th>SR</th>
          </tr>
        </thead>
        <tbody>
          {bat.map((b) => (
            <tr key={b.name}>
              <th>
                {b.name}
                {b.status === "striker" && (
                  <span className="accent" aria-label="on strike">
                    {" "}
                    *
                  </span>
                )}
                {!short && <small>{b.status.replaceAll("_", " ")}</small>}
              </th>
              {b.status === "yet_to_bat" ? (
                <td colSpan={5}>—</td>
              ) : (
                <>
                  <td>{b.runs}</td>
                  <td>{b.balls}</td>
                  <td>{b.fours}</td>
                  <td>{b.sixes}</td>
                  <td>{rate(b.strikeRate)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!short && (
        <p className="extra">
          Extras ·{" "}
          {Object.entries(i.extras)
            .map(([key, v]) => key + " " + v)
            .join("  ·  ")}
        </p>
      )}
      <table aria-label={i.team + " opposing bowlers"}>
        <thead>
          <tr>
            <th>Bowler</th>
            <th>O</th>
            <th>R</th>
            <th>W</th>
            <th>Econ</th>
          </tr>
        </thead>
        <tbody>
          {i.bowling
            .filter((b) => !short || b.current)
            .map((b) => (
              <tr key={b.name}>
                <th>
                  {b.name}
                  {b.current && <span className="accent"> *</span>}
                </th>
                <td>{b.overs}</td>
                <td>{b.runs}</td>
                <td>{b.wickets}</td>
                <td>{rate(b.economy)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </>
  );
}
export function Recaps({ m }: { m: Match }) {
  const q = useQuery({
    queryKey: ["summary", m.cycle],
    queryFn: () => api<{ summaries: Summary[] }>("summaries?cycle=" + m.cycle),
    refetchInterval: 20000,
  });
  if (q.isError) return <Retry retry={q.refetch} />;
  return q.data?.summaries.map((s) => (
    <section className="panel pad recap" key={s.innings}>
      <h2>
        <Sparkles />
        {m.innings[s.innings - 1]?.team} recap
      </h2>
      <small>{s.source === "ai" ? "AI style" : "Fallback"} highlights</small>
      <ol>
        {s.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ol>
    </section>
  ));
}
export function Centre({
  m,
  balls,
  page,
}: {
  m: Match;
  balls: Ball[];
  page: string;
}) {
  const i = m.innings.at(-1)!;
  if (page === "scorecard")
    return (
      <section className="panel">
        <h2 className="pad">Full scorecard</h2>
        {m.innings.map((n) => (
          <details key={n.team} open>
            <summary>
              {n.team} · {n.runs}/{n.wickets} ({n.overs})
            </summary>
            <Tables i={n} />
          </details>
        ))}
      </section>
    );
  if (page === "insights")
    return (
      <section className="panel pad">
        <h2>
          <Activity />
          Runs per over
        </h2>
        <Suspense fallback={<p>Loading chart…</p>}>
          <Chart m={m} balls={balls} />
        </Suspense>
      </section>
    );
  return (
    <>
      {!m.result && (
        <section className="panel">
          <div className="row">
            <h2>At the crease</h2>
            <Link className="small" to="/scorecard">
              Full scorecard <ChevronRight />
            </Link>
          </div>
          <Tables i={i} short />
        </section>
      )}
      <section className="panel">
        <History
          title="Commentary"
          items={[...balls].reverse()}
          id={(b) => String(b.seq)}
          render={(b) => (
            <>
              <span className="stamp">
                {b.over - 1}.
                {b.legalBalls - (b.over - 1) * 6 + (b.legal ? 0 : 1)}
              </span>
              <Chip play={b.play} />
              <div>
                <strong>
                  {b.bowler.name} to {b.batter.name}
                </strong>
                <p>{b.commentary ?? "Commentary pending…"}</p>
                <small>
                  Innings {b.innings} ·{" "}
                  {b.legal
                    ? b.play === "W"
                      ? "Wicket"
                      : b.play === 4 || b.play === 6
                        ? "Boundary"
                        : b.runs + " runs"
                    : b.play === "Wd"
                      ? "Wide"
                      : "No-ball"}
                  {b.commentarySource
                    ? " · " +
                      (b.commentarySource === "ai" ? "AI commentary" : "Fallback")
                    : ""}
                </small>
              </div>
            </>
          )}
        />
      </section>
    </>
  );
}
