import { SearchBox, useRecentRiotIds } from "../components/AppShell";

export function HomePage() {
  const recent = useRecentRiotIds();

  return (
    <div className="home">
      <div className="home-hero">
        <span className="brand-mark brand-mark-xl">U</span>
        <h1>
          urgot<span>.gg</span>
        </h1>
        <p className="home-tagline">
          Tes statistiques League of Legends, comparées à celles des autres joueurs de ta base — champion par champion.
        </p>
        <SearchBox large autoFocus />
      </div>

      {recent.length ? (
        <section className="home-recent">
          <p className="eyebrow">Profils suivis et récents</p>
          <div className="home-recent-list">
            {recent.map((riotId) => (
              <a key={riotId} className="recent-chip" href={`#/player/${encodeURIComponent(riotId)}`}>
                <span className="recent-chip-avatar">{riotId.slice(0, 1).toUpperCase()}</span>
                <span>{riotId}</span>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <section className="home-features">
        <div>
          <h3>Profil</h3>
          <p>Résumé, postes, calendrier d'activité, horaires, records et duos — comme un récap de saison.</p>
        </div>
        <div>
          <h3>Champions</h3>
          <p>Ton pool complet, avec ton winrate comparé à celui de tous les joueurs de la base sur chaque champion.</p>
        </div>
        <div>
          <h3>Toi vs les autres</h3>
          <p>Sur un champion : tes percentiles, matchups, objets, runes et ordre des sorts face à la population, ou face à un rival.</p>
        </div>
      </section>
    </div>
  );
}
