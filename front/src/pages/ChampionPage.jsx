import { useMemo, useState } from "preact/hooks";
import { fetchChampionAnalysis } from "../api/client";
import { MiniChart, rollingAverage } from "../components/Charts";
import {
  Card,
  ChampIcon,
  Delta,
  ErrorBanner,
  Loader,
  PercentileBar,
  Segmented,
  SortableTable,
  WinLossBar,
  Winrate,
  useSortedRows,
} from "../components/ui";
import {
  KEYSTONES,
  QUEUE_OPTIONS,
  RUNE_STYLES,
  formatMetric,
  formatNumber,
  formatPct,
  keystoneStyle,
  positionLabel,
  runePageLabel,
  timeAgo,
} from "../lib/format";
import { navigate } from "../lib/router";
import { useApi } from "../lib/useApi";

const GROUP_LABELS = {
  general: "Général",
  combat: "Combat",
  degats: "Dégâts",
  farm: "Lane & farm",
  vision: "Vision",
};

function updateQuery(route, patch) {
  navigate({ ...route, query: { ...route.query, ...patch } }, { replace: true });
}

/* ------------------------------------------------------------------ en-tete */

function ChampionHeader({ data, route }) {
  const { champion, player, population, positions, position, queue } = data;
  const hasPlayer = Boolean(route.riotId);
  return (
    <section className="champ-header">
      <div className="champ-header-bg" style={{ backgroundImage: `url(${champion.image_url})` }} />
      <div className="champ-header-main">
        <ChampIcon url={champion.image_url} name={champion.name} size={84} />
        <div>
          <p className="eyebrow">{hasPlayer ? `${route.riotId} vs la base` : "Statistiques de la base"}</p>
          <h1>{champion.name}</h1>
          <p className="muted">
            {champion.title}
            {champion.tags?.length ? ` · ${champion.tags.join(", ")}` : ""}
          </p>
          <div className="champ-spells">
            {champion.spells.map((spell) => (
              <span className="spell" key={spell.key} title={spell.name}>
                <img src={spell.image_url} alt={spell.name} loading="lazy" />
                <b>{spell.key}</b>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="champ-header-stats">
        {hasPlayer ? (
          <div className="versus-card is-me">
            <span className="versus-label">Toi</span>
            <strong>
              <Winrate value={player.winrate} games={player.games} />
            </strong>
            <span className="muted small">{formatNumber(player.games)} parties</span>
            <WinLossBar wins={player.wins} losses={player.losses} compact />
          </div>
        ) : null}
        <div className="versus-card">
          <span className="versus-label">Base</span>
          <strong>
            <Winrate value={population.winrate} games={population.games} />
          </strong>
          <span className="muted small">
            {formatNumber(population.games)} parties · {formatNumber(population.players)} joueurs
          </span>
          <WinLossBar wins={population.wins} losses={population.losses} compact />
        </div>
      </div>

      <div className="champ-header-filters">
        <Segmented
          size="sm"
          value={position || "ALL"}
          onChange={(value) => updateQuery(route, { position: value })}
          options={[
            { value: "ALL", label: "Tous postes" },
            ...positions.map((entry) => ({
              value: entry.position,
              label: positionLabel(entry.position),
              count: hasPlayer ? entry.games : entry.pop_games,
            })),
          ]}
        />
        <label className="select-field">
          <span>File</span>
          <select value={queue} onChange={(event) => updateQuery(route, { queue: event.currentTarget.value })}>
            {QUEUE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ rival */

function RivalPicker({ data, route }) {
  const [value, setValue] = useState(route.query.rival || "");
  const names = data.leaderboard.map((entry) => entry.riot_name);
  return (
    <form
      className="rival-picker"
      onSubmit={(event) => {
        event.preventDefault();
        updateQuery(route, { rival: value.trim() });
      }}
    >
      <span className="rival-picker-label">Comparer avec un joueur</span>
      <input
        className="text-input"
        list="rival-options"
        placeholder="Riot ID d'un autre joueur…"
        value={value}
        onInput={(event) => setValue(event.currentTarget.value)}
      />
      <datalist id="rival-options">
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <button type="submit" className="secondary-button">
        Comparer
      </button>
      {route.query.rival ? (
        <button
          type="button"
          className="ghost-button"
          onClick={() => {
            setValue("");
            updateQuery(route, { rival: "" });
          }}
        >
          Retirer
        </button>
      ) : null}
    </form>
  );
}

/* ------------------------------------------------------------------ comparaison */

function ComparisonTable({ data, hasPlayer }) {
  const { metrics, player, population, rival, distribution } = data;
  const groups = useMemo(() => {
    const byGroup = new Map();
    metrics.forEach((metric) => {
      if (!byGroup.has(metric.group)) byGroup.set(metric.group, []);
      byGroup.get(metric.group).push(metric);
    });
    return [...byGroup.entries()];
  }, [metrics]);

  return (
    <Card
      title={hasPlayer ? "Toi vs les autres joueurs" : "Moyennes de la base"}
      eyebrow={`Percentile calculé sur ${data.population.qualified_players} joueurs ayant au moins ${data.min_games} parties`}
      flush
    >
      <div className="table-wrap">
        <table className="data-table compare-table">
          <thead>
            <tr>
              <th className="left">Statistique</th>
              {hasPlayer ? <th>Toi</th> : null}
              <th title="Moyenne de toutes les parties des autres joueurs">Moyenne base</th>
              <th title="Médiane des moyennes par joueur">Médiane joueurs</th>
              {hasPlayer ? <th title="Toi moins la moyenne de la base">Écart</th> : null}
              {rival ? <th className="rival-col">{rival.riot_name}</th> : null}
              {hasPlayer ? <th className="left pct-col">Ton classement</th> : null}
              {rival ? <th className="left pct-col">Classement rival</th> : null}
            </tr>
          </thead>
          {groups.map(([group, groupMetrics]) => (
            <tbody key={group}>
              <tr className="group-row">
                <td colSpan={8}>{GROUP_LABELS[group] || group}</td>
              </tr>
              {groupMetrics.map((metric) => {
                const mine = player.metrics[metric.key];
                const base = population.metrics[metric.key];
                const dist = distribution[metric.key] || {};
                return (
                  <tr key={metric.key}>
                    <td className="left">{metric.label}</td>
                    {hasPlayer ? <td className="strong">{formatMetric(mine, metric.format)}</td> : null}
                    <td className="muted">{formatMetric(base, metric.format)}</td>
                    <td className="muted">{formatMetric(dist.median, metric.format)}</td>
                    {hasPlayer ? (
                      <td>
                        <Delta value={mine} reference={base} better={metric.better} format={metric.format} />
                      </td>
                    ) : null}
                    {rival ? <td className="rival-col">{formatMetric(rival.metrics[metric.key], metric.format)}</td> : null}
                    {hasPlayer ? (
                      <td className="left pct-col">
                        {metric.better === "neutral" ? <span className="muted small">—</span> : <PercentileBar percentile={dist.percentile} />}
                      </td>
                    ) : null}
                    {rival ? (
                      <td className="left pct-col">
                        {metric.better === "neutral" ? (
                          <span className="muted small">—</span>
                        ) : (
                          <PercentileBar percentile={rival.distribution?.[metric.key]?.percentile} />
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ matchups */

function Matchups({ data, hasPlayer, riotId }) {
  const [scope, setScope] = useState(hasPlayer ? "mine" : "all");
  const [sortKey, setSortKey] = useState(hasPlayer ? "games" : "pop_games");
  const [sortDir, setSortDir] = useState("desc");
  const rows = data.matchups.filter((row) => (scope === "mine" ? row.games > 0 : row.pop_games >= 3));

  const columns = [
    {
      key: "opponent",
      label: "Adversaire",
      align: "left",
      sort: (row) => row.opponent,
      render: (row) => (
        <a
          className="cell-champ"
          href={riotId ? `#/player/${encodeURIComponent(riotId)}/champion/${row.opponent}` : `#/champion/${row.opponent}`}
          onClick={(event) => event.stopPropagation()}
        >
          <ChampIcon url={row.champion_image_url} name={row.opponent} size={28} />
          <strong>{row.opponent}</strong>
        </a>
      ),
    },
    ...(hasPlayer
      ? [
          { key: "games", label: "Tes parties", sort: true },
          { key: "winrate", label: "Ton WR", sort: true, render: (row) => <Winrate value={row.winrate} games={row.games} /> },
        ]
      : []),
    { key: "pop_games", label: "Parties base", sort: true, render: (row) => <span className="muted">{row.pop_games}</span> },
    { key: "pop_winrate", label: "WR base", sort: true, render: (row) => <Winrate value={row.pop_winrate} games={row.pop_games} /> },
    ...(hasPlayer
      ? [
          {
            key: "delta",
            label: "Écart",
            sort: (row) => (row.winrate !== null && row.pop_winrate !== null ? row.winrate - row.pop_winrate : null),
            render: (row) => <Delta value={row.winrate} reference={row.pop_winrate} format="pct" />,
          },
          {
            key: "lane_lead",
            label: "Lane gagnée",
            title: "Part des parties où tu sors de la phase de lane avec une avance or/xp",
            sort: true,
            render: (row) => (
              <div className="cell-stack">
                <span>{formatMetric(row.lane_lead, "pct")}</span>
                <span className="muted small">base {formatMetric(row.pop_lane_lead, "pct")}</span>
              </div>
            ),
          },
          {
            key: "cs_at_10",
            label: "CS à 10",
            sort: true,
            render: (row) => (
              <div className="cell-stack">
                <span>{formatMetric(row.cs_at_10, "dec1")}</span>
                <span className="muted small">base {formatMetric(row.pop_cs_at_10, "dec1")}</span>
              </div>
            ),
          },
        ]
      : [
          { key: "pop_kda", label: "KDA base", sort: true, render: (row) => formatMetric(row.pop_kda, "ratio") },
          { key: "pop_lane_lead", label: "Lane gagnée", sort: true, render: (row) => formatMetric(row.pop_lane_lead, "pct") },
        ]),
  ];

  const sorted = useSortedRows(rows, columns, sortKey, sortDir);

  return (
    <Card
      title="Matchups"
      eyebrow={`Adversaire direct au poste ${positionLabel(data.position)}`}
      flush
      actions={
        hasPlayer ? (
          <Segmented
            size="sm"
            value={scope}
            onChange={setScope}
            options={[
              { value: "mine", label: "Mes matchups" },
              { value: "all", label: "Toute la base" },
            ]}
          />
        ) : null
      }
    >
      {data.position ? (
        <SortableTable
          columns={columns}
          rows={sorted.slice(0, 25)}
          sortKey={sortKey}
          sortDir={sortDir}
          rowKey={(row) => row.opponent}
          onSort={(key) => {
            if (key === sortKey) setSortDir(sortDir === "asc" ? "desc" : "asc");
            else {
              setSortKey(key);
              setSortDir("desc");
            }
          }}
        />
      ) : (
        <p className="empty-inline">Choisis un poste pour voir les matchups.</p>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ build */

function RateCell({ games, winrate, pick }) {
  return (
    <div className="rate-cell">
      <span className="rate-pick">{formatPct(pick, 0)}</span>
      <Winrate value={winrate} games={games} />
      <span className="muted small">{games}</span>
    </div>
  );
}

function RateList({ title, rows, renderKey, hasPlayer }) {
  if (!rows.length) return null;
  return (
    <div className="rate-list">
      <div className="rate-row rate-head">
        <span>{title}</span>
        {hasPlayer ? <span>Toi · pick / WR</span> : null}
        <span>Base · pick / WR</span>
      </div>
      {rows.map((row) => (
        <div className="rate-row" key={row.key}>
          <span className="rate-key">{renderKey(row)}</span>
          {hasPlayer ? <RateCell games={row.games} winrate={row.winrate} pick={row.pick_rate} /> : null}
          <RateCell games={row.pop_games} winrate={row.pop_winrate} pick={row.pop_pick_rate} />
        </div>
      ))}
    </div>
  );
}

function SkillOrder({ value, spells }) {
  const icons = Object.fromEntries((spells || []).map((spell) => [spell.key, spell]));
  return (
    <span className="skill-order">
      {value.split("").map((char, index) =>
        icons[char] ? (
          <span className="skill-key" key={index} title={icons[char].name}>
            <img src={icons[char].image_url} alt={char} />
            <b>{char}</b>
          </span>
        ) : char === ">" ? (
          <span className="skill-sep" key={index}>
            ›
          </span>
        ) : char.trim() ? (
          <span className="skill-key" key={index}>
            <b>{char}</b>
          </span>
        ) : null,
      )}
    </span>
  );
}

function Build({ data, hasPlayer }) {
  const spells = data.champion.spells;
  return (
    <div className="build-grid">
      <Card title="Objets" eyebrow="Objets complets en fin de partie">
        <RateList
          title="Objet"
          hasPlayer={hasPlayer}
          rows={data.items}
          renderKey={(row) => (
            <span className="item-key">
              <img src={row.image_url} alt="" loading="lazy" />
              {row.name}
            </span>
          )}
        />
        <RateList
          title="Bottes"
          hasPlayer={hasPlayer}
          rows={data.boots}
          renderKey={(row) => (
            <span className="item-key">
              <img src={row.image_url} alt="" loading="lazy" />
              {row.name}
            </span>
          )}
        />
      </Card>
      <div className="build-col">
        <Card title="Runes">
          <RateList
            title="Rune principale"
            hasPlayer={hasPlayer}
            rows={data.keystones}
            renderKey={(row) => (
              <span className="rune-key">
                <span className="rune-dot" style={{ background: RUNE_STYLES[keystoneStyle(row.key)]?.color }} />
                {KEYSTONES[row.key] || `Rune ${row.key}`}
              </span>
            )}
          />
          <RateList
            title="Page complète"
            hasPlayer={hasPlayer}
            rows={data.rune_pages}
            renderKey={(row) => {
              const page = runePageLabel(row.key);
              return (
                <span className="rune-key">
                  <span className="rune-dot" style={{ background: page.color }} />
                  {page.keystone}
                  <span className="muted small"> + {page.secondary}</span>
                </span>
              );
            }}
          />
        </Card>
        <Card title="Ordre des sorts">
          <RateList
            title="Montée des sorts"
            hasPlayer={hasPlayer}
            rows={data.skill_orders}
            renderKey={(row) => <SkillOrder value={row.key} spells={spells} />}
          />
          <RateList
            title="3 premiers niveaux"
            hasPlayer={hasPlayer}
            rows={data.skill_starts}
            renderKey={(row) => <SkillOrder value={row.key} spells={spells} />}
          />
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tendances */

function Trends({ data, hasPlayer }) {
  const [metric, setMetric] = useState("kda");
  const options = [
    { value: "kda", label: "KDA" },
    { value: "cs_per_min", label: "CS/min" },
    { value: "dpm", label: "Dégâts/min" },
    { value: "gpm", label: "Or/min" },
  ];
  const baseValue = data.population.metrics[metric];
  const history = data.history;
  const rivalHistory = data.rival_history || [];
  const length = Math.max(history.length, rivalHistory.length);
  const labels = Array.from({ length }, (_, index) => `${index + 1}`);

  const datasets = [];
  if (hasPlayer && history.length) {
    datasets.push({
      label: "Toi (moy. glissante 5)",
      data: rollingAverage(history.map((game) => game[metric])),
      borderColor: "#a8b4ff",
      backgroundColor: "#a8b4ff",
      borderWidth: 2,
    });
  }
  if (rivalHistory.length) {
    datasets.push({
      label: `${data.rival.riot_name} (moy. glissante 5)`,
      data: rollingAverage(rivalHistory.map((game) => game[metric])),
      borderColor: "#f0575d",
      backgroundColor: "#f0575d",
      borderWidth: 2,
    });
  }
  datasets.push({
    label: "Moyenne base",
    data: labels.map(() => baseValue),
    borderColor: "rgba(255,255,255,0.35)",
    backgroundColor: "rgba(255,255,255,0.35)",
    borderDash: [6, 6],
    borderWidth: 1.5,
  });

  return (
    <Card
      title="Tendance sur tes dernières parties"
      eyebrow={`${history.length} dernières parties sur ce champion`}
      actions={<Segmented size="sm" value={metric} onChange={setMetric} options={options} />}
    >
      {history.length || rivalHistory.length ? (
        <MiniChart labels={labels} datasets={datasets} height={240} />
      ) : (
        <p className="empty-inline">Pas de partie personnelle sur ce champion.</p>
      )}
      {hasPlayer && history.length ? (
        <div className="recent-games">
          {history
            .slice(-15)
            .reverse()
            .map((game) => (
              <span
                key={game.match_id}
                className={`recent-game ${game.win ? "is-win" : "is-loss"}`}
                title={`${game.win ? "Victoire" : "Défaite"} ${game.kills}/${game.deaths}/${game.assists}${game.opponent ? ` vs ${game.opponent}` : ""} — ${timeAgo(game.date)}`}
              >
                {game.opponent ? <ChampIcon name={game.opponent} size={22} /> : null}
                <b>
                  {game.kills}/{game.deaths}/{game.assists}
                </b>
              </span>
            ))}
        </div>
      ) : null}
    </Card>
  );
}

function Durations({ data, hasPlayer }) {
  const datasets = [];
  if (hasPlayer) {
    datasets.push({
      label: "Ton WR",
      data: data.durations.map((bucket) => bucket.winrate),
      backgroundColor: "rgba(168, 180, 255, 0.75)",
      borderRadius: 4,
    });
  }
  datasets.push({
    label: "WR base",
    data: data.durations.map((bucket) => bucket.pop_winrate),
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    borderRadius: 4,
  });
  return (
    <Card title="Winrate selon la durée" eyebrow="Minutes de jeu">
      <MiniChart type="bar" labels={data.durations.map((bucket) => bucket.key)} datasets={datasets} height={200} yMin={0} yMax={100} ySuffix="%" />
    </Card>
  );
}

/* ------------------------------------------------------------------ classement */

function Leaderboard({ data, route }) {
  const hasPlayer = Boolean(route.riotId);
  const rows = useMemo(() => {
    const list = data.leaderboard.map((entry) => ({ ...entry }));
    if (hasPlayer && data.player.games) {
      list.push({
        puuid: "me",
        riot_name: route.riotId,
        games: data.player.games,
        wins: data.player.wins,
        winrate: data.player.winrate,
        kda: data.player.metrics.kda,
        cs_per_min: data.player.metrics.cs_per_min,
        dpm: data.player.metrics.dpm,
        kp: data.player.metrics.kp,
        isMe: true,
      });
    }
    return list.sort((left, right) => right.games - left.games);
  }, [data, hasPlayer]);

  const rival = (route.query.rival || "").toLowerCase();

  return (
    <Card title="Joueurs de la base sur ce champion" eyebrow={`Au moins ${data.min_games} parties — clique pour comparer`} flush>
      <SortableTable
        rows={rows}
        rowKey={(row) => row.puuid}
        rowClassName={(row) => (row.isMe ? "is-me" : row.riot_name.toLowerCase() === rival ? "is-rival" : "")}
        onRowClick={(row) => {
          if (row.isMe) return;
          if (hasPlayer) updateQuery(route, { rival: row.riot_name });
          else navigate({ name: "champion", riotId: row.riot_name, champion: route.champion, query: route.query });
        }}
        columns={[
          { key: "rank", label: "#", render: (_, index) => <span className="muted">{index + 1}</span> },
          {
            key: "riot_name",
            label: "Joueur",
            align: "left",
            render: (row) => (
              <span className="player-cell">
                {row.isMe ? <span className="me-badge">Toi</span> : null}
                {row.riot_name}
              </span>
            ),
          },
          { key: "games", label: "Parties" },
          { key: "wl", label: "V / D", render: (row) => <WinLossBar wins={row.wins} losses={row.games - row.wins} compact />, className: "cell-wl" },
          { key: "winrate", label: "WR", render: (row) => <Winrate value={row.winrate} games={row.games} /> },
          { key: "kda", label: "KDA", render: (row) => formatMetric(row.kda, "ratio") },
          { key: "cs_per_min", label: "CS/min", render: (row) => formatMetric(row.cs_per_min, "dec1") },
          { key: "dpm", label: "Dégâts/min", render: (row) => formatMetric(row.dpm, "int") },
          { key: "kp", label: "KP", render: (row) => formatMetric(row.kp, "pct") },
          {
            key: "actions",
            label: "",
            render: (row) =>
              row.isMe ? null : (
                <a
                  className="link small"
                  href={`#/player/${encodeURIComponent(row.riot_name)}`}
                  onClick={(event) => event.stopPropagation()}
                >
                  Profil →
                </a>
              ),
          },
        ]}
      />
    </Card>
  );
}

/* ------------------------------------------------------------------ page */

export function ChampionPage({ route }) {
  const { riotId, champion } = route;
  const { position = "", queue = "sr", rival = "" } = route.query;
  const key = `champion|${champion}|${riotId}|${position}|${queue}|${rival}`;
  const analysis = useApi(key, () =>
    fetchChampionAnalysis(champion, { riot_name: riotId, position, queue, rival }),
  );
  const data = analysis.data;
  const hasPlayer = Boolean(riotId);

  if (!data) {
    return analysis.loading ? <Loader label={`Analyse de ${champion}…`} /> : <ErrorBanner message={analysis.error} />;
  }

  const noPlayerGames = hasPlayer && !data.player.games;

  return (
    <div className={`champion-page ${analysis.loading ? "is-refreshing" : ""}`}>
      {hasPlayer ? (
        <a className="back-link" href={`#/player/${encodeURIComponent(riotId)}/champions`}>
          ← Champions de {riotId}
        </a>
      ) : null}
      <ChampionHeader data={data} route={route} />
      <ErrorBanner message={analysis.error} />

      {noPlayerGames ? (
        <div className="alert alert-info">
          Aucune partie de {riotId} sur {data.champion.name}
          {data.position ? ` en ${positionLabel(data.position)}` : ""} dans cette file : seules les statistiques de la base sont affichées.
        </div>
      ) : null}
      {rival && data.rival && !data.rival.games ? (
        <div className="alert alert-info">
          {rival} n'a aucune partie sur {data.champion.name} dans cette sélection.
        </div>
      ) : null}

      {hasPlayer ? <RivalPicker data={data} route={route} key={rival} /> : null}

      <ComparisonTable data={data} hasPlayer={hasPlayer && !noPlayerGames} />

      <div className="champion-grid">
        <div className="champion-main">
          <Matchups data={data} hasPlayer={hasPlayer && !noPlayerGames} riotId={riotId} />
        </div>
        <aside className="champion-side">
          <Trends data={data} hasPlayer={hasPlayer} />
          <Durations data={data} hasPlayer={hasPlayer && !noPlayerGames} />
        </aside>
      </div>

      <Build data={data} hasPlayer={hasPlayer && !noPlayerGames} />
      <Leaderboard data={data} route={route} />
    </div>
  );
}
