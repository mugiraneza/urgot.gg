"""
Calculs de statistiques "joueur" et "champion" pour le front.

Tout est calcule a partir des colonnes deja reprises de objet_complet (jamais le JSON brut) :
- profil d'un joueur : resume, postes, pool de champions compare a la moyenne de la base,
  activite, horaires, records, duos, comparaison a la moyenne du poste ;
- analyse d'un champion : toi vs l'ensemble des autres joueurs de la base sur ce champion
  (et eventuellement un rival), percentiles, matchups, objets, runes, ordre des sorts...

Les fonctions travaillent sur des lignes `.values()` pour rester legeres.
"""

import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta

from django.db.models import Avg, Count, Q, Sum

from ..models import Champion, ChampionSpell, Item, Participant

# --------------------------------------------------------------------------- files

QUEUE_GROUPS = {
    "all": None,
    "sr": [400, 420, 430, 440, 490],
    "ranked": [420, 440],
    "solo": [420],
    "flex": [440],
    "normal": [400, 430, 490],
    "aram": [450],
}
POSITIONS = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]
# Arena (1700/1710) et Swarm (1810-1840) : statistiques non comparables aux modes classiques
NON_STANDARD_QUEUES = {1700, 1710, 1810, 1820, 1830, 1840}


def queue_filter(queue_group, default="all"):
    """Filtre ORM pour un groupe de files (`queue` peut aussi etre un id numerique)."""
    key = (queue_group or default).lower()
    if key.isdigit():
        return {"match__queue_id": int(key)}, key
    if key not in QUEUE_GROUPS:
        key = default
    queues = QUEUE_GROUPS[key]
    return ({"match__queue_id__in": queues} if queues else {}), key


# --------------------------------------------------------------------------- metriques

def _minutes(row):
    seconds = row.get("time_played") or row.get("match__game_duration") or 0
    return seconds / 60 if seconds else None


def _cs(row):
    return (row.get("total_minions_killed") or 0) + (row.get("neutral_minions_killed") or 0)


def _pct(field):
    def getter(row):
        value = row.get(field)
        return None if value is None else value * 100
    return getter


def _field(field):
    return lambda row: row.get(field)


def _per_minute(numerator):
    return numerator, _minutes


def _first_blood(row):
    if row.get("first_blood_kill") is None and row.get("first_blood_assist") is None:
        return None
    return 100 if (row.get("first_blood_kill") or row.get("first_blood_assist")) else 0


def _time_dead_pct(row):
    dead = row.get("total_time_spent_dead")
    minutes = _minutes(row)
    if dead is None or not minutes:
        return None
    return dead / (minutes * 60) * 100


# key, label, groupe, (numerateur, denominateur), format, sens ("high" = plus c'est haut mieux c'est)
# La valeur d'un groupe de parties = somme(numerateur) / somme(denominateur) sur les parties ou
# le numerateur est connu. Denominateur None => moyenne simple.
METRICS = [
    ("winrate", "Winrate", "general", (lambda r: 100 if r["win"] else 0, None), "pct", "high"),
    ("kda", "KDA", "combat", (lambda r: r["kills"] + r["assists"], lambda r: r["deaths"]), "ratio", "high"),
    ("kills", "Kills", "combat", (_field("kills"), None), "dec1", "high"),
    ("deaths", "Morts", "combat", (_field("deaths"), None), "dec1", "low"),
    ("assists", "Assists", "combat", (_field("assists"), None), "dec1", "high"),
    ("kp", "Participation aux kills", "combat", (_pct("kill_participation"), None), "pct", "high"),
    ("solo_kills", "Solo kills", "combat", (_field("solo_kills"), None), "dec2", "high"),
    ("first_blood", "Implication first blood", "combat", (_first_blood, None), "pct", "high"),
    ("time_dead", "Temps passé mort", "combat", (_time_dead_pct, None), "pct", "low"),
    ("dpm", "Dégâts / min", "degats", _per_minute(_field("total_damage_dealt_champs")), "int", "high"),
    ("damage_share", "Part des dégâts de l'équipe", "degats", (_pct("team_damage_percentage"), None), "pct", "high"),
    ("dtpm", "Dégâts subis / min", "degats", _per_minute(_field("total_damage_taken")), "int", "neutral"),
    ("turret_damage", "Dégâts aux tours", "degats", (_field("damage_dealt_to_turrets"), None), "int", "high"),
    ("cs_per_min", "CS / min", "farm", _per_minute(_cs), "dec2", "high"),
    ("gpm", "Or / min", "farm", _per_minute(_field("gold_earned")), "int", "high"),
    ("cs_at_10", "CS à 10 min", "farm", (_field("lane_minions_first_10_minutes"), None), "dec1", "high"),
    ("lane_lead", "Phase de lane gagnée", "farm", (_pct("laning_phase_gold_exp_advantage"), None), "pct", "high"),
    ("max_cs_adv", "Avance CS max sur l'adversaire", "farm", (_field("max_cs_advantage_on_lane_opponent"), None), "dec1", "high"),
    ("plates", "Plaques de tour", "farm", (_field("turret_plates_taken"), None), "dec2", "high"),
    ("vision_per_min", "Vision / min", "vision", _per_minute(_field("vision_score")), "dec2", "high"),
    ("control_wards", "Pinks posées", "vision", (_field("control_wards_placed"), None), "dec1", "high"),
]
METRIC_KEYS = [metric[0] for metric in METRICS]
METRIC_DEFINITIONS = [
    {"key": key, "label": label, "group": group, "format": fmt, "better": better}
    for key, label, group, _, fmt, better in METRICS
]

