import { useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Crown, RefreshCw, TriangleAlert, UsersRound } from "lucide-react";
import { seasonSummary } from "./points.js";
import "./season.css";

const format = value => value == null ? "—" : String(value).replace("-", "−");
const signed = value => value > 0 ? "+" + value : format(value);
const cost = hit => hit == null ? "—" : format(-hit);
const chips = { bb: "Bench Boost", tc: "Triple Captain" };

function Difference({ value }) {
  return <b className="difference" data-sign={Math.sign(value)}>{signed(value)}</b>;
}

function Totals({ data, onOpen }) {
  const { rows, included, excluded, provisional, paired, total, confirmed, gain, hits, difference } = data;
  const status = provisional.length ? "Provisional" : !included.length ? "No scores yet"
    : excluded.length ? "Final weeks only" : "Final";
  const reasons = Map.groupBy(excluded, row => row.state);
  return (
    <>
      <section className="season-score" aria-label="Season totals">
        <div className="score-top">
          <div><h1>Season points</h1><strong>{format(total)}</strong></div>
          <div className="addition">
            <b data-live={provisional.length || undefined}>{status}</b>
            <div>
              <span>{format(confirmed)} confirmed</span>
              {provisional.map(row => (
                <button key={row.gw} onClick={() => onOpen(row.gw)}>
                  {signed(row.net)} in GW{row.gw}
                </button>
              ))}
            </div>
          </div>
        </div>
        <dl>
          <div><dt>Chip gain</dt><dd>{signed(gain)}</dd></div>
          <div><dt>Hits</dt><dd>{cost(hits)}</dd></div>
          <div><dt>vs FPL average</dt><dd>{signed(difference)}</dd></div>
        </dl>
      </section>
      <div className="coverage" data-warning={!!excluded.length}>
        {excluded.length ? <>
          <TriangleAlert aria-hidden="true" />
          <div>
            <b>Incomplete total · {included.length} of {rows.length} weeks counted</b>
            <p>Excluded {Array.from(reasons, ([reason, group], i) => {
              const last = group.at(-1).gw;
              const consecutive = last - group[0].gw + 1 === group.length;
              return <span key={reason}>
                {i > 0 && " · "}
                {group.length === 1 ? <button onClick={() => onOpen(last)}>GW{last}</button>
                  : consecutive ? `GW${group[0].gw}–${last}` : `${group.length} weeks`}
                {" ("}{reason === "Incomplete" ? "missing scores" : reason.toLowerCase()}{")"}
              </span>;
            })}</p>
          </div>
        </> : <b>All {rows.length} gameweeks counted.</b>}
      </div>
      {paired.length !== included.length && (
        <p className="rule-note">FPL average available for {paired.length} of {included.length} counted weeks.</p>
      )}
    </>
  );
}

