import { useMemo, useState } from "preact/hooks";
import { Card, ChampIcon, Delta, Segmented, SortableTable, WinLossBar, Winrate, useSortedRows } from "../../components/ui";
import { POSITIONS, formatMetric, positionLabel, timeAgo } from "../../lib/format";
import { navigate } from "../../lib/router";

export function ChampionsTab({ riotId, profile, queue }) {
  const [sortKey, setSortKey] = useState("games");
  const [sortDir, setSortDir] = useState("desc");
  const [search, setSearch] = useState("");
  const [position, setPosition] = useState("");
  const [minGames, setMinGames] = useState(1);

  const champions = profile.champions;
  const filtered = useMemo(
    () =>
      champions.filter(
        (champion) =>
          champion.games >= minGames &&
          (!position || champion.main_position === position) &&
          (!search || champion.champion.toLowerCase().includes(search.toLowerCase())),
      ),
    [champions, minGames, position, search],
  );

  const columns = [
    {
      key: "champion",
      label: "Champion",
      align: "left",
      sort: (row) => row.champion,
      render: (row) => (
        <div className="cell-champ">
          <ChampIcon url={row.champion_image_url} name={row.champion} size={30} />
          <div>
            <strong>{row.champion}</strong>
            <span className="muted small">{positionLabel(row.main_position)}</span>
          </div>
        </div>
      ),
    },
    { key: "games", label: "Parties", sort: true },
    {
      key: "wl",
      label: "V / D",
      render: (row) => <WinLossBar wins={row.wins} losses={row.losses} />,
      className: "cell-wl",
    },
    { key: "winrate", label: "WR", sort: true, render: (row) => <Winrate value={row.winrate} games={row.games} /> },
    {
      key: "pop_wr",
      label: "WR base",
      title: "Winrate de tous les joueurs de la base sur ce champion",
      sort: (row) => row.population?.winrate,
      render: (row) => <span className="muted">{formatMetric(row.population?.winrate, "pct")}</span>,
    },
    {
      key: "wr_delta",
      label: "Écart",
      title: "Ton winrate moins celui de la base",
      sort: (row) => (row.population ? row.winrate - row.population.winrate : null),
      render: (row) => <Delta value={row.winrate} reference={row.population?.winrate} format="pct" />,
    },
    {
      key: "kda",
      label: "KDA",
      sort: (row) => row.metrics.kda,
      render: (row) => (
        <div className="cell-stack">
          <strong>{formatMetric(row.metrics.kda, "ratio")}</strong>
          <span className="muted small">
            {formatMetric(row.metrics.kills, "dec1")}/{formatMetric(row.metrics.deaths, "dec1")}/{formatMetric(row.metrics.assists, "dec1")}
          </span>
        </div>
      ),
    },
    {
      key: "cs",
      label: "CS/min",
      sort: (row) => row.metrics.cs_per_min,
      render: (row) => (
        <div className="cell-stack">
          <span>{formatMetric(row.metrics.cs_per_min, "dec1")}</span>
          <Delta value={row.metrics.cs_per_min} reference={row.population?.cs_per_min} format="dec1" />
        </div>
      ),
    },
    {
      key: "dpm",
      label: "Dégâts/min",
      sort: (row) => row.metrics.dpm,
      render: (row) => (
        <div className="cell-stack">
          <span>{formatMetric(row.metrics.dpm, "int")}</span>
          <Delta value={row.metrics.dpm} reference={row.population?.dpm} format="int" />
        </div>
      ),
    },
    { key: "kp", label: "KP", sort: (row) => row.metrics.kp, render: (row) => formatMetric(row.metrics.kp, "pct") },
    {
      key: "dmg",
      label: "% dégâts",
      sort: (row) => row.metrics.damage_share,
      render: (row) => formatMetric(row.metrics.damage_share, "pct"),
    },
    { key: "solo", label: "Solo kills", sort: (row) => row.metrics.solo_kills, render: (row) => formatMetric(row.metrics.solo_kills, "dec1") },
    {
      key: "vision",
      label: "Vision/min",
      sort: (row) => row.metrics.vision_per_min,
      render: (row) => formatMetric(row.metrics.vision_per_min, "dec2"),
    },
    {
      key: "last_played",
      label: "Dernière",
      sort: true,
      render: (row) => <span className="muted small">{timeAgo(row.last_played)}</span>,
    },
  ];

  const rows = useSortedRows(filtered, columns, sortKey, sortDir);

  function onSort(key) {
    if (key === sortKey) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir(key === "champion" ? "asc" : "desc");
    }
  }

  return (
    <Card
      title={`${filtered.length} champions`}
      eyebrow="Clique sur un champion pour te comparer aux autres joueurs"
      flush
      actions={
        <div className="table-tools">
          <input
            className="text-input"
            type="search"
            placeholder="Filtrer…"
            value={search}
            onInput={(event) => setSearch(event.currentTarget.value)}
          />
          <Segmented
            size="sm"
            value={position}
            onChange={setPosition}
            options={[{ value: "", label: "Tous" }, ...POSITIONS.map((entry) => ({ value: entry.value, label: entry.short }))]}
          />
          <label className="select-field">
            <span>Min.</span>
            <select value={minGames} onChange={(event) => setMinGames(Number(event.currentTarget.value))}>
              {[1, 3, 5, 10, 20, 50].map((value) => (
                <option key={value} value={value}>
                  {value} partie{value > 1 ? "s" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
      }
    >
      <SortableTable
        columns={columns}
        rows={rows}
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={onSort}
        rowKey={(row) => row.champion}
        onRowClick={(row) =>
          navigate({
            name: "champion",
            riotId,
            champion: row.champion,
            query: { position: row.main_position, queue: queue !== "all" ? queue : "" },
          })
        }
      />
    </Card>
  );
}