ROW_FIELDS = [
    "match_id",
    "puuid",
    "riot_name",
    "team_id",
    "team_position",
    "champion_name",
    "win",
    "kills",
    "deaths",
    "assists",
    "total_minions_killed",
    "neutral_minions_killed",
    "gold_earned",
    "total_damage_dealt_champs",
    "total_damage_taken",
    "vision_score",
    "time_played",
    "kill_participation",
    "team_damage_percentage",
    "solo_kills",
    "turret_plates_taken",
    "control_wards_placed",
    "lane_minions_first_10_minutes",
    "laning_phase_gold_exp_advantage",
    "max_cs_advantage_on_lane_opponent",
    "first_blood_kill",
    "first_blood_assist",
    "total_time_spent_dead",
    "damage_dealt_to_turrets",
    "match__game_duration",
    "match__game_creation",
    "match__queue_id",
]
BUILD_FIELDS = [
    "item0_id",
    "item1_id",
    "item2_id",
    "item3_id",
    "item4_id",
    "item5_id",
    "primary_rune_style",
    "secondary_rune_style",
    "primary_rune_selections",
    "skill_order",
]


class _Accumulator:
    """Accumule numerateurs / denominateurs de toutes les metriques sur un groupe de parties."""

    __slots__ = ("games", "wins", "num", "den")

    def __init__(self):
        self.games = 0
        self.wins = 0
        self.num = [0.0] * len(METRICS)
        self.den = [0.0] * len(METRICS)

    def add(self, row):
        self.games += 1
        self.wins += 1 if row["win"] else 0
        for index, (_, _, _, (numerator, denominator), _, _) in enumerate(METRICS):
            value = numerator(row)
            if value is None:
                continue
            if denominator is None:
                weight = 1
            else:
                weight = denominator(row)
                if weight is None:
                    continue
            self.num[index] += value
            self.den[index] += weight

    def values(self):
        result = {}
        for index, key in enumerate(METRIC_KEYS):
            denominator = self.den[index]
            if key == "kda":
                # KDA parfait : on divise par au moins 1 mort pour garder une valeur finie
                denominator = max(1, denominator) if self.games else 0
            result[key] = round(self.num[index] / denominator, 3) if denominator else None
        return result

    def summary(self):
        return {
            "games": self.games,
            "wins": self.wins,
            "losses": self.games - self.wins,
            "winrate": round(self.wins / self.games * 100, 1) if self.games else None,
            "metrics": self.values(),
        }


def aggregate(rows):
    accumulator = _Accumulator()
    for row in rows:
        accumulator.add(row)
    return accumulator.summary()


def _percentile_of(value, sorted_values, better):
    """Part (0-100) des joueurs que `value` depasse dans le sens `better`."""
    if value is None or not sorted_values:
        return None
    below = sum(1 for other in sorted_values if other < value)
    equal = sum(1 for other in sorted_values if other == value)
    rank = (below + equal / 2) / len(sorted_values) * 100
    return round(100 - rank if better == "low" else rank, 1)


def _quantile(sorted_values, q):
    if not sorted_values:
        return None
    position = (len(sorted_values) - 1) * q
    lower = int(position)
    upper = min(lower + 1, len(sorted_values) - 1)
    fraction = position - lower
    return round(sorted_values[lower] + (sorted_values[upper] - sorted_values[lower]) * fraction, 3)


def build_distribution(player_summaries, reference_metrics):
    """
    Distribution des moyennes par joueur pour chaque metrique, et position de `reference_metrics`.
    `player_summaries` : liste de summary() (un par joueur, deja filtre sur un minimum de parties).
    """
    distribution = {}
    for key, *_, better in METRICS:
        values = sorted(
            summary["metrics"][key] for summary in player_summaries if summary["metrics"].get(key) is not None
        )
        distribution[key] = {
            "players": len(values),
            "p10": _quantile(values, 0.1),
            "p25": _quantile(values, 0.25),
            "median": _quantile(values, 0.5),
            "p75": _quantile(values, 0.75),
            "p90": _quantile(values, 0.9),
            "percentile": _percentile_of((reference_metrics or {}).get(key), values, better),
        }
    return distribution


