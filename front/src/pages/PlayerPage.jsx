import { useState } from "preact/hooks";
import { fetchFrontDashboard, fetchPlayerProfile, triggerMatchImport } from "../api/client";
import { rememberRiotId } from "../components/AppShell";
import { ErrorBanner, Loader, Segmented } from "../components/ui";
import { QUEUE_OPTIONS, formatDate, formatNumber, formatPct, winrateTone } from "../lib/format";
import { navigate } from "../lib/router";
import { invalidateApiCache, useApi } from "../lib/useApi";
import { OverviewTab } from "./player/OverviewTab";
import { ChampionsTab } from "./player/ChampionsTab";
import { MatchesTab } from "./player/MatchesTab";

const TABS = [
  { value: "overview", label: "Vue d'ensemble" },
  { value: "champions", label: "Champions" },
  { value: "matches", label: "Historique" },
];

function RankBlock({ label, rank }) {
  return (
    <div className={`rank-block ${rank ? "" : "is-unranked"}`}>
      {rank?.icon_url ? <img src={rank.icon_url} alt={rank.tier} /> : <span className="rank-placeholder" />}
      <div>
        <span className="rank-queue">{label}</span>
        <strong>{rank?.label || "Non classé"}</strong>
      </div>
    </div>
  );
}

function PlayerHeader({ riotId, overview, summary, onRefresh, refreshing, message }) {
  const name = summary?.riot_name || riotId;
  const [gameName, tag] = name.split("#");
  const streak = summary?.streak;
  return (
    <section className="player-header">
      <div className="player-identity">
        <div className="player-avatar">
          {overview?.player_profile_icon_url ? (
            <img src={overview.player_profile_icon_url} alt="" />
          ) : (
            <span>{(gameName || "?").slice(0, 2).toUpperCase()}</span>
          )}
        </div>
        <div>
          <h1>
            {gameName}
            {tag ? <span className="player-tag">#{tag}</span> : null}
          </h1>
          <div className="player-meta">
            {summary ? (
              <>
                <span>{formatNumber(summary.games)} parties</span>
                <span className={`wr wr-${winrateTone(summary.winrate)}`}>{formatPct(summary.winrate)} WR</span>
                <span>{formatNumber(summary.time_played_hours)} h de jeu</span>
                <span>
                  depuis {formatDate(summary.first_match, { month: "short", year: "numeric" })}
                </span>
                {streak && streak.length > 1 ? (
                  <span className={`streak streak-${streak.type}`}>
                    {streak.length} {streak.type === "win" ? "victoires" : "défaites"} d'affilée
                  </span>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
      <div className="player-ranks">
        <RankBlock label="Solo/Duo" rank={overview?.player_ranks?.solo} />
        <RankBlock label="Flex" rank={overview?.player_ranks?.flex} />
      </div>
      <div className="player-actions">
        <button type="button" className="primary-button" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? "Import…" : "Mettre à jour"}
        </button>
        {message ? <span className="muted small">{message}</span> : null}
      </div>
    </section>
  );
}

export function PlayerPage({ route }) {
  const riotId = route.riotId;
  const tab = TABS.some((entry) => entry.value === route.tab) ? route.tab : "overview";
  const queue = route.query.queue || "all";
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");

  const dashboard = useApi(`dashboard|${riotId}`, () => fetchFrontDashboard({ riot_name: riotId }));
  const profile = useApi(`profile|${riotId}|${queue}`, () => fetchPlayerProfile({ riot_name: riotId, queue }));

  function setQueue(nextQueue) {
    navigate({ ...route, query: { ...route.query, queue: nextQueue === "all" ? "" : nextQueue } }, { replace: true });
  }

  async function refresh() {
    setRefreshing(true);
    setMessage("");
    try {
      const response = await triggerMatchImport({ riot_id: riotId, region: "europe" });
      setMessage(response.message || "Import lancé en arrière-plan, les données se mettront à jour.");
      rememberRiotId(riotId);
      invalidateApiCache(`profile|${riotId}`);
      invalidateApiCache(`dashboard|${riotId}`);
      invalidateApiCache(`matches|${riotId}`);
      dashboard.reload();
      profile.reload();
    } catch (error) {
      setMessage(error.message || "Import impossible.");
    } finally {
      setRefreshing(false);
    }
  }

  const summary = profile.data?.summary;
  const noData = !profile.loading && profile.data && !summary;

  return (
    <div className="player-page">
      <PlayerHeader
        riotId={riotId}
        overview={dashboard.data?.overview}
        summary={summary}
        onRefresh={refresh}
        refreshing={refreshing}
        message={message}
      />

      <div className="tabs-row">
        <Segmented
          value={tab}
          options={TABS}
          onChange={(value) => navigate({ name: "player", riotId, tab: value, query: route.query })}
        />
        {tab !== "matches" ? (
          <label className="select-field">
            <span>File</span>
            <select value={queue} onChange={(event) => setQueue(event.currentTarget.value)}>
              {QUEUE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <ErrorBanner message={profile.error} />

      {noData ? (
        <div className="empty-state">
          <h3>Aucune partie pour ce joueur dans cette file</h3>
          <p>Vérifie le Riot ID, change de file, ou lance « Mettre à jour » pour importer ses parties.</p>
        </div>
      ) : null}

      {tab === "matches" ? <MatchesTab riotId={riotId} champions={profile.data?.champions || []} /> : null}
      {tab !== "matches" && profile.loading && !summary ? <Loader label="Calcul des statistiques…" /> : null}
      {tab === "overview" && summary ? (
        <OverviewTab riotId={riotId} profile={profile.data} dashboard={dashboard.data} queue={queue} />
      ) : null}
      {tab === "champions" && summary ? <ChampionsTab riotId={riotId} profile={profile.data} queue={queue} /> : null}
    </div>
  );
}
