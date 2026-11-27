import { useMemo, useState } from "preact/hooks";
import { ActivityHeatmap, BucketBars } from "../../components/ActivityHeatmap";
import { ChartCard } from "../../components/ChartCard";
import { MiniChart } from "../../components/Charts";
import { Card, ChampIcon, Delta, Segmented, StatTile, WinLossBar, Winrate } from "../../components/ui";
import { WEEKDAYS, formatDate, formatMetric, formatNumber, formatPct, positionLabel, timeAgo } from "../../lib/format";

// Metriques comparees a la moyenne du poste (calculees cote serveur pour toute la base)
const ROLE_METRICS = [
  ["winrate", "Winrate", "pct", "high"],
  ["kda", "KDA", "ratio", "high"],
  ["kills", "Kills", "dec1", "high"],
  ["deaths", "Morts", "dec1", "low"],
  ["assists", "Assists", "dec1", "high"],
  ["kp", "Participation aux kills", "pct", "high"],
  ["solo_kills", "Solo kills", "dec2", "high"],
  ["cs_per_min", "CS / min", "dec2", "high"],
  ["gpm", "Or / min", "int", "high"],
  ["dpm", "Dégâts / min", "int", "high"],
  ["damage_share", "Part des dégâts", "pct", "high"],
  ["lane_lead", "Phase de lane gagnée", "pct", "high"],
  ["vision_per_min", "Vision / min", "dec2", "high"],
  ["control_wards", "Pinks posées", "dec1", "high"],
];

function championHref(riotId, champion, position, queue) {
  const params = new URLSearchParams();
  if (position) params.set("position", position);
  if (queue && queue !== "all") params.set("queue", queue);
  const query = params.toString();
  return `#/player/${encodeURIComponent(riotId)}/champion/${encodeURIComponent(champion)}${query ? `?${query}` : ""}`;
}

function RoleComparison({ roles }) {
  const [selected, setSelected] = useState(roles[0]?.position);
  const role = roles.find((entry) => entry.position === selected) || roles[0];
  if (!role) return null;
  const population = role.population?.metrics || {};
  return (
    <Card
      title="Toi vs la moyenne du poste"
      eyebrow={`${formatNumber(role.population?.games || 0)} parties de référence en ${positionLabel(role.position)}`}
      actions={
        <Segmented
          size="sm"
          value={role.position}
          onChange={setSelected}
          options={roles.map((entry) => ({ value: entry.position, label: positionLabel(entry.position), count: entry.games }))}
        />
      }
    >
      <div className="compare-list">
        <div className="compare-row compare-head">
          <span />
          <span>Toi</span>
          <span>Moyenne</span>
          <span>Écart</span>
        </div>
        {ROLE_METRICS.map(([key, label, format, better]) => (
          <div className="compare-row" key={key}>
            <span className="compare-label">{label}</span>
            <strong>{formatMetric(role.metrics[key], format)}</strong>
            <span className="muted">{formatMetric(population[key], format)}</span>
            <Delta value={role.metrics[key]} reference={population[key]} better={better} format={format} />
          </div>
        ))}
      </div>
    </Card>
  );
}

function RolesCard({ roles }) {
  return (
    <Card title="Postes">
      <div className="role-list">
        {roles.map((role) => (
          <div className="role-row" key={role.position}>
            <span className={`role-badge role-${role.position.toLowerCase()}`}>{positionLabel(role.position)}</span>
            <div className="role-bar">
              <div style={{ width: `${role.share}%` }} />
            </div>
            <span className="muted small">{formatPct(role.share, 0)}</span>
            <span className="small">{role.games}</span>
            <Winrate value={role.winrate} games={role.games} />
          </div>
        ))}
      </div>
    </Card>
  );
}

function TopChampions({ riotId, champions, queue }) {
  return (
    <Card
      title="Champions les plus joués"
      actions={
        <a className="link" href={`#/player/${encodeURIComponent(riotId)}/champions`}>
          Tout voir →
        </a>
      }
    >
      <div className="top-champs">
        {champions.slice(0, 7).map((champion) => (
          <a
            key={champion.champion}
            className="top-champ"
            href={championHref(riotId, champion.champion, champion.main_position, queue)}
            title="Comparer avec les autres joueurs"
          >
            <ChampIcon url={champion.champion_image_url} name={champion.champion} size={40} />
            <div className="top-champ-main">
              <strong>{champion.champion}</strong>
              <span className="muted small">
                {formatMetric(champion.metrics.kda, "ratio")} KDA · {formatMetric(champion.metrics.cs_per_min, "dec1")} CS/min
              </span>
            </div>
            <div className="top-champ-wr">
              <Winrate value={champion.winrate} games={champion.games} />
              <span className="muted small">{champion.games} parties</span>
            </div>
            <div className="top-champ-pop">
              <Delta value={champion.winrate} reference={champion.population?.winrate} format="pct" />
              <span className="muted small">vs base</span>
            </div>
          </a>
        ))}
      </div>
    </Card>
  );
}

