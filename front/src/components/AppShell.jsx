import { useEffect, useMemo, useState } from "preact/hooks";
import { fetchRecentRiotIds } from "../api/client";
import { navigate } from "../lib/router";

const RECENT_KEY = "urgot_recent_riot_ids";

function readRecent() {
  try {
    const value = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function rememberRiotId(riotId) {
  const value = `${riotId || ""}`.trim();
  if (!value) return;
  const next = [value, ...readRecent().filter((entry) => entry.toLowerCase() !== value.toLowerCase())].slice(0, 10);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // stockage indisponible : on garde juste la navigation
  }
}

export function useRecentRiotIds() {
  const [ids, setIds] = useState(readRecent);
  useEffect(() => {
    fetchRecentRiotIds()
      .then((response) => {
        const remote = Array.isArray(response?.results) ? response.results : [];
        const seen = new Set();
        const merged = [...readRecent(), ...remote].filter((value) => {
          const key = `${value}`.toLowerCase();
          if (!value || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        setIds(merged.slice(0, 12));
      })
      .catch(() => {});
  }, []);
  return ids;
}

export function SearchBox({ initialValue = "", large = false, autoFocus = false, placeholder = "Riot ID — ex. proctologue#URGOT" }) {
  const [value, setValue] = useState(initialValue);
  const [open, setOpen] = useState(false);
  const recent = useRecentRiotIds();

  useEffect(() => setValue(initialValue), [initialValue]);

  const suggestions = useMemo(() => {
    const needle = value.trim().toLowerCase();
    return recent.filter((entry) => !needle || entry.toLowerCase().includes(needle)).slice(0, 6);
  }, [value, recent]);

  function submit(riotId = value) {
    const trimmed = riotId.trim();
    if (!trimmed) return;
    rememberRiotId(trimmed);
    setOpen(false);
    navigate({ name: "player", riotId: trimmed });
  }

  return (
    <form
      className={`searchbox ${large ? "searchbox-lg" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <span className="searchbox-icon" aria-hidden="true">⌕</span>
      <input
        type="text"
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label="Riot ID"
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onInput={(event) => {
          setValue(event.currentTarget.value);
          setOpen(true);
        }}
      />
      <button type="submit" className="primary-button">
        Rechercher
      </button>
      {open && suggestions.length ? (
        <div className="searchbox-suggestions" role="listbox">
          {suggestions.map((entry) => (
            <button
              key={entry}
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                submit(entry);
              }}
            >
              <span>{entry}</span>
              <small>récent</small>
            </button>
          ))}
        </div>
      ) : null}
    </form>
  );
}

export function AppShell({ route, children }) {
  const currentRiotId = route.riotId || "";
  return (
    <div className="page-shell">
      <header className="topbar">
        <a className="brand-block" href="#/">
          <span className="brand-mark">U</span>
          <span className="brand-name">
            urgot<span>.gg</span>
          </span>
        </a>
        {route.name !== "home" ? (
          <div className="topbar-search">
            <SearchBox initialValue={currentRiotId} />
          </div>
        ) : null}
        <nav className="topbar-nav">
          {currentRiotId ? (
            <>
              <a href={`#/player/${encodeURIComponent(currentRiotId)}`} className={route.name === "player" ? "is-active" : ""}>
                Profil
              </a>
              <a
                href={`#/player/${encodeURIComponent(currentRiotId)}/champions`}
                className={route.name === "champion" ? "is-active" : ""}
              >
                Champions
              </a>
            </>
          ) : null}
        </nav>
      </header>
      <main className="page-content">{children}</main>
      <footer className="page-footer">Statistiques calculées sur ta base locale · inspiré de lolalytics, leagueofgraphs et rewind.lol</footer>
    </div>
  );
}
