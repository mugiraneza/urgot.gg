import { compareValues, formatMetric, winrateTone } from "../lib/format";

export function Card({ title, eyebrow, actions, children, className = "", flush = false }) {
  return (
    <section className={`card ${flush ? "card-flush" : ""} ${className}`}>
      {title || eyebrow || actions ? (
        <header className="card-head">
          <div>
            {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
            {title ? <h3>{title}</h3> : null}
          </div>
          {actions ? <div className="card-actions">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function ChampIcon({ name, url, size = 32, title }) {
  const src = url || (name ? `/api/assets/champions/champions/${name}.png` : null);
  if (!src) return <span className="champ-icon champ-icon-empty" style={{ width: size, height: size }} />;
  return (
    <img
      className="champ-icon"
      src={src}
      alt={name || ""}
      title={title || name}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
    />
  );
}

export function Winrate({ value, games, digits = 1 }) {
  if (value === null || value === undefined) return <span className="muted">—</span>;
  return <span className={`wr wr-${winrateTone(value, games)}`}>{value.toFixed(digits)}%</span>;
}

/** Barre victoires / defaites facon leagueofgraphs. */
export function WinLossBar({ wins = 0, losses = 0, compact = false }) {
  const total = wins + losses;
  const pct = total ? (wins / total) * 100 : 0;
  return (
    <div className={`wl-bar ${compact ? "wl-bar-compact" : ""}`} title={`${wins}V ${losses}D`}>
      <div className="wl-win" style={{ width: `${pct}%` }}>
        {!compact && wins ? `${wins}V` : ""}
      </div>
      <div className="wl-loss" style={{ width: `${100 - pct}%` }}>
        {!compact && losses ? `${losses}D` : ""}
      </div>
    </div>
  );
}

/** Ecart avec une reference (fleche + valeur), colore selon que c'est mieux ou pire. */
export function Delta({ value, reference, better = "high", format = "dec1", asPercent = false }) {
  const comparison = compareValues(value, reference, better);
  if (!comparison) return <span className="delta delta-neutral">—</span>;
  const { diff, relative, tone } = comparison;
  const sign = diff > 0 ? "+" : diff < 0 ? "−" : "±";
  const label = asPercent
    ? `${sign}${Math.abs(relative * 100).toFixed(0)}%`
    : `${sign}${formatMetric(Math.abs(diff), format === "pct" ? "dec1" : format)}${format === "pct" ? " pts" : ""}`;
  return <span className={`delta delta-${tone}`}>{label}</span>;
}

/** Position d'une valeur dans la distribution des joueurs (p10 -> p90). */
export function PercentileBar({ percentile, label = true }) {
  if (percentile === null || percentile === undefined) return <span className="muted small">—</span>;
  const tone = percentile >= 75 ? "good" : percentile >= 50 ? "ok" : percentile >= 25 ? "meh" : "bad";
  return (
    <div className="pct-bar" title={`Meilleur que ${percentile.toFixed(0)}% des joueurs`}>
      <div className="pct-track">
        <div className={`pct-fill pct-${tone}`} style={{ width: `${Math.max(3, percentile)}%` }} />
        <span className="pct-mid" />
      </div>
      {label ? <span className={`pct-label pct-text-${tone}`}>Top {Math.max(1, 100 - percentile).toFixed(0)}%</span> : null}
    </div>
  );
}

export function StatTile({ label, value, sub, tone }) {
  return (
    <div className={`stat-tile ${tone ? `tone-${tone}` : ""}`}>
      <span className="stat-tile-label">{label}</span>
      <strong className="stat-tile-value">{value}</strong>
      {sub ? <span className="stat-tile-sub">{sub}</span> : null}
    </div>
  );
}

export function Segmented({ value, options, onChange, size = "md" }) {
  return (
    <div className={`segmented segmented-${size}`} role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? "is-active" : ""}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined ? <small>{option.count}</small> : null}
        </button>
      ))}
    </div>
  );
}

export function Loader({ label = "Chargement…" }) {
  return (
    <div className="loader">
      <span className="spinner" />
      {label}
    </div>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
    </div>
  );
}

export function ErrorBanner({ message }) {
  if (!message) return null;
  return <div className="alert alert-error">{message}</div>;
}

/** Tableau triable generique. columns: [{key, label, render, sort, align, className}] */
export function SortableTable({ columns, rows, sortKey, sortDir, onSort, rowKey, onRowClick, rowClassName }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((column) => {
              const sortable = Boolean(column.sort) && onSort;
              const active = sortKey === column.key;
              return (
                <th
                  key={column.key}
                  className={`${column.align === "left" ? "left" : ""} ${sortable ? "sortable" : ""} ${active ? "is-sorted" : ""}`}
                  onClick={sortable ? () => onSort(column.key) : undefined}
                  title={column.title}
                >
                  {column.label}
                  {active ? <span className="sort-arrow">{sortDir === "asc" ? "▲" : "▼"}</span> : null}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={rowKey ? rowKey(row) : index}
              className={`${onRowClick ? "clickable" : ""} ${rowClassName ? rowClassName(row) : ""}`}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((column) => (
                <td key={column.key} className={`${column.align === "left" ? "left" : ""} ${column.className || ""}`}>
                  {column.render ? column.render(row, index) : row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function useSortedRows(rows, columns, sortKey, sortDir) {
  const column = columns.find((entry) => entry.key === sortKey);
  if (!column?.sort) return rows;
  const getter = typeof column.sort === "function" ? column.sort : (row) => row[sortKey];
  return [...rows].sort((left, right) => {
    const a = getter(left);
    const b = getter(right);
    if (a === b) return 0;
    if (a === null || a === undefined) return 1;
    if (b === null || b === undefined) return -1;
    const result = a > b ? 1 : -1;
    return sortDir === "asc" ? result : -result;
  });
}