# --------------------------------------------------------------------------- utilitaires

def _date_of(row):
    return datetime.fromtimestamp(row["match__game_creation"] / 1000)


def _iso(row):
    return _date_of(row).isoformat()


def _most_common_name(rows):
    latest = max(rows, key=lambda row: row["match__game_creation"])
    return latest["riot_name"]


def _skill_max_order(skill_order):
    """'Q > E > W' a partir de la liste des sorts montes niveau par niveau (1=Q ... 4=R)."""
    if not skill_order:
        return None
    points = Counter()
    reached_max = {}
    for index, skill in enumerate(skill_order):
        if skill not in (1, 2, 3):
            continue
        points[skill] += 1
        if points[skill] == 5 and skill not in reached_max:
            reached_max[skill] = index
    if sum(points.values()) < 6:
        return None
    first_point = {}
    for index, skill in enumerate(skill_order):
        first_point.setdefault(skill, index)
    ordered = sorted(
        (1, 2, 3),
        key=lambda skill: (reached_max.get(skill, 99), -points[skill], first_point.get(skill, 99)),
    )
    return " > ".join("QWE"[skill - 1] for skill in ordered)


def _skill_start(skill_order):
    if not skill_order or len(skill_order) < 3:
        return None
    return "".join("QWER"[skill - 1] for skill in skill_order[:3] if skill in (1, 2, 3, 4))


def _winrate(wins, games):
    return round(wins / games * 100, 1) if games else None


def _bucket_duration(seconds):
    minutes = (seconds or 0) / 60
    if minutes < 20:
        return "< 20"
    if minutes < 25:
        return "20-25"
    if minutes < 30:
        return "25-30"
    if minutes < 35:
        return "30-35"
    return "35+"


DURATION_BUCKETS = ["< 20", "20-25", "25-30", "30-35", "35+"]


def _rate_table(entries_by_key, games_total, pop_entries_by_key, pop_games_total, limit=None, min_pop=1):
    """
    Fusionne {cle: [games, wins]} joueur et population en une table triee.
    """
    keys = set(entries_by_key) | {
        key for key, (games, _) in pop_entries_by_key.items() if games >= min_pop
    }
    rows = []
    for key in keys:
        games, wins = entries_by_key.get(key, (0, 0))
        pop_games, pop_wins = pop_entries_by_key.get(key, (0, 0))
        rows.append(
            {
                "key": key,
                "games": games,
                "wins": wins,
                "winrate": _winrate(wins, games),
                "pick_rate": round(games / games_total * 100, 1) if games_total else None,
                "pop_games": pop_games,
                "pop_winrate": _winrate(pop_wins, pop_games),
                "pop_pick_rate": round(pop_games / pop_games_total * 100, 1) if pop_games_total else None,
            }
        )
    rows.sort(key=lambda row: (row["games"], row["pop_games"]), reverse=True)
    return rows[:limit] if limit else rows


def _count_into(counter, key, win):
    entry = counter.setdefault(key, [0, 0])
    entry[0] += 1
    entry[1] += 1 if win else 0


# --------------------------------------------------------------------------- objets

_ITEM_CACHE = {}


def _item_catalog():
    """pk -> infos objet (cache de process : la table ne change qu'a l'import Data Dragon)."""
    if not _ITEM_CACHE:
        for item in Item.objects.only("id", "item_id", "name", "gold_total", "tags"):
            tags = item.tags or []
            is_boots = "Boots" in tags
            _ITEM_CACHE[item.id] = {
                "id": item.item_id,
                "name": item.name,
                "gold": item.gold_total,
                "boots": is_boots,
                # "objet complet" : legendaire ou bottes tier 2
                "core": (is_boots and item.gold_total >= 900)
                or (item.gold_total >= 2200 and "Consumable" not in tags and "Trinket" not in tags),
            }
    return _ITEM_CACHE


def _core_items(row, catalog):
    seen = set()
    for slot in ("item0_id", "item1_id", "item2_id", "item3_id", "item4_id", "item5_id"):
        item = catalog.get(row.get(slot))
        if item and item["core"] and item["id"] not in seen:
            seen.add(item["id"])
            yield item


# --------------------------------------------------------------------------- analyse champion

def _asset_stem(path):
    """Nom de fichier sans extension, que le chemin stocke soit au format Windows ou POSIX."""
    return re.split(r"[\\/]", path or "")[-1].rsplit(".", 1)[0]