function Records({ records }) {
  return (
    <Card title="Records personnels">
      <div className="records">
        {records.map((record) => (
          <div className={`record ${record.win ? "is-win" : "is-loss"}`} key={record.label}>
            <ChampIcon url={record.champion_image_url} name={record.champion} size={34} />
            <div>
              <span className="muted small">{record.label}</span>
              <strong>{formatMetric(record.value, record.format)}</strong>
              <span className="muted small">
                {record.champion} · {formatDate(record.date, { day: "2-digit", month: "short", year: "2-digit" })}
              </span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Duos({ duos }) {
  if (!duos.length) return null;
  return (
    <Card title="Joués avec" eyebrow="Alliés récurrents (3 parties ou plus)">
      <div className="duo-list">
        {duos.map((duo) => (
          <a className="duo" key={duo.puuid} href={`#/player/${encodeURIComponent(duo.riot_name)}`}>
            <ChampIcon url={duo.champion_image_url} name={duo.top_champion} size={28} />
            <span className="duo-name">{duo.riot_name}</span>
            <span className="muted small">{duo.games} parties</span>
            <WinLossBar wins={duo.wins} losses={duo.games - duo.wins} compact />
            <Winrate value={duo.winrate} games={duo.games} />
          </a>
        ))}
      </div>
    </Card>
  );
}

export function OverviewTab({ riotId, profile, dashboard, queue }) {
  const { summary, roles, champions, records, duos, hours, weekdays, months, activity } = profile;
  const metrics = summary.metrics;
  const lpEvolution = dashboard?.lp_evolution || [];

  const lpData = useMemo(
    () => ({
      labels: lpEvolution.map((entry) => entry.date.slice(5, 16)),
      datasets: [
        {
          label: "Elo",
          data: lpEvolution.map((entry) => entry.elo_score ?? entry.lp),
          hoverLabels: lpEvolution.map((entry) => entry.rank_label),
        },
      ],
    }),
    [lpEvolution],
  );

  const recentMonths = months.slice(-12);

  return (
    <div className="overview">
      <div className="tiles">
        <StatTile label="Parties" value={formatNumber(summary.games)} sub={`${summary.wins}V · ${summary.losses}D`} />
        <StatTile label="Winrate" value={formatPct(summary.winrate)} tone={summary.winrate >= 50 ? "good" : "bad"} />
        <StatTile
          label="KDA"
          value={formatMetric(metrics.kda, "ratio")}
          sub={`${formatMetric(metrics.kills, "dec1")} / ${formatMetric(metrics.deaths, "dec1")} / ${formatMetric(metrics.assists, "dec1")}`}
        />
        <StatTile label="Part. kills" value={formatMetric(metrics.kp, "pct")} />
        <StatTile label="CS / min" value={formatMetric(metrics.cs_per_min, "dec2")} />
        <StatTile label="Dégâts / min" value={formatMetric(metrics.dpm, "int")} />
        <StatTile label="Vision / min" value={formatMetric(metrics.vision_per_min, "dec2")} />
        <StatTile label="Temps de jeu" value={`${formatNumber(summary.time_played_hours)} h`} sub={`dernière : ${timeAgo(summary.last_match)}`} />
      </div>

      <div className="overview-grid">
        <div className="overview-main">
          <Card title="Activité" eyebrow="12 derniers mois">
            <ActivityHeatmap activity={activity} />
          </Card>

          <TopChampions riotId={riotId} champions={champions} queue={queue} />

          {roles.length ? <RoleComparison roles={roles} /> : null}

          <Card title="Évolution mensuelle" eyebrow="Parties et winrate par mois">
            <MiniChart
              type="bar"
              ySuffix="%"
              labels={recentMonths.map((month) => month.month)}
              datasets={[
                {
                  type: "line",
                  label: "Winrate",
                  data: recentMonths.map((month) => month.winrate),
                  borderColor: "#ffd36b",
                  backgroundColor: "#ffd36b",
                  yAxisID: "y",
                  borderWidth: 2,
                  pointRadius: 3,
                },
                {
                  type: "bar",
                  label: "Parties",
                  yAxisID: "y1",
                  data: recentMonths.map((month) => month.games),
                  backgroundColor: "rgba(124, 58, 237, 0.45)",
                  borderRadius: 4,
                },
              ]}
            />
          </Card>
        </div>

        <aside className="overview-side">
          {lpEvolution.length ? <ChartCard title="Évolution du classement" type="line" variant="ranked" data={lpData} /> : null}
          {roles.length ? <RolesCard roles={roles} /> : null}
          <Card title="Quand tu joues" eyebrow="Volume et winrate par heure">
            <BucketBars buckets={hours} labelFor={(bucket) => (bucket.hour % 3 === 0 ? `${bucket.hour}h` : "")} />
            <BucketBars buckets={weekdays} labelFor={(_, index) => WEEKDAYS[index]} />
          </Card>
          <Records records={records} />
          <Duos duos={duos} />
        </aside>
      </div>
    </div>
  );
}