function Chart({ rows, active, select, onOpen }) {
  const box = useRef(null);
  const [width, setWidth] = useState(500);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const selected = rows.find(row => row.gw === active);
  const values = rows.flatMap(row => [row.net, row.average]).filter(n => n != null);
  const low = Math.min(0, Math.floor(Math.min(...values) / 20) * 20);
  const high = Math.max(100, Math.ceil(Math.max(...values) / 20) * 20);
  const step = Math.ceil((high - low) / 100) * 20;
  const height = width < 440 ? 178 : 258;
  const left = Math.max(34, String(low).length * 8 + 14);
  const stride = (width - left - 20) / Math.max(1, rows.length - 1);
  const x = gw => rows.length === 1 ? width / 2 : left + (gw - 1) * stride;
  const y = n => 12 + (high - n) * height / (high - low);
  const ticks = Array.from({ length: Math.floor((high - low) / step) + 1 }, (_, i) => low + i * step);
  const interval = Math.ceil(24 / Math.max(1, stride));

  return (
    <section className="performance" aria-label="Weekly performance">
      <h2>Weekly performance</h2>
      <div className="legend"><span>Net points</span><span>FPL average</span></div>
      <div className="plot" ref={box}>
        <svg width="100%" height={height + 46} aria-hidden="true">
          {ticks.map(n => (
            <g key={n}>
              <text x={left - 11} y={y(n) + 4} textAnchor="end">{n}</text>
              <line x1={left - 3} y1={y(n)} x2={width - 8} y2={y(n)} stroke={n === 0 ? "#abb8cc" : "#dfe5ed"} />
            </g>
          ))}
          <line x1={x(active)} y1="5" x2={x(active)} y2={height + 13} stroke="#9baac0" strokeDasharray="3 3" />
          {["average", "net"].map(key => (
            <g key={key} className={key}>
              {rows.map((row, i) => row[key] != null && rows[i - 1]?.[key] != null && (
                <line key={row.gw} x1={x(row.gw - 1)} x2={x(row.gw)} y1={y(rows[i - 1][key])} y2={y(row[key])}
                  stroke="currentColor" strokeLinecap="round" strokeWidth={key === "net" ? 2.6 : 2}
                  strokeDasharray={key === "average" ? "5 5" : row.state === "Provisional" ? "3 5" : undefined} />
              ))}
              {rows.map(row => {
                if (row[key] == null) return null;
                const open = key === "net" && row.state === "Provisional";
                return <circle key={row.gw} cx={x(row.gw)} cy={y(row[key])}
                  r={row.gw === active ? 5 : key === "net" ? 3.7 : 2.6}
                  fill={open ? "white" : "currentColor"} stroke={open ? "currentColor" : "white"}
                  strokeWidth={key === "net" ? 1.8 : 1} />;
              })}
            </g>
          ))}
          <text x={left - 11} y={height + 35} textAnchor="end">GW</text>
          {rows.map(row => (rows.length - row.gw) % interval === 0 && (
            <text key={row.gw} textAnchor="middle" x={x(row.gw)} y={height + 35}
              className={row.net == null ? "gap" : active === row.gw ? "current" : ""}>{row.gw}</text>
          ))}
        </svg>
        {rows.map(row => (
          <button key={row.gw} className="target" onClick={() => onOpen(row.gw)}
            aria-label={`Open GW${row.gw} · ${row.state} · Net ${format(row.net)} · FPL average ${format(row.average)}`}
            style={{ left: Math.max(0, x(row.gw) - stride / 2), right: Math.max(0, width - x(row.gw) - stride / 2) }}
            onMouseEnter={() => select(row.gw)} onFocus={() => select(row.gw)} />
        ))}
      </div>
      <button className="reading" onClick={() => onOpen(active)}>
        <b>GW{active}</b><span>{selected.state}</span>
        <strong>{format(selected.net)} <small>vs</small> {format(selected.average)}</strong>
        <Difference value={selected.diff} /><ChevronRight />
      </button>
      <p className="rule-note">Net points include chips and deduct hits once. We compare only weeks with both scores.</p>
    </section>
  );
}

function History({ rows, active, select, onOpen, refresh, loading }) {
  return (
    <section className="season-history">
      <div className="history-title">
        <h2>Gameweek history</h2>
        <button onClick={refresh} disabled={loading} aria-label="Refresh season" title="Refresh season">
          <RefreshCw /> {loading ? "Updating…" : "Refresh"}
        </button>
      </div>
      <table aria-label="Gameweek history">
        <thead>
          <tr><th>GW</th><th>Net pts</th><th title="FPL average">FPL avg</th><th>Diff</th><th>Hits</th><th>Chip</th><th /></tr>
        </thead>
        <tbody>
          {rows.toReversed().map(row => {
            const { gw, state, net, average, diff, hit, chip } = row;
            const Icon = chip === "bb" ? UsersRound : Crown;
            return (
              <tr key={gw} data-state={state} data-active={active === gw || undefined}
                onMouseEnter={() => select(gw)} onFocus={() => select(gw)} title={chips[chip]}>
                <th scope="row">
                  <button onClick={() => onOpen(gw)} aria-label={`Open Gameweek ${gw}, ${state}`}>
                    {gw}<span>{state}</span>
                  </button>
                </th>
                <td><strong>{format(net)}</strong></td><td>{format(average)}</td>
                <td><Difference value={diff} /></td><td className={hit ? "charged" : ""}>{cost(hit)}</td>
                <td>{chip ? <span className="played" aria-label={chips[chip]}><Icon />{chip.toUpperCase()}</span> : "—"}</td>
                <td><ChevronRight aria-hidden="true" /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export default function SeasonPoints({ data, error, loading, refresh, onOpen }) {
  const [selected, select] = useState(null);
  if (!data?.weeks.length) {
    return <div className="lineup-context">
      <p role="status">{error || (loading ? "Loading season points…" : "No gameweek has locked yet.")}</p>
      <button onClick={refresh} disabled={loading}>Refresh season</button>
    </div>;
  }
  const summary = seasonSummary(data.weeks);
  const { rows } = summary;
  const active = selected && selected <= rows.length ? selected : rows.at(-1).gw;
  return (
    <>
      {error && <p role="alert">{error} Showing the last loaded scores.</p>}
      <div className="season-view">
        <div className="overview">
          <Totals data={summary} onOpen={onOpen} />
          <Chart {...{ rows, active, select, onOpen }} />
        </div>
        <History {...{ rows, active, select, onOpen, refresh, loading }} />
      </div>
    </>
  );
}
