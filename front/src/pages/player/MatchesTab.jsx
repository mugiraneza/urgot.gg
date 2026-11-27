import { useEffect, useMemo, useState } from "preact/hooks";
import { fetchFrontMatchDetail, fetchFrontMatches } from "../../api/client";
import { MatchesTable } from "../../components/MatchesTable";
import { ErrorBanner } from "../../components/ui";
import { POSITIONS } from "../../lib/format";
import { useApi } from "../../lib/useApi";

const QUEUE_FILTERS = [
  { value: "420", label: "Classée Solo/Duo" },
  { value: "440", label: "Classée Flex" },
  { value: "400", label: "Normale (draft)" },
  { value: "490", label: "Normale (rapide)" },
  { value: "450", label: "ARAM" },
  { value: "1700", label: "Arena" },
];

const detailCache = new Map();

export function MatchesTab({ riotId, champions }) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ queue: "", championName: "", position: "" });
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState({ data: null, loading: false, error: "" });

  const params = { riot_name: riotId, page, queue: filters.queue, champion_name: filters.championName, position: filters.position };
  const key = `matches|${riotId}|${page}|${filters.queue}|${filters.championName}|${filters.position}`;
  const matches = useApi(key, () => fetchFrontMatches(params));

  useEffect(() => {
    setPage(1);
  }, [riotId]);

  useEffect(() => {
    if (!selectedId) return;
    const cacheKey = `${riotId}|${selectedId}`;
    if (detailCache.has(cacheKey)) {
      setDetail({ data: detailCache.get(cacheKey), loading: false, error: "" });
      return;
    }
    let cancelled = false;
    setDetail({ data: null, loading: true, error: "" });
    fetchFrontMatchDetail(selectedId, { riot_name: riotId })
      .then((data) => {
        if (cancelled) return;
        detailCache.set(cacheKey, data);
        setDetail({ data, loading: false, error: "" });
      })
      .catch((error) => !cancelled && setDetail({ data: null, loading: false, error: error.message }));
    return () => {
      cancelled = true;
    };
  }, [selectedId, riotId]);

  const filterOptions = useMemo(
    () => ({
      modes: QUEUE_FILTERS,
      champions: champions.map((champion) => ({ value: champion.champion, label: champion.champion, count: champion.games })),
      positions: POSITIONS,
    }),
    [champions],
  );

  const response = matches.data;
  const results = response?.results || [];

  return (
    <div className="matches-tab">
      <ErrorBanner message={matches.error} />
      <MatchesTable
        matches={results}
        pagination={{ next: response?.next, previous: response?.previous, count: response?.count || 0, page }}
        selectedMatchId={selectedId}
        onSelectMatch={(match) => setSelectedId((current) => (current === match.match_id ? null : match.match_id))}
        selectedMatchDetail={detail.data}
        detailLoading={detail.loading}
        detailError={detail.error}
        onPageChange={(nextPage) => {
          setPage(nextPage || 1);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        loading={matches.loading}
        filters={filters}
        filterOptions={filterOptions}
        onFiltersChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      />
    </div>
  );
}