def _resolve_position(player_rows, population_rows, requested):
    requested = (requested or "").upper()
    counts = Counter(row["team_position"] for row in player_rows if row["team_position"] in POSITIONS)
    pop_counts = Counter(row["team_position"] for row in population_rows if row["team_position"] in POSITIONS)
    available = [
        {"position": position, "games": counts.get(position, 0), "pop_games": pop_counts.get(position, 0)}
        for position in POSITIONS
        if counts.get(position) or pop_counts.get(position)
    ]
    if requested == "ALL":
        return "", available
    if requested in POSITIONS:
        return requested, available
    if counts:
        return counts.most_common(1)[0][0], available
    if pop_counts:
        return pop_counts.most_common(1)[0][0], available
    return "", available


def _lane_opponents(match_ids, position):
    """(match_id, team_id du joueur) -> champion adverse au meme poste."""
    if not position or not match_ids:
        return {}
    opponents = {}
    for row in Participant.objects.filter(match_id__in=match_ids, team_position=position).values(
        "match_id", "team_id", "champion_name"
    ):
        opponents[(row["match_id"], row["team_id"])] = row["champion_name"]
    result = {}
    for (match_id, team_id), champion in opponents.items():
        other_team = 200 if team_id == 100 else 100
        result[(match_id, other_team)] = champion
    return result


def _build_section(rows, catalog, opponents):
    """Comptages builds / matchups / durees pour un groupe de parties."""
    items, boots, keystones, pages, skill_orders, skill_starts = {}, {}, {}, {}, {}, {}
    matchups = {}
    durations = {}
    for row in rows:
        win = row["win"]
        for item in _core_items(row, catalog):
            _count_into(boots if item["boots"] else items, item["id"], win)
        selections = row.get("primary_rune_selections") or []
        if selections:
            _count_into(keystones, selections[0], win)
            _count_into(
                pages,
                f"{row.get('primary_rune_style')}-{selections[0]}-{row.get('secondary_rune_style')}",
                win,
            )
        max_order = _skill_max_order(row.get("skill_order"))
        if max_order:
            _count_into(skill_orders, max_order, win)
        start = _skill_start(row.get("skill_order"))
        if start:
            _count_into(skill_starts, start, win)
        opponent = opponents.get((row["match_id"], row["team_id"]))
        if opponent:
            entry = matchups.setdefault(opponent, _Accumulator())
            entry.add(row)
        _count_into(durations, _bucket_duration(row["match__game_duration"]), win)
    return {
        "items": items,
        "boots": boots,
        "keystones": keystones,
        "pages": pages,
        "skill_orders": skill_orders,
        "skill_starts": skill_starts,
        "matchups": matchups,
        "durations": durations,
    }


def _serialize_matchups(player_matchups, pop_matchups):
    rows = []
    for opponent in set(player_matchups) | set(pop_matchups):
        mine = player_matchups.get(opponent)
        pop = pop_matchups.get(opponent)
        mine_summary = mine.summary() if mine else None
        pop_summary = pop.summary() if pop else None
        rows.append(
            {
                "opponent": opponent,
                "games": mine_summary["games"] if mine_summary else 0,
                "wins": mine_summary["wins"] if mine_summary else 0,
                "winrate": mine_summary["winrate"] if mine_summary else None,
                "kda": mine_summary["metrics"]["kda"] if mine_summary else None,
                "lane_lead": mine_summary["metrics"]["lane_lead"] if mine_summary else None,
                "cs_at_10": mine_summary["metrics"]["cs_at_10"] if mine_summary else None,
                "pop_games": pop_summary["games"] if pop_summary else 0,
                "pop_winrate": pop_summary["winrate"] if pop_summary else None,
                "pop_kda": pop_summary["metrics"]["kda"] if pop_summary else None,
                "pop_lane_lead": pop_summary["metrics"]["lane_lead"] if pop_summary else None,
                "pop_cs_at_10": pop_summary["metrics"]["cs_at_10"] if pop_summary else None,
            }
        )
    rows.sort(key=lambda row: (row["games"], row["pop_games"]), reverse=True)
    return rows


def identity_keys(rows):
    """
    puuid -> cle de joueur unique.

    Riot chiffre le PUUID par cle API : un meme compte peut apparaitre sous plusieurs PUUID.
    On relie les PUUID qui partagent un Riot ID (union-find puuid <-> nom) pour ne compter
    chaque joueur qu'une fois.
    """
    parent = {}

    def find(node):
        parent.setdefault(node, node)
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    def union(left, right):
        root_left, root_right = find(left), find(right)
        if root_left != root_right:
            parent[root_right] = root_left

    for row in rows:
        name = (row.get("riot_name") or "").strip().lower()
        if name:
            union(("puuid", row["puuid"]), ("name", name))
        else:
            find(("puuid", row["puuid"]))

    return {node[1]: find(node) for node in list(parent) if node[0] == "puuid"}


