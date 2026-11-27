import { useEffect } from "preact/hooks";
import { AppShell, rememberRiotId } from "./components/AppShell";
import { useRoute } from "./lib/router";
import { ChampionPage } from "./pages/ChampionPage";
import { HomePage } from "./pages/HomePage";
import { PlayerPage } from "./pages/PlayerPage";

export function App() {
  const route = useRoute();

  useEffect(() => {
    if (route.riotId) rememberRiotId(route.riotId);
    window.scrollTo({ top: 0 });
    const title = route.name === "champion" ? `${route.champion}${route.riotId ? ` · ${route.riotId}` : ""}` : route.riotId;
    document.title = title ? `${title} — urgot.gg` : "urgot.gg";
  }, [route.name, route.riotId, route.champion, route.tab]);

  return (
    <AppShell route={route}>
      {route.name === "home" ? <HomePage /> : null}
      {route.name === "player" ? <PlayerPage route={route} key={route.riotId} /> : null}
      {route.name === "champion" ? <ChampionPage route={route} key={`${route.riotId}|${route.champion}`} /> : null}
    </AppShell>
  );
}
