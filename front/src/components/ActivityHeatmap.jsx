import { useMemo } from "preact/hooks";
import { WEEKDAYS, formatPct } from "../lib/format";

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

function toKey(date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Calendrier d'activite sur un an (facon rewind.lol / GitHub). */
export function ActivityHeatmap({ activity }) {
  const { weeks, monthLabels, max, totals } = useMemo(() => {
    const byDay = new Map((activity?.days || []).map((day) => [day.date, day]));
    const end = activity?.end ? new Date(`${activity.end}T12:00:00`) : new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - 52 * 7);
    // aligne sur un lundi
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));

    const weekList = [];
    const labels = [];
    let maxGames = 0;
    let activeDays = 0;
    let games = 0;
    const cursor = new Date(start);
    let lastMonth = -1;
    while (cursor <= end) {
      const week = [];
      for (let day = 0; day < 7; day += 1) {
        const key = toKey(cursor);
        const entry = byDay.get(key);
        if (entry) {
          maxGames = Math.max(maxGames, entry.games);
          activeDays += 1;
          games += entry.games;
        }
        week.push(cursor <= end ? { key, entry } : null);
        if (day === 0 && cursor.getMonth() !== lastMonth) {
          labels.push({ index: weekList.length, label: MONTHS[cursor.getMonth()] });
          lastMonth = cursor.getMonth();
        }
        cursor.setDate(cursor.getDate() + 1);
      }
      weekList.push(week);
    }
    return { weeks: weekList, monthLabels: labels, max: maxGames, totals: { activeDays, games } };
  }, [activity]);

  function level(entry) {
    if (!entry) return 0;
    const ratio = entry.games / Math.max(1, max);
    if (ratio > 0.75) return 4;
    if (ratio > 0.5) return 3;
    if (ratio > 0.25) return 2;
    return 1;
  }

  return (
    <div className="heatmap">
      <div className="heatmap-scroll">
        <div className="heatmap-months" style={{ gridTemplateColumns: `repeat(${weeks.length}, 12px)` }}>
          {monthLabels.map((month) => (
            <span key={`${month.index}-${month.label}`} style={{ gridColumnStart: month.index + 1 }}>
              {month.label}
            </span>
          ))}
        </div>
        <div className="heatmap-body">
          <div className="heatmap-days">
            {WEEKDAYS.map((day, index) => (
              <span key={day}>{index % 2 === 0 ? day : ""}</span>
            ))}
          </div>
          <div className="heatmap-grid" style={{ gridTemplateColumns: `repeat(${weeks.length}, 12px)` }}>
            {weeks.map((week, weekIndex) =>
              week.map((cell, dayIndex) =>
                cell ? (
                  <span
                    key={cell.key}
                    className={`heat-cell heat-${level(cell.entry)} ${cell.entry && cell.entry.wins / cell.entry.games < 0.5 ? "heat-loss" : ""}`}
                    style={{ gridColumn: weekIndex + 1, gridRow: dayIndex + 1 }}
                    title={
                      cell.entry
                        ? `${cell.key} — ${cell.entry.games} partie(s), ${formatPct((cell.entry.wins / cell.entry.games) * 100, 0)} de victoires, ${cell.entry.minutes} min`
                        : `${cell.key} — aucune partie`
                    }
                  />
                ) : null,
              ),
            )}
          </div>
        </div>
      </div>
      <div className="heatmap-legend">
        <span>
          {totals.games} parties sur {totals.activeDays} jours actifs
        </span>
        <span className="heatmap-scale">
          Moins
          {[0, 1, 2, 3, 4].map((value) => (
            <span key={value} className={`heat-cell heat-${value}`} />
          ))}
          Plus
          <span className="heat-cell heat-2 heat-loss" style={{ marginLeft: 10 }} /> journée négative
        </span>
      </div>
    </div>
  );
}

/** Histogramme parties + winrate (heures ou jours de la semaine). */
export function BucketBars({ buckets, labelFor }) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.games));
  return (
    <div className="bucket-bars">
      {buckets.map((bucket, index) => {
        const height = (bucket.games / max) * 100;
        const tone = bucket.winrate === null ? "none" : bucket.winrate >= 52 ? "good" : bucket.winrate >= 48 ? "ok" : "bad";
        return (
          <div
            key={index}
            className="bucket"
            title={`${labelFor(bucket, index)} : ${bucket.games} parties${bucket.winrate !== null ? `, ${bucket.winrate}% WR` : ""}`}
          >
            <div className="bucket-bar-area">
              <div className={`bucket-bar bucket-${tone}`} style={{ height: `${Math.max(bucket.games ? 4 : 0, height)}%` }} />
            </div>
            <span className="bucket-label">{labelFor(bucket, index)}</span>
          </div>
        );
      })}
    </div>
  );
}