def _group_by_player(rows):
    keys = identity_keys(rows)
    by_player = defaultdict(list)
    for row in rows:
        by_player[keys[row["puuid"]]].append(row)
    return by_player


def _history(rows, opponents, limit=40):
    ordered = sorted(rows, key=lambda row: row["match__game_creation"])[-limit:]
    history = []
    for row in ordered:
        minutes = _minutes(row) or 1
        history.append(
            {
                "match_id": row["match_id"],
                "date": _iso(row),
                "win": row["win"],
                "kills": row["kills"],
                "deaths": row["deaths"],
                "assists": row["assists"],
                "kda": round((row["kills"] + row["assists"]) / max(1, row["deaths"]), 2),
                "cs_per_min": round(_cs(row) / minutes, 2),
                "dpm": round((row["total_damage_dealt_champs"] or 0) / minutes),
                "gpm": round((row["gold_earned"] or 0) / minutes),
                "duration": row["match__game_duration"],
                "opponent": opponents.get((row["match_id"], row["team_id"])),
                "queue": row["match__queue_id"],
            }
        )
    return history


def champion_analysis(champion_name, player_filters, position=None, queue="sr", rival=None, min_games=5):
    """
    Toi vs les autres joueurs de la base sur un champion (et un poste).

    `player_filters` : filtres ORM identifiant le joueur ({"puuid": ...} ou {"riot_name__iexact": ...}).
    `rival` : Riot ID ou PUUID d'un autre joueur a comparer.
    """
    queue_filters, queue_key = queue_filter(queue, default="sr")
    base = Participant.objects.filter(champion_name__iexact=champion_name, **queue_filters)
    all_rows = list(base.values(*ROW_FIELDS, *BUILD_FIELDS))

    player_puuids = set(
        Participant.objects.filter(**player_filters).values_list("puuid", flat=True).distinct()[:5]
    ) if player_filters else set()

    player_rows_all = [row for row in all_rows if row["puuid"] in player_puuids]
    population_rows_all = [row for row in all_rows if row["puuid"] not in player_puuids]
    resolved_position, positions = _resolve_position(player_rows_all, population_rows_all, position)

    if resolved_position:
        player_rows = [row for row in player_rows_all if row["team_position"] == resolved_position]
        population_rows = [row for row in population_rows_all if row["team_position"] == resolved_position]
    else:
        player_rows, population_rows = player_rows_all, population_rows_all

    rival_rows = []
    rival_label = None
    if rival:
        rival_value = rival.strip()
        keys = identity_keys(population_rows)
        rival_keys = {
            keys[row["puuid"]]
            for row in population_rows
            if row["puuid"] == rival_value or (row["riot_name"] or "").lower() == rival_value.lower()
        }
        rival_rows = [row for row in population_rows if keys[row["puuid"]] in rival_keys]
        rival_label = _most_common_name(rival_rows) if rival_rows else rival_value

    catalog = _item_catalog()
    opponents = _lane_opponents([row["match_id"] for row in player_rows + population_rows], resolved_position)

    player_summary = aggregate(player_rows)
    population_summary = aggregate(population_rows)
    rival_summary = aggregate(rival_rows) if rival else None

    by_player = _group_by_player(population_rows)
    qualified = {puuid: rows for puuid, rows in by_player.items() if len(rows) >= min_games}
    if len(qualified) < 10 and min_games > 2:
        qualified = {puuid: rows for puuid, rows in by_player.items() if len(rows) >= 2}
    qualified_summaries = {puuid: aggregate(rows) for puuid, rows in qualified.items()}
    distribution = build_distribution(list(qualified_summaries.values()), player_summary["metrics"])
    rival_distribution = (
        build_distribution(list(qualified_summaries.values()), rival_summary["metrics"]) if rival_summary else None
    )

    leaderboard = []
    for player_key, summary in qualified_summaries.items():
        rows = qualified[player_key]
        latest = max(rows, key=lambda row: row["match__game_creation"])
        leaderboard.append(
            {
                "puuid": latest["puuid"],
                "riot_name": _most_common_name(rows),
                "games": summary["games"],
                "wins": summary["wins"],
                "winrate": summary["winrate"],
                "kda": summary["metrics"]["kda"],
                "cs_per_min": summary["metrics"]["cs_per_min"],
                "dpm": summary["metrics"]["dpm"],
                "kp": summary["metrics"]["kp"],
                "last_played": max(row["match__game_creation"] for row in rows),
            }
        )
    leaderboard.sort(key=lambda entry: (entry["games"], entry["winrate"] or 0), reverse=True)

    player_section = _build_section(player_rows, catalog, opponents)
    population_section = _build_section(population_rows, catalog, opponents)
    player_games = player_summary["games"]
    pop_games = population_summary["games"]
    min_pop = max(2, pop_games // 200)

    def table(key, limit=None):
        return _rate_table(
            player_section[key], player_games, population_section[key], pop_games, limit=limit, min_pop=min_pop
        )

    item_names = {item["id"]: item["name"] for item in catalog.values()}

    def with_item_names(rows):
        for row in rows:
            row["name"] = item_names.get(row["key"], row["key"])
        return rows

    durations = {row["key"]: row for row in table("durations")}

    # Champion.champion_id est la cle numerique Riot ; le nom technique ("MonkeyKing") est celui de l'image.
    champion = (
        Champion.objects.filter(
            Q(image_full__iexact=f"{champion_name}.png")
            | Q(image_full__iendswith=f"\\{champion_name}.png")
            | Q(image_full__iendswith=f"/{champion_name}.png")
            | Q(name__iexact=champion_name)
        )
        .only("id", "image_full", "name", "title", "tags")
        .first()
    )
    canonical = _asset_stem(champion.image_full) if champion else champion_name
    spells = []
    if champion:
        spells = [
            {"key": "QWER"[index], "name": spell.name, "image": _asset_stem(spell.image_full)}
            for index, spell in enumerate(ChampionSpell.objects.filter(champion=champion).order_by("order")[:4])
        ]

    return {
        "champion": {
            "id": canonical,
            "name": champion.name if champion else champion_name,
            "title": champion.title if champion else "",
            "tags": champion.tags if champion else [],
            "spells": spells,
        },
        "queue": queue_key,
        "position": resolved_position,
        "positions": positions,
        "min_games": min_games,
        "metrics": METRIC_DEFINITIONS,
        "player": player_summary,
        "population": {**population_summary, "players": len(by_player), "qualified_players": len(qualified)},
        "rival": {**rival_summary, "riot_name": rival_label, "distribution": rival_distribution} if rival_summary else None,
        "distribution": distribution,
        "matchups": _serialize_matchups(player_section["matchups"], population_section["matchups"])[:40],
        "items": with_item_names(table("items", 14)),
        "boots": with_item_names(table("boots", 6)),
        "keystones": table("keystones", 8),
        "rune_pages": table("pages", 6),
        "skill_orders": table("skill_orders", 6),
        "skill_starts": table("skill_starts", 5),
        "durations": [
            durations.get(bucket) or {"key": bucket, "games": 0, "winrate": None, "pop_games": 0, "pop_winrate": None}
            for bucket in DURATION_BUCKETS
        ],
        "history": _history(player_rows, opponents),
        "rival_history": _history(rival_rows, opponents) if rival else [],
        "leaderboard": leaderboard[:50],
    }


# --------------------------------------------------------------------------- profil joueur

def _champion_population_winrates(champions, queue_filters):
    """Winrate et metriques moyennes de toute la base, par champion (une seule requete agregee)."""
    if not champions:
        return {}
    rows = (
        Participant.objects.filter(champion_name__in=champions, **queue_filters)
        .values("champion_name")
        .annotate(
            games=Count("id"),
            wins=Count("id", filter=Q(win=True)),
            kills=Sum("kills"),
            deaths=Sum("deaths"),
            assists=Sum("assists"),
            cs=Sum("total_minions_killed") + Sum("neutral_minions_killed"),
            damage=Sum("total_damage_dealt_champs"),
            seconds=Sum("time_played"),
        )
        .order_by()
    )
    result = {}
    for row in rows:
        minutes = (row["seconds"] or 0) / 60 or 1
        result[row["champion_name"]] = {
            "games": row["games"],
            "winrate": _winrate(row["wins"], row["games"]),
            "kda": round(((row["kills"] or 0) + (row["assists"] or 0)) / max(1, row["deaths"] or 0), 2),
            "cs_per_min": round((row["cs"] or 0) / minutes, 2),
            "dpm": round((row["damage"] or 0) / minutes),
        }
    return result


def _role_population(queue_filters):
    """Moyenne de la base par poste, pour situer le joueur ("toi vs moyenne du poste")."""
    rows = (
        Participant.objects.filter(team_position__in=POSITIONS, **queue_filters)
        .values("team_position")
        .annotate(
            games=Count("id"),
            wins=Count("id", filter=Q(win=True)),
            kills=Sum("kills"),
            deaths=Sum("deaths"),
            assists=Sum("assists"),
            cs=Sum("total_minions_killed") + Sum("neutral_minions_killed"),
            gold=Sum("gold_earned"),
            damage=Sum("total_damage_dealt_champs"),
            vision=Sum("vision_score"),
            seconds=Sum("time_played"),
            kp=Avg("kill_participation"),
            damage_share=Avg("team_damage_percentage"),
            solo_kills=Avg("solo_kills"),
            lane_lead=Avg("laning_phase_gold_exp_advantage"),
            control_wards=Avg("control_wards_placed"),
        )
        .order_by()
    )
    result = {}
    for row in rows:
        minutes = (row["seconds"] or 0) / 60 or 1
        games = row["games"] or 1
        result[row["team_position"]] = {
            "games": row["games"],
            "metrics": {
                "winrate": _winrate(row["wins"], row["games"]),
                "kda": round(((row["kills"] or 0) + (row["assists"] or 0)) / max(1, row["deaths"] or 0), 3),
                "kills": round((row["kills"] or 0) / games, 3),
                "deaths": round((row["deaths"] or 0) / games, 3),
                "assists": round((row["assists"] or 0) / games, 3),
                "cs_per_min": round((row["cs"] or 0) / minutes, 3),
                "gpm": round((row["gold"] or 0) / minutes, 3),
                "dpm": round((row["damage"] or 0) / minutes, 3),
                "vision_per_min": round((row["vision"] or 0) / minutes, 3),
                "kp": round(row["kp"] * 100, 3) if row["kp"] is not None else None,
                "damage_share": round(row["damage_share"] * 100, 3) if row["damage_share"] is not None else None,
                "solo_kills": round(row["solo_kills"], 3) if row["solo_kills"] is not None else None,
                "lane_lead": round(row["lane_lead"] * 100, 3) if row["lane_lead"] is not None else None,
                "control_wards": round(row["control_wards"], 3) if row["control_wards"] is not None else None,
            },
        }
    return result


def _records(rows):
    def best(key_fn, label, fmt, reverse=True):
        candidates = [row for row in rows if key_fn(row) is not None]
        if not candidates:
            return None
        row = max(candidates, key=key_fn) if reverse else min(candidates, key=key_fn)
        return {
            "label": label,
            "value": round(key_fn(row), 2),
            "format": fmt,
            "champion": row["champion_name"],
            "match_id": row["match_id"],
            "date": _iso(row),
            "win": row["win"],
        }

    def kda(row):
        return (row["kills"] + row["assists"]) / max(1, row["deaths"])

    def per_min(getter):
        def compute(row):
            minutes = _minutes(row)
            return getter(row) / minutes if minutes and minutes >= 10 else None
        return compute

    # Arena / Swarm faussent les records (centaines de CS, champions speciaux)
    rows = [row for row in rows if row["match__queue_id"] not in NON_STANDARD_QUEUES]
    records = [
        best(lambda r: r["kills"], "Plus de kills", "int"),
        best(lambda r: r["assists"], "Plus d'assists", "int"),
        best(kda, "Meilleur KDA", "ratio"),
        best(lambda r: r["total_damage_dealt_champs"], "Plus de dégâts", "int"),
        best(per_min(_cs), "Meilleur CS / min", "dec2"),
        best(lambda r: r["vision_score"], "Meilleur score de vision", "int"),
        best(lambda r: r["solo_kills"], "Plus de solo kills", "int"),
        best(lambda r: r["match__game_duration"] / 60, "Partie la plus longue", "minutes"),
        best(lambda r: r["deaths"], "Plus de morts", "int"),
    ]
    return [record for record in records if record]


def _streak(rows):
    ordered = sorted(rows, key=lambda row: row["match__game_creation"], reverse=True)
    if not ordered:
        return None
    first = ordered[0]["win"]
    length = 0
    for row in ordered:
        if row["win"] != first:
            break
        length += 1
    return {"type": "win" if first else "loss", "length": length}


def _duos(rows, player_puuids, limit=12):
    match_team = {(row["match_id"], row["team_id"]): row["win"] for row in rows}
    if not match_team:
        return []
    mates = defaultdict(
        lambda: {"games": 0, "wins": 0, "names": Counter(), "last": 0, "champions": Counter(), "puuid": None}
    )
    match_ids = list({match_id for match_id, _ in match_team})
    teammates = [
        row
        for row in Participant.objects.filter(match_id__in=match_ids)
        .exclude(puuid__in=player_puuids)
        .values("match_id", "team_id", "puuid", "riot_name", "champion_name", "match__game_creation")
        if (row["match_id"], row["team_id"]) in match_team
    ]
    keys = identity_keys(teammates)
    for row in teammates:
        win = match_team[(row["match_id"], row["team_id"])]
        entry = mates[keys[row["puuid"]]]
        if row["match__game_creation"] >= entry["last"]:
            entry["puuid"] = row["puuid"]
        entry["games"] += 1
        entry["wins"] += 1 if win else 0
        entry["names"][row["riot_name"]] += 1
        entry["champions"][row["champion_name"]] += 1
        entry["last"] = max(entry["last"], row["match__game_creation"])
    result = [
        {
            "puuid": entry["puuid"],
            "riot_name": entry["names"].most_common(1)[0][0],
            "games": entry["games"],
            "wins": entry["wins"],
            "winrate": _winrate(entry["wins"], entry["games"]),
            "top_champion": entry["champions"].most_common(1)[0][0],
            "last_played": entry["last"],
        }
        for entry in mates.values()
        if entry["games"] >= 3
    ]
    result.sort(key=lambda entry: entry["games"], reverse=True)
    return result[:limit]


def player_profile(player_filters, queue="all"):
    queue_filters, queue_key = queue_filter(queue, default="all")
    rows = list(Participant.objects.filter(**player_filters, **queue_filters).values(*ROW_FIELDS))
    if not rows:
        return {"queue": queue_key, "summary": None}

    player_puuids = {row["puuid"] for row in rows}
    summary = aggregate(rows)
    total_seconds = sum(row["time_played"] or row["match__game_duration"] or 0 for row in rows)
    dates = [_date_of(row) for row in rows]
    summary.update(
        {
            "time_played_hours": round(total_seconds / 3600, 1),
            "first_match": min(dates).isoformat(),
            "last_match": max(dates).isoformat(),
            "riot_name": _most_common_name(rows),
            "streak": _streak(rows),
        }
    )

    # --- postes
    by_role = defaultdict(list)
    for row in rows:
        if row["team_position"] in POSITIONS:
            by_role[row["team_position"]].append(row)
    role_population = _role_population(queue_filters if queue_key != "all" else {"match__queue_id__in": QUEUE_GROUPS["sr"]})
    roles = []
    for position in POSITIONS:
        role_rows = by_role.get(position)
        if not role_rows:
            continue
        role_summary = aggregate(role_rows)
        roles.append(
            {
                "position": position,
                **role_summary,
                "share": round(len(role_rows) / len(rows) * 100, 1),
                "population": role_population.get(position),
            }
        )

    # --- champions
    by_champion = defaultdict(list)
    for row in rows:
        by_champion[row["champion_name"]].append(row)
    pop_champions = _champion_population_winrates(
        list(by_champion), queue_filters if queue_key != "all" else {"match__queue_id__in": QUEUE_GROUPS["sr"]}
    )
    champions = []
    for champion, champion_rows in by_champion.items():
        champion_summary = aggregate(champion_rows)
        positions = Counter(row["team_position"] for row in champion_rows if row["team_position"] in POSITIONS)
        champions.append(
            {
                "champion": champion,
                **champion_summary,
                "main_position": positions.most_common(1)[0][0] if positions else "",
                "last_played": max(row["match__game_creation"] for row in champion_rows),
                "population": pop_champions.get(champion),
            }
        )
    champions.sort(key=lambda entry: entry["games"], reverse=True)

    # --- activite (heatmap facon rewind) : 53 semaines jusqu'au dernier match
    last_day = max(dates).date()
    first_day = last_day - timedelta(days=370)
    activity = defaultdict(lambda: [0, 0, 0])
    hours = [[0, 0] for _ in range(24)]
    weekdays = [[0, 0] for _ in range(7)]
    months = defaultdict(lambda: [0, 0])
    for row, date in zip(rows, dates):
        day = date.date()
        if day >= first_day:
            entry = activity[day.isoformat()]
            entry[0] += 1
            entry[1] += 1 if row["win"] else 0
            entry[2] += row["time_played"] or 0
        hours[date.hour][0] += 1
        hours[date.hour][1] += 1 if row["win"] else 0
        weekdays[date.weekday()][0] += 1
        weekdays[date.weekday()][1] += 1 if row["win"] else 0
        month = months[date.strftime("%Y-%m")]
        month[0] += 1
        month[1] += 1 if row["win"] else 0

    return {
        "queue": queue_key,
        "metrics": METRIC_DEFINITIONS,
        "summary": summary,
        "roles": roles,
        "champions": champions,
        "activity": {
            "start": first_day.isoformat(),
            "end": last_day.isoformat(),
            "days": [
                {"date": day, "games": games, "wins": wins, "minutes": round(seconds / 60)}
                for day, (games, wins, seconds) in sorted(activity.items())
            ],
        },
        "hours": [{"hour": hour, "games": g, "winrate": _winrate(w, g)} for hour, (g, w) in enumerate(hours)],
        "weekdays": [{"day": day, "games": g, "winrate": _winrate(w, g)} for day, (g, w) in enumerate(weekdays)],
        "months": [{"month": month, "games": g, "winrate": _winrate(w, g)} for month, (g, w) in sorted(months.items())],
        "records": _records(rows),
        "duos": _duos(rows, player_puuids),
    }
