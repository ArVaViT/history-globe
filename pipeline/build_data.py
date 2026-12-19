# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under section 7: see LICENSING.md

"""Build the map data for apps/web from dated snapshots of allowlisted datasets.

Standard library only (ADR 0020).
Every dataset is checked against the licence allowlist (ADR 0008) and recorded with its
snapshot date and hash in the output manifest.

Usage: python3 -m pipeline.build_data
"""

from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import math
import pathlib
import re
import urllib.parse
import zipfile

from pipeline.bible_books import OSIS_ORDER
from pipeline.geo import BBOX, great_circle_km, simplify
from pipeline.net import get, wikidata_get

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "pipeline" / ".cache"
OUT = ROOT / "apps" / "web" / "public" / "data"

ALLOWED_LICENSES = {"CC0-1.0", "PD", "CC-BY-3.0", "CC-BY-4.0", "ODC-BY-1.0"}

# The upstream files are read at one commit each, with the hash of what is read
# (pipeline/sources.json): a change upstream, or on the way, never reaches a release
# unnoticed. `python3 -m pipeline.pin_sources` moves a pin to the latest commit.
PINS_FILE = ROOT / "pipeline" / "sources.json"
PINS: dict[str, dict] = {k: v for k, v in json.loads(PINS_FILE.read_text(encoding="utf-8")).items() if k != "_"}


def pinned_url(name: str) -> str:
    p = PINS[name]
    return f"https://raw.githubusercontent.com/{p['repo']}/{p['commit']}/{urllib.parse.quote(p['path'])}"


def pinned(name: str, license: str, credit: str, **extra: object) -> dict:
    return {"file": PINS[name]["file"], "url": pinned_url(name), "license": license, "credit": credit, **extra}


NATURAL_EARTH = "Made with Natural Earth"
SOURCES = {
    "openbible": pinned("openbible", "CC-BY-4.0", "OpenBible.info Bible Geocoding Data, CC BY 4.0"),
    # Modern locations behind each ancient point: read only to learn where a coordinate
    # came from, so that points copied from OSM or Google can be dropped (ADR 0008).
    "openbible_modern": pinned("openbible_modern", "CC-BY-4.0", "OpenBible.info Bible Geocoding Data, CC BY 4.0"),
    "cliopatria": pinned(
        "cliopatria",
        "CC-BY-4.0",
        "Cliopatria, Seshat Global History Databank, CC BY 4.0",
        zip_member=PINS["cliopatria"]["zip_member"],
    ),
    "wikidata_coords": {
        "file": "wikidata-coords.json",
        "url": "https://www.wikidata.org/w/api.php (wbgetentities, P625)",
        "license": "CC0-1.0",
        "credit": "Wikidata, CC0",
        "generated": True,
    },
    "natural_earth_ocean": pinned("natural_earth_ocean", "PD", NATURAL_EARTH),
    "natural_earth_ocean_10m": pinned("natural_earth_ocean_10m", "PD", NATURAL_EARTH),
    "natural_earth_lakes": pinned("natural_earth_lakes", "PD", NATURAL_EARTH),
    "natural_earth_lakes_10m": pinned("natural_earth_lakes_10m", "PD", NATURAL_EARTH),
    "natural_earth_rivers": pinned("natural_earth_rivers", "PD", NATURAL_EARTH),
    # The land behind the tours' pictures (scripts/tour-images.mjs).
    "natural_earth_land": pinned("natural_earth_land", "PD", NATURAL_EARTH),
    # People and their places (pipeline/people), never redistributed raw: its header asks
    # not to.
    "stepbible_tipnr": pinned(
        "stepbible_tipnr",
        "CC-BY-4.0",
        "People and family links: STEP Bible (www.STEPBible.org), CC BY 4.0, modified",
    ),
}

# Sources the other steps of the build read, each pinned where it is read. They are held to
# the same allowlist as SOURCES and listed beside them in the manifest, so that one registry
# names every source the data comes from (ADR 0008). The Bibles are public domain, checked in
# scripts/bible-text.test.ts; the photos by their schema (content/photos.yaml).
OTHER_SOURCES = {
    "itinere": {
        "license": "CC-BY-4.0",
        "credit": "Roman roads: Itiner-e (de Soto, Pažout, Brughmans et al. 2025), v1.3, CC BY 4.0, modified",
        "url": "https://doi.org/10.5281/zenodo.17122148",
        "read_by": "pipeline/roads/fetch.py (MD5 pinned)",
    },
    "riveratlas": {
        "license": "CC-BY-4.0",
        "credit": "Rivers of the Bible: RiverATLAS v1.0 (Linke et al. 2019), CC BY 4.0, geometry only",
        "url": "https://doi.org/10.6084/m9.figshare.9890531",
        "read_by": "pipeline/rivers/riveratlas_rivers.py (run by hand, output in git)",
    },
    "pleiades": {
        "license": "CC-BY-3.0",
        "credit": "Roger Bagnall et al. (eds.), Pleiades: A Gazetteer of Past Places (ISAW, NYU, and the Ancient World Mapping Center), CC BY 3.0, modified",
        "url": "https://pleiades.stoa.org",
        "read_by": "content/pleiades.json, content/ancient-sites.json",
    },
    "orbis": {
        "license": "CC-BY-3.0",
        "credit": "Travel times: ORBIS (v2) Network Edge and Node Tables (Meeks, Scheidel, Weiland and Arcenas 2014), Stanford Digital Repository, CC BY 3.0",
        "url": "https://purl.stanford.edu/mn425tz9757",
        "read_by": "pipeline/orbis/build.py (SHA-256 pinned, output in git: content/orbis-graph.json)",
    },
}


def check_licences(*registries: dict) -> None:
    """Stop before anything is built when a source's licence is not on the allowlist: the
    check in fetch() sees only what is fetched, and only when it is."""
    for registry in registries:
        for name, src in registry.items():
            if src["license"] not in ALLOWED_LICENSES:
                raise SystemExit(f"{name}: licence {src['license']} is not on the allowlist (ADR 0008)")


# The period of the map, 3500 BC to AD 1300 in astronomical years (ADR 0003), as the engine
# has it (packages/core/src/engine.ts).
YEAR_MIN, YEAR_MAX = -3499, 1300

# Tagged as lakes by Natural Earth, but created in the 20th century (the 1:50m and the 1:10m
# names: "Razzaza Lake" is "Lake Razazah" at 1:10m).
MODERN_LAKES = {"Lake Tharthar", "Razzaza Lake", "Lake Razazah", "Koka Reservoir"}
# Reservoirs the 1:10m lakes tag as unnamed lakes (ne_id): Kaniv on the Dnieper, Valdecañas on
# the Tagus, Goczałkowice on the Vistula, Mangla on the Jhelum, and one in Podolia (27.5°E
# 49.4°N, where no natural lake of its size lies).
UNNAMED_RESERVOIRS = {1159116539, 1159115993, 1159115973, 1159117449, 1159117327}


def natural_lakes(lakes: dict) -> list:
    """The lakes of a Natural Earth file that stood in antiquity: no reservoirs."""
    return [
        f
        for f in lakes["features"]
        if f["properties"].get("featurecla") != "Reservoir"
        and f["properties"].get("name") not in MODERN_LAKES
        and f["properties"].get("ne_id") not in UNNAMED_RESERVOIRS
    ]


TAG_RE = re.compile(r"<[^>]+>")

NT_BOOKS = {
    "Matt", "Mark", "Luke", "John", "Acts", "Rom", "1Cor", "2Cor", "Gal", "Eph", "Phil",
    "Col", "1Thess", "2Thess", "1Tim", "2Tim", "Titus", "Phlm", "Heb", "Jas", "1Pet",
    "2Pet", "1John", "2John", "3John", "Jude", "Rev",
}


def wikidata_coords(qids: list[str]) -> dict[str, list[float]]:
    """Coordinates (P625) for Wikidata items, cached. Wikidata is CC0 (ADR 0008)."""
    path = CACHE / SOURCES["wikidata_coords"]["file"]
    cache: dict[str, list[float] | None] = json.loads(path.read_text()) if path.exists() else {}
    missing = [q for q in qids if q not in cache]
    if not missing:
        return {q: c for q, c in cache.items() if c}
    for i in range(0, len(missing), 50):
        batch = missing[i : i + 50]
        url = (
            "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids="
            + "|".join(batch)
        )
        entities = wikidata_get(url).get("entities", {})
        for q in batch:
            claims = entities.get(q, {}).get("claims", {}).get("P625", [])
            value = claims[0]["mainsnak"].get("datavalue", {}).get("value") if claims else None
            cache[q] = [round(value["longitude"], 5), round(value["latitude"], 5)] if value else None
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(cache, indent=0, sort_keys=True))
    return {q: c for q, c in cache.items() if c}


def fetch(name: str, sources: dict | None = None, pins: dict | None = None) -> pathlib.Path:
    """The cached file of a source, downloaded at its pinned commit when absent, and checked
    against its pinned hash either way: a file that does not hash so is removed and stops
    the build, whether it came from the network just now or sat in the cache."""
    src = (sources or SOURCES)[name]
    pin = (pins if pins is not None else PINS).get(name)
    if src["license"] not in ALLOWED_LICENSES:
        raise SystemExit(f"{name}: licence {src['license']} is not on the allowlist (ADR 0008)")
    path = CACHE / src["file"]
    if src.get("generated"):
        return path
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print(f"downloading {name} …")
        body = get(src["url"])
        if "zip_member" in src:
            with zipfile.ZipFile(io.BytesIO(body)) as z:
                body = z.read(src["zip_member"])
        path.write_bytes(body)
    if pin and (got := sha256(path)) != pin["sha256"]:
        path.unlink()
        raise SystemExit(
            f"{name}: {path.name} hashes to {got[:12]}…, pipeline/sources.json expects "
            f"{pin['sha256'][:12]}…; the file is removed. If upstream has changed on purpose, "
            f"run `python3 -m pipeline.pin_sources {name}` and review the data checks."
        )
    return path


def sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def in_bbox(xs: list[float], ys: list[float]) -> bool:
    return not (max(xs) < BBOX[0] or min(xs) > BBOX[2] or max(ys) < BBOX[1] or min(ys) > BBOX[3])


# --- places ------------------------------------------------------------------------


# Coordinate origins we may not redistribute: OSM is ODbL, Google forbids extraction.
BANNED_COORD_SOURCES = {"osm", "osm_group", "google_maps", "google_books", "google_earth_community"}


def load_modern() -> dict[str, dict]:
    return {m["id"]: m for m in map(json.loads, fetch("openbible_modern").open(encoding="utf-8"))}


def parse_lonlat(lonlat: str) -> tuple[float, float]:
    """OpenBible's "lon,lat"."""
    lon, lat = lonlat.split(",")
    return float(lon), float(lat)


def lonlat_key(lonlat: str) -> tuple[float, ...]:
    return tuple(round(v, 5) for v in parse_lonlat(lonlat))


def source_banned(m: dict) -> bool:
    cs = m.get("coordinates_source") or {}
    return cs.get("type") in BANNED_COORD_SOURCES or cs.get("geometry_credit") == "osm"


def banned_lonlats(modern: dict[str, dict]) -> set[tuple[float, ...]]:
    """Coordinates OpenBible took from OSM or Google. Some locations without a source of
    their own repeat such a coordinate digit for digit: they are copies and banned too."""
    return {lonlat_key(m["lonlat"]) for m in modern.values() if m.get("lonlat") and source_banned(m)}


def coord_banned(resolution: dict, modern: dict[str, dict], banned: set[tuple[float, ...]]) -> bool:
    """True when the point is copied from, or computed from, OSM or Google (ADR 0008).

    Three ways in: the modern location's own coordinates were taken from OSM or Google;
    the point repeats such a coordinate exactly; or the point was computed (not copied from that location) while an OSM geometry
    is attached, i.e. it is a representative point or centre of an OSM polygon. An OSM
    outline next to a point that came from elsewhere does not taint the point.
    """
    basis = modern.get(resolution.get("modern_basis_id", "")) or {}
    if source_banned(basis) or lonlat_key(resolution["lonlat"]) in banned:
        return True
    roles = resolution.get("geojson_roles", {})
    osm_geometry = any(isinstance(v, dict) and v.get("geometry_credit") == "osm" for v in roles.values())
    return osm_geometry and resolution.get("lonlat") != basis.get("lonlat")


def first_point(ident: dict) -> dict | None:
    return next((x for x in ident.get("resolutions", []) if x.get("lonlat")), None)


def assert_no_banned_points(collections: dict[str, dict], modern: dict[str, dict]) -> None:
    """Independent licence lock (ADR 0008): no shipped point sits on a coordinate that
    OpenBible took from OSM or Google, whatever path the filters above let it through."""
    banned = banned_lonlats(modern)
    hits = [
        f"{name}: {f['properties'].get('id') or f['properties'].get('place')} at {f['geometry']['coordinates']}"
        for name, fc in collections.items()
        for f in fc["features"]
        if tuple(f["geometry"]["coordinates"]) in banned
    ]
    if hits:
        raise SystemExit("points copied from OSM or Google (ADR 0008):\n" + "\n".join(hits[:20]))


def where_props(label: dict) -> dict:
    extra = {f"where_{k}": label[k] for k in ("tpl", "ref", "ref_text", "n", "unit") if k in label}
    return {"where": label["label"], **extra}


def rank_of(weighted_mentions: int) -> int:
    return 0 if weighted_mentions >= 40 else 1 if weighted_mentions >= 10 else 2 if weighted_mentions >= 3 else 3


FAME_FILE = ROOT / "content" / "fame.json"


def fame_rank(links: int) -> int:
    """The rank a town's fame alone earns it: the Wikipedia articles of its Wikidata item, if
    that item is the ancient place (content/fame.json, pipeline/ancient/fame.py). Carthage,
    Sparta and Ur are barely named in the Bible, yet a map of their world without them at a
    region's view is wrong. Calibrated on the Bible's own places: a rank-1 place has a median
    of 24 articles, a rank-2 one 11; the bars are higher, so only the clearly famous rise."""
    return 1 if links >= 60 else 2 if links >= 25 else 3


def move_points(feats: list[dict], same_as: dict[str, str]) -> int:
    """Put a place on another record's point (content/place-points.json, `same_as`).

    OpenBible says the place is "another name for" the other, but resolves each record one
    hop, to the other's best modern candidate, so the two end on different sites (Dimonah
    63 km from Dibon of Judah, in Moab; docs/crosswalk/their-errors.md, O6). One place, one
    point: the other record's, which passed the licence filter like any shipped point. A
    target that is itself moved is followed to the end of the chain (Bealoth → Baalath-beer
    → Ramah of the Negeb), so the order of the file does not matter.

    A moved place whose "where it is today" only points at another record ("same place as
    Bealoth") takes the target's too: one point, one modern site (Baalath-beer: Tel Ira). A
    place that names its own modern site keeps it.
    """
    by_id = {f["properties"]["id"]: f for f in feats}
    for pid, target in same_as.items():
        seen = {pid}
        while target in same_as:
            if target in seen:
                raise SystemExit(f"place-points: same_as of {pid} runs in a circle")
            seen.add(target)
            target = same_as[target]
        if pid not in by_id or target not in by_id:
            raise SystemExit(f"place-points: {pid} or its same_as {target} is not in the build")
        by_id[pid]["geometry"]["coordinates"] = list(by_id[target]["geometry"]["coordinates"])
        by_id[pid]["properties"]["coord"] = by_id[target]["properties"]["coord"]
        own, to = by_id[pid]["properties"], by_id[target]["properties"]
        if own.get("where_tpl") in CROSS_REFERENCES and to.get("where_tpl") not in CROSS_REFERENCES:
            for k in [k for k in own if k == "where" or k.startswith("where_")]:
                del own[k]
            own.update({k: v for k, v in to.items() if k == "where" or k.startswith("where_")})
    return len(same_as)


# "Where it is today" templates that name another record of ours, not a modern site.
CROSS_REFERENCES = ("same", "same_name")


def pick_site(record: dict, sites: dict[str, str] | None) -> dict | None:
    """The identification to show for a place (content/place-points.json, `site`).

    `site` names one of OpenBible's modern locations for the place, chosen over its first
    identification where the majority of the atlases and reference works is elsewhere
    (docs/crosswalk/their-errors.md, "decided by the majority"). The point, its confidence
    and the "where it is today" line all come from that identification, so the card stays
    consistent; the candidates of sites.geojson are unchanged. A location OpenBible does not
    list for the place stops the build: the file is a choice among its candidates, not a
    coordinate of our own.
    """
    want = (sites or {}).get(record["id"])
    if want is None:
        return None
    for ident in record.get("identifications") or []:
        if ident.get("id_source") == "modern" and ident.get("id") == want and first_point(ident):
            return ident
    raise SystemExit(f"place-points: {record['id']} has no identification with the modern location {want}")


def load_aliases(path: pathlib.Path) -> dict[str, str]:
    """content/place-aliases.json: a retired record → the place it is merged into (ADR 0022)."""
    aliases = {pid: o["into"] for pid, o in json.loads(path.read_text(encoding="utf-8"))["places"].items()}
    for pid, into in aliases.items():
        if into in aliases:
            raise SystemExit(f"place-aliases: {pid} is merged into {into}, which is merged itself")
        if pid == into:
            raise SystemExit(f"place-aliases: {pid} is merged into itself")
    return aliases


def osis_key(osis: str) -> tuple[int, int, int]:
    """A verse's place in the Bible, for a merged list of verses."""
    book, chapter, verse = (osis.split(".") + ["0", "0"])[:3]
    rank = OSIS_ORDER.index(book) if book in OSIS_ORDER else len(OSIS_ORDER)
    return rank, int(chapter or 0), int(verse or 0)


def merge_aliases(records: list[dict], aliases: dict[str, str]) -> tuple[list[dict], dict[str, list[str]]]:
    """One place for each pair OpenBible keeps twice (content/place-aliases.json, ADR 0022).

    The retired record leaves the build; its verses join the place's, each once, in the
    order of the Bible, so no verse is dropped. The place keeps its own identifications:
    the retired record's are OpenBible's alternative for those few verses, outvoted by
    "another name for" the place itself. Returns the records and, per place, its aliases.
    """
    by_id = {r["id"]: r for r in records}
    missing = sorted(k for pair in aliases.items() for k in pair if k not in by_id)
    if missing:
        raise SystemExit(f"place-aliases: not in OpenBible's records: {', '.join(missing)}")
    merged: dict[str, list[str]] = {}
    for pid, into in sorted(aliases.items()):
        target = by_id[into]
        seen = {v["osis"] for v in target.get("verses", [])}
        extra = [v for v in by_id[pid].get("verses", []) if v["osis"] not in seen]
        target["verses"] = sorted([*target.get("verses", []), *extra], key=lambda v: osis_key(v["osis"]))
        merged.setdefault(into, []).append(pid)
    return [r for r in records if r["id"] not in aliases], merged


def retarget_refs(collections: list[dict], aliases: dict[str, str]) -> None:
    """A label that names a retired record ("same place as Ai") names the place it is now."""
    for fc in collections:
        for f in fc["features"]:
            props = f["properties"]
            for key in ("ref", "where_ref"):
                if props.get(key) in aliases:
                    props[key] = aliases[props[key]]


POINT_KEYS = ("same_as", "site", "wikidata")


def load_place_points(path: pathlib.Path) -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    """`same_as`, `site` and `wikidata` of content/place-points.json: one of them per place."""
    chosen: tuple[dict[str, str], dict[str, str], dict[str, str]] = ({}, {}, {})
    for pid, o in json.loads(path.read_text(encoding="utf-8"))["places"].items():
        keys = [k for k in POINT_KEYS if k in o]
        if len(keys) != 1:
            raise SystemExit(f"place-points: {pid} needs exactly one of {', '.join(POINT_KEYS)}")
        chosen[POINT_KEYS.index(keys[0])][pid] = o[keys[0]]
    return chosen


def build_places(
    records: list[dict],
    modern: dict[str, dict],
    sites_per_place: dict[str, tuple[int, bool]],
    river_places: set[str],
    same_as: dict[str, str] | None = None,
    sites: dict[str, str] | None = None,
    items: dict[str, str] | None = None,
    fame: dict[str, int] | None = None,
    region_points: dict[str, list[float]] | None = None,
    articles: set[str] | None = None,
) -> tuple[dict, dict, list[str]]:
    """`items` is each place's Wikidata item as content/wikidata.json has it: OpenBible's
    links checked against Wikidata, so a point or a rank never comes from another place's
    item. `fame` is the Wikipedia articles of an item (content/fame.json, fame_rank).
    `region_points` is the Wikidata point of a land OpenBible puts on a city's point
    (content/place-points.json, `wikidata`: Judea on Jerusalem), already fetched.
    `articles` is the places with an article (content/articles), which keep their label."""
    items, fame, region_points = items or {}, fame or {}, region_points or {}

    def shown(r: dict) -> dict | None:
        ids = r.get("identifications") or []
        return pick_site(r, sites) or (ids[0] if ids else None)

    def top_point(r: dict) -> dict | None:
        ident = shown(r)
        return first_point(ident) if ident else None

    banned = banned_lonlats(modern)
    banned_qids = [q for r in records if (res := top_point(r)) and coord_banned(res, modern, banned) and (q := items.get(r["id"]))]
    replacements = wikidata_coords(banned_qids)
    feats, excluded, replaced, no_point = [], [], 0, 0
    for r in records:
        res = top_point(r)
        if res is None:
            no_point += 1
            continue
        ident = shown(r)
        coord_source = "openbible"
        if r["id"] in region_points:
            lon, lat = region_points[r["id"]]
            if (round(lon, 5), round(lat, 5)) in banned:
                raise SystemExit(f"place-points: the Wikidata point of {r['id']} is one we may not ship (ADR 0008)")
            coord_source = "wikidata"
        elif coord_banned(res, modern, banned):
            if r["id"] in (sites or {}):
                raise SystemExit(f"place-points: the site chosen for {r['id']} is a point we may not ship (ADR 0008)")
            q = items.get(r["id"])
            # A Wikidata coordinate identical to the banned one was copied from it: drop too.
            if q and q in replacements and tuple(replacements[q]) not in banned:
                lon, lat = replacements[q]
                coord_source = "wikidata"
                replaced += 1
            else:
                excluded.append(r["id"])
                continue
        else:
            lon, lat = parse_lonlat(res["lonlat"])
        verses = r.get("verses", [])
        nt = sum(1 for v in verses if v["osis"].split(".")[0] in NT_BOOKS)
        base = ENGLISH_NAMES.get(r["id"], NUMBER_SUFFIX.sub("", r["friendly_id"]))
        mentions = len(verses) - nt + 3 * nt
        rank = rank_of(mentions)
        kind = place_kind(r.get("types"))
        disputed = sites_per_place.get(r["id"], (0, False))[1]
        # Fame lifts a town, never lowers one; a disputed point is not made louder.
        by_fame = fame_rank(fame.get(items.get(r["id"], ""), 0)) if kind == "settlement" and not disputed else 3
        weight = max(mentions, 10 if by_fame == 1 else 3) if by_fame < rank else None
        rank = min(rank, by_fame)
        feats.append({
            "type": "Feature",
            "id": len(feats),
            "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
            "properties": {
                "id": r["id"],
                "name": base,
                "kind": kind,
                # Candidate sites shipped in sites.geojson: 0 when fewer than two.
                "sites": sites_per_place.get(r["id"], (0, False))[0],
                "disputed": disputed,
                # OpenBible's score of the identification shown, 0–1000: how sure the card
                # may sound about a place that is not disputed.
                **({"confidence": c} if (c := identification_confidence(ident)) is not None else {}),
                "verses": len(verses),
                "nt": nt,
                "ot": len(verses) - nt,
                # 0 = most important. Used for label priority and zoom thresholds. The New
                # Testament is about a third of the Old: its mentions weigh three times, so
                # Athens or Philippi are not ranked below a village named in two lists.
                "rank": rank,
                # The order among marks where fame raised the rank (style PLACE_ORDER reads
                # it before the verses): Carthage with no verse would give way to any village.
                **({"weight": weight} if weight is not None else {}),
                # Where it is today, as the best identification words it. "Same place as X"
                # says nothing a reader can use there: the card lists the candidates.
                **where_props(site_label(ident.get("description", ""), base)),
                # Every verse: the card opens the full list on demand ("N more").
                "osis": [v["osis"] for v in verses],
                "coord": coord_source,
                # Drawn as a river line with its own label: no second label at the point.
                **({"line": True} if r["id"] in river_places else {}),
            },
        })
    moved = move_points(feats, same_as or {})
    # OpenBible splits one location into several records by referent (Bethel 1 and 2 on one
    # point). On the map they would print the same name twice: only the most mentioned of
    # each name at a point keeps its label; the others are marked `dup` and keep their dot.
    # A record with an article keeps it before one with more verses: its page and address
    # stay when a merge (ADR 0022) gives its namesake more verses (the Migdol of the Exodus).
    groups: dict[tuple, list[dict]] = {}
    for f in feats:
        groups.setdefault((*f["geometry"]["coordinates"], f["properties"]["name"]), []).append(f)
    duplicates = 0
    for group in groups.values():
        group.sort(key=lambda f: (f["properties"]["id"] not in (articles or set()), -f["properties"]["verses"]))
        for f in group[1:]:
            f["properties"]["dup"] = True
            duplicates += 1
        # The label stands for all of them: it takes the rank fame gave one of them (Ur the land,
        # in four verses, carries the fame of Ur the city on its point).
        best = min(group, key=lambda f: f["properties"]["rank"])["properties"]
        head = group[0]["properties"]
        if best is not head and "weight" in best and best["rank"] < head["rank"]:
            head["rank"] = best["rank"]
            head["weight"] = max(head["verses"], best.get("weight", 0))
    stats = {
        "places": len(feats),
        "same_name_same_point_unlabelled": duplicates,
        "banned_points_replaced_from_wikidata": replaced,
        "excluded_banned_coordinates": len(excluded),
        "without_point": no_point,
        "points_moved_to_same_place": moved,
    }
    return {"type": "FeatureCollection", "features": feats}, stats, excluded


# --- polities ----------------------------------------------------------------------


def thin(ring: list[list[float]], eps: float = 0.02) -> list[list[float]] | None:
    out = [ring[0]]
    for x, y in ring[1:-1]:
        px, py = out[-1]
        if abs(x - px) > eps or abs(y - py) > eps:
            out.append([round(x, COORD_DECIMALS), round(y, COORD_DECIMALS)])
    out.append(ring[-1])
    return out if len(out) >= 4 else None


def ring_area_centroid(ring: list[list[float]]) -> tuple[float, float, float]:
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        f = x0 * y1 - x1 * y0
        a += f
        cx += (x0 + x1) * f
        cy += (y0 + y1) * f
    if abs(a) < 1e-12:
        return 0.0, ring[0][0], ring[0][1]
    return abs(a) / 2, cx / (3 * a), cy / (3 * a)


def point_in_ring(x: float, y: float, ring: list[list[float]]) -> bool:
    inside = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            inside = not inside
    return inside


def point_in_polygon(x: float, y: float, poly: list[list[list[float]]]) -> bool:
    return point_in_ring(x, y, poly[0]) and not any(point_in_ring(x, y, h) for h in poly[1:])


LABEL_GRID_DEG = 6.0


def label_anchors(parts: list[list[list[list[float]]]]) -> list[tuple[float, float, float, int]]:
    """Several label points inside a polity, so a large empire is named wherever the
    reader looks, not only at its centroid. Returns (lon, lat, area of its part, tier):
    tier 0 is a part's centroid, 1 a point of a coarse 12-degree grid, 2 the points of
    the 6-degree grid between them. The style shows tier 2 only from zoom 6: at a
    whole-region view it named the Achaemenid Empire seven times."""
    anchors = []
    areas = [ring_area_centroid(poly[0])[0] for poly in parts]
    # Islands and scraps of a big empire get no label of their own: "Roman Empire" on
    # Crete, Cyprus and every Aegean island read as seven different states.
    floor = max(0.05, 0.1 * max(areas, default=0))
    for poly in parts:
        area, cx, cy = ring_area_centroid(poly[0])
        if area < floor:
            continue
        if point_in_polygon(cx, cy, poly):
            anchors.append((cx, cy, area, 0))
        xs = [p[0] for p in poly[0]]
        ys = [p[1] for p in poly[0]]
        gx = math.floor(min(xs) / LABEL_GRID_DEG) * LABEL_GRID_DEG + LABEL_GRID_DEG / 2
        while gx < max(xs):
            gy = math.floor(min(ys) / LABEL_GRID_DEG) * LABEL_GRID_DEG + LABEL_GRID_DEG / 2
            while gy < max(ys):
                if point_in_polygon(gx, gy, poly) and BBOX[0] <= gx <= BBOX[2] and BBOX[1] <= gy <= BBOX[3]:
                    coarse = round((gx - LABEL_GRID_DEG / 2) / LABEL_GRID_DEG) % 2 == 0 and round(
                        (gy - LABEL_GRID_DEG / 2) / LABEL_GRID_DEG
                    ) % 2 == 0
                    anchors.append((gx, gy, area, 1 if coarse else 2))
                gy += LABEL_GRID_DEG
            gx += LABEL_GRID_DEG
    return anchors


def inside_point(poly: list[list[list[float]]]) -> tuple[float, float] | None:
    """A point inside a polygon: its centroid if inside, else the first of a 0.25-degree
    grid over its box that is, else its first vertex."""
    _, cx, cy = ring_area_centroid(poly[0])
    if point_in_polygon(cx, cy, poly):
        return (cx, cy)
    xs = [p[0] for p in poly[0]]
    ys = [p[1] for p in poly[0]]
    step = 0.25
    y = min(ys) + step / 2
    while y < max(ys):
        x = min(xs) + step / 2
        while x < max(xs):
            if point_in_polygon(x, y, poly):
                return (x, y)
            x += step
        y += step
    # Thinner than the search: its first vertex, on the edge but still on the shape.
    return (poly[0][0][0], poly[0][0][1])


def ensure_low_tier(
    anchors: list[tuple[float, float, float, int]], parts: list[list[list[list[float]]]]
) -> list[tuple[float, float, float, int]]:
    """A polity must keep a label at a region view: when its centroids fall outside its
    shape (a crescent, a coast) and none of its points is on the coarse grid, the point
    nearest the centroid of its largest part is raised to tier 1 (the Neo-Babylonian
    Empire in 550-531 BC went unnamed below zoom 6)."""
    if any(a[3] < 2 for a in anchors):
        return anchors
    largest = max(parts, key=lambda poly: ring_area_centroid(poly[0])[0])
    area, cx, cy = ring_area_centroid(largest[0])
    if not anchors:
        # No point at all (a small or thin shape off the grid, its centroid outside):
        # the first point of a fine search inside the largest part, or none.
        inside = inside_point(largest)
        return [(inside[0], inside[1], area, 1)] if inside else []
    nearest = min(range(len(anchors)), key=lambda i: (anchors[i][0] - cx) ** 2 + (anchors[i][1] - cy) ** 2)
    return [(a[0], a[1], a[2], 1) if i == nearest else a for i, a in enumerate(anchors)]


# English names where OpenBible's is another place's: its record for the camp on the plains
# of Moab is named "Moab", like the country (the Russian is «Равнины Моавитские»).
ENGLISH_NAMES = {"aca767b": "Plains of Moab"}


def place_kind(types: list[str] | None) -> str:
    """The kind a place is drawn and named as. OpenBible lists a place's types in the order
    of the alphabet, not of weight, so "island" comes first for Elath and Ophir, where the
    Bible's "isles" are far coastlands: a place that is a settlement too is not called an
    island (Crete, Cyprus, Patmos are islands alone, Caphtor an island or a land): it is
    the land it names, or else the town. "special" is not a kind: OpenBible adds it when one
    identification reads the name as no place at all ("not a place (symbolic)", "not a
    proper name"), and it sorts before "spring" and "valley": En-hakkore is a spring and the
    Valley of Salt a valley, whatever else is said of them."""
    t = [k for k in types or [] if k != "special"] or ["place"]
    if t[0] == "island" and "settlement" in t:
        return "region" if "region" in t else "settlement"
    return t[0]


def lead_anchor(anchors: list[tuple[float, float, float, int]], parts: list[list[list[list[float]]]]) -> int | None:
    """The one label point that names a polity when the whole map is in view: of the points
    shown at a region's view (tier 0 or 1), the nearest to the centroid of its largest part.
    Parthia was named three times across the screen at zoom 3."""
    low = [i for i, a in enumerate(anchors) if a[3] < 2]
    if not low:
        return None
    largest = max(parts, key=lambda poly: ring_area_centroid(poly[0])[0])
    _, cx, cy = ring_area_centroid(largest[0])
    return min(low, key=lambda i: (anchors[i][0] - cx) ** 2 + (anchors[i][1] - cy) ** 2)


# English names of Cliopatria polities that follow Wikidata's current English label
# (Q1483430, "Principality of Kyiv"): the city is Kyiv in English today.
POLITY_NAMES_EN = {"Principality of Kiev": "Principality of Kyiv"}


def build_polities() -> tuple[dict, dict, dict]:
    clio = json.loads(fetch("cliopatria").read_text(encoding="utf-8"))
    polys, labels = [], []
    names: dict[str, int] = {}

    # Cliopatria sometimes carries two polities with the same shape and years
    # ("Phoenicia" / "Phoenician Empire"): drawn twice, they double the fill and the
    # labels. Keep one per shape and interval, preferring the shorter (base) name.
    def shape_key(f: dict) -> tuple[str, int, int]:
        geom = json.dumps(f["geometry"], sort_keys=True).encode()
        return hashlib.sha1(geom).hexdigest(), f["properties"]["FromYear"], f["properties"]["ToYear"]

    preferred: dict[tuple[str, int, int], str] = {}
    for f in clio["features"]:
        p = f["properties"]
        if p.get("Type") != "POLITY" or not f.get("geometry"):
            continue
        key, name = shape_key(f), p["Name"]
        if key not in preferred or (len(name), name) < (len(preferred[key]), preferred[key]):
            preferred[key] = name
    duplicates = 0

    # A composite polity ("(Phoenician Empire)" = Phoenicia + Phoenician Colonies) is
    # drawn over its own parts: double fill, two labels. Where a part is on the map in
    # the same years, draw the parts and leave the composite out.
    spans: dict[str, list[tuple[int, int]]] = {}
    for f in clio["features"]:
        p = f["properties"]
        if p.get("Type") == "POLITY" and f.get("geometry"):
            spans.setdefault(p["Name"], []).append((p["FromYear"], p["ToYear"]))

    def parts_on_map(p: dict) -> bool:
        return any(
            a <= p["ToYear"] and p["FromYear"] <= b
            for part in (p.get("Components") or "").split(";")
            if part
            for a, b in spans.get(part, [])
        )

    composites = 0

    for f in clio["features"]:
        p = f["properties"]
        if p["ToYear"] < YEAR_MIN or p["FromYear"] > YEAR_MAX or not f.get("geometry"):
            continue
        if p.get("Type") == "POLITY" and preferred.get(shape_key(f)) != p["Name"]:
            duplicates += 1
            continue
        if p.get("Type") == "POLITY" and parts_on_map(p):
            composites += 1
            continue
        parts = polygons_of(f)
        kept = [[r for r in (thin(ring) for ring in poly) if r] for poly in parts]
        kept = [k for k in kept if k]
        if not kept:
            continue
        xs = [pt[0] for k in kept for pt in k[0]]
        ys = [pt[1] for k in kept for pt in k[0]]
        if not in_bbox(xs, ys):
            continue
        name = p["Name"].strip("()")
        name = POLITY_NAMES_EN.get(name, name)
        is_relation = p.get("Type") != "POLITY"
        color = names.setdefault(name, len(names) % 10)
        # Cliopatria's years are already astronomical (ISO 8601): the data uses year 0
        # (e.g. Roman Empire ... 0 → 1 ...), so no BC/AD conversion is needed. Checked
        # 2026-09-29 against the 2026-05 release; its sampling is decades, not years.
        props = {
            "name": name,
            "y0": p["FromYear"],
            "y1": p["ToYear"] + 1,  # Cliopatria years are inclusive; ours are half-open.
            "rel": is_relation,
            "c": color,
        }
        polys.append({"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": kept}, "properties": props})
        if not is_relation:
            total = sum(ring_area_centroid(k[0])[0] for k in kept)
            anchors = ensure_low_tier(label_anchors(kept), kept)
            lead = lead_anchor(anchors, kept)
            for i, (lx, ly, _part, tier) in enumerate(anchors):
                labels.append({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [round(lx, 3), round(ly, 3)]},
                    # Bigger polities get labels earlier and larger; the lead point alone names
                    # the polity at a continent's view (the style), where its grid repeated it.
                    "properties": {
                        **props,
                        "size": round(math.log10(max(total, 0.01)) + 2, 2),
                        "tier": tier,
                        **({"lead": 1} if i == lead else {}),
                    },
                })
    stats = {
        "polity_shapes": len(polys),
        "polity_names": len(names),
        "polity_duplicates_dropped": duplicates,
        "polity_composites_dropped": composites,
    }
    return (
        {"type": "FeatureCollection", "features": polys},
        {"type": "FeatureCollection", "features": labels},
        stats,
    )


# --- water ------------------------------------------------------------------------


def clip_ring(ring: list[list[float]], box: tuple[float, float, float, float]) -> list[list[float]] | None:
    """A ring cut to a rectangle (Sutherland–Hodgman), closed, or None when nothing is left.
    A concave ring may come back with edges along the rectangle's side: harmless for a fill."""
    x0, y0, x1, y1 = box

    def x_at(x: float):
        return lambda a, b: [x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])]

    def y_at(y: float):
        return lambda a, b: [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y]

    pts = ring[:-1] if ring and ring[0] == ring[-1] else list(ring)
    for inside, cross in (
        (lambda p: p[0] >= x0, x_at(x0)),
        (lambda p: p[0] <= x1, x_at(x1)),
        (lambda p: p[1] >= y0, y_at(y0)),
        (lambda p: p[1] <= y1, y_at(y1)),
    ):
        out: list[list[float]] = []
        for i, cur in enumerate(pts):
            prev = pts[i - 1]
            if inside(cur):
                if not inside(prev):
                    out.append(cross(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(cross(prev, cur))
        pts = out
        if not pts:
            return None
    return pts + [pts[0]] if len(pts) >= 3 else None


def clip_polygons(fc: dict, box: tuple[float, float, float, float]) -> list:
    """The polygons of a collection cut to a rectangle, holes cut with them."""
    out = []
    for f in fc["features"]:
        for poly in polygons_of(f):
            outer = clip_ring(poly[0], box)
            if outer:
                out.append([outer, *(r for r in (clip_ring(h, box) for h in poly[1:]) if r)])
    return out


def polygons_of(feature: dict) -> list:
    """A Polygon's or a MultiPolygon's polygons, as a MultiPolygon lists them."""
    g = feature["geometry"]
    return g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]


def ring_area(ring: list[list[float]]) -> float:
    """Signed area (shoelace): positive when the ring runs counter-clockwise."""
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2


def join_holes(polygon: list[list[list[float]]]) -> list[list[float]]:
    """A polygon's holes joined to its outer ring by zero-width cuts, as one closed ring.

    MapLibre cuts a GeoJSON source into tiles, simplifies each ring on its own for every
    zoom and triangulates it with earcut, which also joins each hole to the outer ring, at
    the first edge left of the hole. An island in a narrow strait (Bubiyan off Kuwait) then
    crosses the simplified coast, its join lands on the next shore to the west (the Gulf of
    Suez), and the triangles fill the land between with sea: a straight band across Arabia.
    Holes cut along a tile's edge break the joins in the same way (Central America drawn
    as sea). A ring with no holes has nothing to join. Holes are joined as earcut does:
    leftmost first, each to the nearest edge straight to its left, so a cut runs at sea and
    crosses no other ring. Its two sides are the same points, so it stays closed as long as
    the tiles are not simplified: the style draws the water with tolerance 0."""
    outer = polygon[0][:-1] if polygon[0][0] == polygon[0][-1] else list(polygon[0])
    if ring_area(outer) < 0:
        outer.reverse()
    holes = []
    for ring in polygon[1:]:
        hole = ring[:-1] if ring[0] == ring[-1] else list(ring)
        if len(hole) < 3:
            continue
        if ring_area(hole) > 0:
            hole.reverse()
        start = min(range(len(hole)), key=lambda i: (hole[i][0], hole[i][1]))
        holes.append(hole[start:] + hole[:start])
    for hole in sorted(holes, key=lambda h: (h[0][0], h[0][1])):
        hx, hy = hole[0]
        best, at = -math.inf, None
        for i, a in enumerate(outer):
            b = outer[i + 1] if i + 1 < len(outer) else outer[0]
            if (a[1] <= hy <= b[1] or b[1] <= hy <= a[1]) and a[1] != b[1]:
                x = a[0] + (hy - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
                if best < x <= hx:
                    best, at = x, i
        if at is None:  # not inside the outer ring: nothing to cut it out of
            continue
        bridge = [best, hy]
        outer[at + 1 : at + 1] = [bridge, *hole, hole[0], bridge]
    return [*outer, outer[0]]


def in_region(p: list[float]) -> bool:
    return BBOX[0] <= p[0] <= BBOX[2] and BBOX[1] <= p[1] <= BBOX[3]


SHORE_TOLERANCE = 0.003  # degrees, ≈ 300 m

# The globe outside the map's region, as four bands around it.
OUTSIDE_REGION = (
    (-180.0, -90.0, BBOX[0], 90.0),
    (BBOX[2], -90.0, 180.0, 90.0),
    (BBOX[0], -90.0, BBOX[2], BBOX[1]),
    (BBOX[0], BBOX[3], BBOX[2], 90.0),
)


def build_water() -> tuple[dict, dict]:
    """Water from Natural Earth, drawn over a land-coloured globe (no land polygon needed):
    the 1:10m ocean and lakes inside the map's region, where tours zoom in on the Aegean
    islands and the towns on the Sea of Galilee (at 1:50m Tiberias stood in the lake), and
    the 1:50m ones around it, cut along the region's edge. Modern reservoirs (Kakhovka,
    Tharthar, Nasser…) do not belong on a map of antiquity. Also returns the shores to draw,
    from the uncut rings, so the cut draws no line."""
    ocean = json.loads(fetch("natural_earth_ocean").read_text(encoding="utf-8"))
    ocean10 = json.loads(fetch("natural_earth_ocean_10m").read_text(encoding="utf-8"))
    lakes = {"type": "FeatureCollection", "features": natural_lakes(json.loads(fetch("natural_earth_lakes").read_text(encoding="utf-8")))}
    lakes10 = {"type": "FeatureCollection", "features": natural_lakes(json.loads(fetch("natural_earth_lakes_10m").read_text(encoding="utf-8")))}
    sea = clip_polygons(ocean10, BBOX) + [p for box in OUTSIDE_REGION for p in clip_polygons(ocean, box)]
    inland = clip_polygons(lakes10, BBOX) + [p for box in OUTSIDE_REGION for p in clip_polygons(lakes, box)]
    # No holes in what MapLibre triangulates: see join_holes. Each lake is a feature of its
    # own: in one feature, a small lake whose ring turns over in a tile is read as a hole of
    # the lake before it, and earcut joins the two across the land.
    water = {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "properties": {}, "geometry": {"type": "MultiPolygon", "coordinates": [[join_holes(p)] for p in polys]}}
            for polys in [sea, *([lake] for lake in inland)]
        ],
    }
    shore_lines = [
        *build_coast(ocean10, keep=in_region)["features"][0]["geometry"]["coordinates"],
        *build_coast(ocean, keep=lambda p: not in_region(p))["features"][0]["geometry"]["coordinates"],
        *build_coast(lakes10, keep=in_region)["features"][0]["geometry"]["coordinates"],
        *build_coast(lakes, keep=lambda p: not in_region(p))["features"][0]["geometry"]["coordinates"],
    ]
    # A shore is a hairline: drawn simplified to ~300 m it looks the same at a third of the size.
    shore_lines = [simplify_shore(line, SHORE_TOLERANCE) for line in shore_lines]
    shores = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {"type": "MultiLineString", "coordinates": shore_lines}}]}
    return round_collection(water), round_collection(shores)


# Coastlines are drawn only around the region of the map. Using the outline of the water
# polygon everywhere drew its cut along the antimeridian as a line across the Pacific.
COAST_BBOX = (-30.0, -5.0, 90.0, 65.0)


def build_coast(water: dict, keep=None) -> dict:
    """Outlines of the sea and the lakes inside COAST_BBOX (and where `keep` says), as lines."""
    x0, y0, x1, y1 = COAST_BBOX
    inside = lambda p: x0 <= p[0] <= x1 and y0 <= p[1] <= y1 and (keep is None or keep(p))  # noqa: E731
    lines = []
    for f in water["features"]:
        for poly in polygons_of(f):
            for ring in poly:
                run: list = []
                for pt in ring:
                    if inside(pt):
                        run.append(pt)
                    else:
                        if len(run) > 1:
                            lines.append(run)
                        run = []
                if len(run) > 1:
                    lines.append(run)
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {"type": "MultiLineString", "coordinates": lines}}]}


COORD_DECIMALS = 3  # ≈ 100 m: far below what a 1:50m source can show


def round_coords(value: object) -> object:
    """Round every number in a nested coordinate array (drops centimetre noise)."""
    if isinstance(value, list):
        return [round_coords(v) for v in value]
    if isinstance(value, float):
        return round(value, COORD_DECIMALS)
    return value


def round_collection(fc: dict) -> dict:
    """Keep only geometry and properties, with coordinates rounded to COORD_DECIMALS."""
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {},
                "geometry": {"type": f["geometry"]["type"], "coordinates": round_coords(f["geometry"]["coordinates"])},
            }
            for f in fc["features"]
            if f.get("geometry")
        ],
    }


# Rivers that are biblical places: the OpenBible id carries the verified Russian name.
RIVER_PLACES = {
    "Jordan": "ae686c9",
    "Euphrates": "a62dec4",
    "Al Furat": "a62dec4",  # Arabic name of the Euphrates in Natural Earth
    "Firat": "a62dec4",  # Turkish
    "Tigris": "a38ebfd",
    "Dicle": "a38ebfd",  # Turkish
    "Nile": "a012705",
}
RIVER_NAMES_EN = {"ae686c9": "Jordan", "a62dec4": "Euphrates", "a38ebfd": "Tigris", "a012705": "Nile"}
# The small rivers (pipeline/rivers/) are drawn from zoom 6, as the style's rank filter reads it;
# the large ones there carry Natural Earth's rank.
SMALL_RIVER_RANK = 8
# Modern canals are not rivers of antiquity.
MODERN_WATERWAYS = re.compile(r"canal|csatorna|kanal", re.IGNORECASE)


def simplify_shore(points: list[list[float]], tolerance: float) -> list[list[float]]:
    """Douglas–Peucker for a shore that may be a closed ring (an island, a lake): a ring's
    two ends are the same point, which would collapse it, so it is cut at the vertex
    farthest from its start and the two halves are simplified apart."""
    if len(points) < 4 or points[0] != points[-1]:
        return simplify(points, tolerance)
    x0, y0 = points[0]
    far = max(range(len(points)), key=lambda i: (points[i][0] - x0) ** 2 + (points[i][1] - y0) ** 2)
    first = simplify(points[: far + 1], tolerance)
    second = simplify(points[far:], tolerance)
    return first[:-1] + second


def build_rivers() -> tuple[dict, dict, dict]:
    """River centrelines in the region, as lines for labels along the course: the rivers
    of the Bible from RiverATLAS (pipeline/rivers/), the others from Natural Earth (PD). Modern courses: the lower Euphrates
    and Tigris moved since antiquity."""
    src = json.loads(fetch("natural_earth_rivers").read_text(encoding="utf-8"))
    # The biblical rivers from RiverATLAS (pipeline/rivers/, CC BY 4.0): the Jordan, the
    # Euphrates, the Tigris and the Nile there replace Natural Earth's coarser lines.
    atlas = json.loads((ROOT / "pipeline" / "rivers" / "rivers.geojson").read_text(encoding="utf-8"))
    from_atlas = {f["properties"]["place"] for f in atlas["features"]}
    feats = []
    for f in src["features"]:
        p = f["properties"]
        g = f.get("geometry")
        # "Lake Centerline" runs through lakes (the Dead Sea): drawn or labelled, it misleads.
        if not g or p.get("featurecla") != "River":
            continue
        lines = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        xs = [pt[0] for line in lines for pt in line]
        ys = [pt[1] for line in lines for pt in line]
        if not xs or not in_bbox(xs, ys):  # a few source features have empty geometry
            continue
        name = p.get("name") or ""
        if MODERN_WATERWAYS.search(name):
            continue
        place = RIVER_PLACES.get(name)
        if place in from_atlas:
            continue
        feats.append({
            "type": "Feature",
            "geometry": {"type": "MultiLineString", "coordinates": [[[round(x, COORD_DECIMALS), round(y, COORD_DECIMALS)] for x, y in line] for line in lines]},
            "properties": {
                "rank": int(p.get("scalerank") or 9),
                # Only a biblical river is named on the map, with one English name whatever the
                # local spelling in the source; the others' modern names ("Amu  Darya",
                # "Godävari") are never shown and are not shipped.
                **({"name": RIVER_NAMES_EN[place], "place": place} if place else {}),
            },
        })
    for f in atlas["features"]:
        p = f["properties"]
        feats.append({
            "type": "Feature",
            "geometry": {"type": "MultiLineString", "coordinates": [[[round(x, COORD_DECIMALS), round(y, COORD_DECIMALS)] for x, y in line] for line in f["geometry"]["coordinates"]]},
            # A disputed place keeps its point and label: the line is one proposal, unnamed.
            "properties": {"name": p["name"], "rank": p.get("rank", SMALL_RIVER_RANK), **({} if p.get("unlabelled") else {"place": p["place"]})},
        })
    # MapLibre refuses a line label on a sharp bend and rivers meander: labels follow a
    # smoothed copy of the course.
    labels = [
        {
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": simplify(line, 0.15)},
            "properties": f["properties"],
        }
        for f in feats
        if "place" in f["properties"]
        for line in f["geometry"]["coordinates"]
        if len(line) > 1
    ]
    return (
        {"type": "FeatureCollection", "features": feats},
        {"type": "FeatureCollection", "features": labels},
        {"river_lines": len(feats), "river_label_paths": len(labels)},
    )


MAX_SITES = 6
# A place is disputed when the candidates more than DISPUTED_MIN_KM from the leading one (the
# largest share) together hold at least DISPUTED_MIN_SHARE % of OpenBible's assessment of the
# candidates shown, or when none is rated. Capernaum, Tell Hum 100 % against Khirbet Minyeh
# 0 %, is not; nor is a place whose rivals lie within 5 km of the leading site (et-Tell and
# el-Araj for Bethsaida, some 2 km apart), or several minor proposals that are not one
# rival together (decided by the owner, 2026-11-25: the runner-up at 10 % had made 478
# places disputed, now about 280).
DISPUTED_MIN_SHARE = 20
DISPUTED_MIN_KM = 5
# A rival at this share makes a likely place's page list its candidates (scripts/candidates.ts).
RIVAL_SHARE = 10


def needs_fine_share(score: float, total: float) -> bool:
    """A share shown with one decimal: within half a per cent of the disputed rule's threshold
    or of RIVAL_SHARE (a rival at a tenth makes a place page list its candidates,
    scripts/candidates.ts), or positive but under half a per cent, where a whole per cent
    would round it to 0."""
    if total <= 0:
        return False
    pct = 100 * max(score, 0) / total
    return abs(pct - DISPUTED_MIN_SHARE) < 0.5 or abs(pct - RIVAL_SHARE) < 0.5 or 0 < pct < 0.5


def whole_shares(scores: list[float]) -> list[int]:
    """Whole per cent shares of the positive scores that add up to 100 (largest remainder:
    each takes its floor, and the points left go to the largest fractions, ties in
    OpenBible's order), so a list never reads 99 or 101. Empty of meaning, all 0, when no
    score is positive."""
    pos = [max(x, 0) for x in scores]
    total = sum(pos)
    if total <= 0:
        return [0 for _ in scores]
    exact = [100 * x / total for x in pos]
    out = [int(e) for e in exact]
    for i in sorted(range(len(exact)), key=lambda i: (-(exact[i] - out[i]), i))[: 100 - sum(out)]:
        out[i] += 1
    return out


def fine_share(score: float, total: float) -> float:
    """The share with one decimal, never 0.0 for a positive score (0.1 at the least)."""
    pct = 100 * max(score, 0) / total
    return max(round(pct, 1), 0.1) if pct > 0 else 0.0


def is_disputed(cands: list[dict]) -> bool:
    """`cands`: the shown candidates, each with `lon`, `lat` and its `score` (time_total)."""
    total = sum(max(c["score"], 0) for c in cands)
    if total <= 0:
        return True
    lead = max(cands, key=lambda c: c["score"])
    far = sum(
        max(c["score"], 0)
        for c in cands
        if great_circle_km((c["lon"], c["lat"]), (lead["lon"], lead["lat"])) > DISPUTED_MIN_KM
    )
    return 100 * far / total >= DISPUTED_MIN_SHARE

_REF = r'<(?P<kind>ancient|modern) id="(?P<ref>[^"]+)">(?P<text>[^<]*)</(?P=kind)>'
# OpenBible writes a candidate site as a modern name or one of a few English templates.
# Keeping the template and the referenced id lets the content build write a Russian label
# with the Synodal name of the referenced place.
SITE_TEMPLATES = [
    ("same", re.compile(rf"^another name for (?:the )?{_REF}$")),
    ("within", re.compile(rf"^within (?P<n>[\d.]+) (?P<unit>km|m) of (?:the )?{_REF}$")),
    ("around", re.compile(rf"^about (?P<n>[\d.]+) (?P<unit>km|m) around (?:the )?{_REF}$")),
    ("region", re.compile(rf"^region around (?:the )?{_REF}$")),
    ("along", re.compile(rf"^along (?:the )?{_REF}$")),
    ("at", re.compile(rf"^(?:in|on) (?:the )?{_REF}$")),
    ("name", re.compile(rf"^{_REF}$")),
]
NUMBER_SUFFIX = re.compile(r" \d+$")  # "Babylon 1" -> "Babylon": OpenBible's disambiguator


def site_label(description: str, own_name: str = "") -> dict:
    """`label` in English plus, for a known template, `tpl`, `ref`, `ref_text`, `n`, `unit`.

    Only an ancient reference loses OpenBible's disambiguating number ("Babylon 1"); a
    number in a modern name is part of it ("Nahal Yattir 205"). "Another name for" the
    place's own name elsewhere in the Bible becomes `same_name`, so no card reads
    "Ai: same place as Ai".
    """
    for key, pattern in SITE_TEMPLATES:
        m = pattern.match(description)
        if not m:
            continue
        g = m.groupdict()
        ancient = g["kind"] == "ancient"
        ref_text = NUMBER_SUFFIX.sub("", g["text"]) if ancient else g["text"]
        label = TAG_RE.sub("", description)
        if ancient:
            label = label[: len(label) - len(g["text"])] + ref_text if label.endswith(g["text"]) else label
        if key == "same":
            if ref_text == own_name:
                key, label = "same_name", f"same place as {ref_text} in other verses"
            else:
                label = f"same place as {ref_text}"
        out = {"tpl": key, "ref": g["ref"], "ref_text": ref_text}
        if g.get("n"):
            out |= {"n": g["n"], "unit": g["unit"]}
        return {"label": label, **out}
    return {"label": TAG_RE.sub("", description)}


def identification_confidence(ident: dict) -> int | None:
    """OpenBible's time-weighted score of one identification, clamped to 0–1000; None
    when OpenBible gives none (no claim either way, not "0 of 1000")."""
    total = (ident.get("score") or {}).get("time_total")
    if total is None:
        return None
    return max(0, min(1000, round(float(total))))


def mark_map_candidates(sites: dict, at: dict[str, list[float]]) -> None:
    """Every place's candidate list marks the one its point stands on (`map`). The candidate
    the map shows was dropped where its point may not be redistributed and the place took a
    Wikidata point that is another candidate's (Mount Nebo on Rujm Siyaghah): that candidate,
    the first on the point, is marked instead."""
    marked = {f["properties"]["place"] for f in sites["features"] if f["properties"].get("map")}
    for f in sites["features"]:
        p = f["properties"]["place"]
        if p not in marked and f["geometry"]["coordinates"] == list(at[p]):
            f["properties"]["map"] = True
            marked.add(p)


def build_sites(
    records: list[dict],
    modern: dict[str, dict],
    points: dict[str, tuple[float, float]] | None = None,
    aliases: dict[str, str] | None = None,
    chosen: dict[str, str] | None = None,
) -> tuple[dict, dict[str, tuple[int, bool]], dict]:
    """Candidate locations of disputed places (ADR 0007: a place ≠ a site).

    OpenBible scores each identification (`score.time_total`, weighted towards recent
    scholarship). We keep candidates with a point we may redistribute, show the best
    MAX_SITES, and turn their positive scores into shares of what is shown, labelled in
    the UI as "OpenBible's assessment", not as a scholarly consensus. When no shown
    candidate has a positive score, `share` is omitted: "not assessed", not "0 %".

    `points` is the map's point of each place: a candidate "same place as X" stands on X's
    point there, not on the site OpenBible resolves X to, which the map may have moved
    (Ezion-geber, content/place-points.json); so does a circle or region around X. When that candidate is the one the map shows
    (`chosen` as content/place-points.json's `site`, else the first), it stands on the
    place's own point instead, so the map's point is always one of the candidates, also for
    two records OpenBible calls each other's other name on two points (Cabbon and
    Machbenah). `aliases` leads a retired X to its place (ADR 0022).
    """
    banned = banned_lonlats(modern)
    points, aliases = points or {}, aliases or {}
    feats, per_place = [], {}
    for r in records:
        ids = r.get("identifications") or []
        shown = (pick_site(r, chosen) or (ids[0] if ids else None)) if points else None
        cands = []
        for i, ident in enumerate(ids):
            res = first_point(ident)
            if res is None:
                continue
            base = NUMBER_SUFFIX.sub("", r["friendly_id"])
            label = site_label(ident.get("description", ""), base)
            ref = aliases.get(label.get("ref", ""), label.get("ref", ""))
            ours = None
            if label.get("tpl") in ("same", "same_name"):
                ours = points.get(r["id"]) if ident is shown else points.get(ref)
            elif label.get("tpl") in ("within", "around", "region") and ident is not shown:
                # "Within 30 km of Jazer" is centred on Jazer: on the map's Jazer.
                ours = points.get(ref)
            if ours is not None:
                lon, lat = ours
            elif coord_banned(res, modern, banned):
                continue
            else:
                lon, lat = parse_lonlat(res["lonlat"])
            score = float((ident.get("score") or {}).get("time_total") or 0)
            votes = (ident.get("score") or {}).get("vote_count")
            cands.append({
                "i": i, "lon": lon, "lat": lat, "score": score, **label,
                # The candidate the map's point stands on, and how many votes OpenBible counts
                # for it (its `vote_count`: assessments of sources, not distinct sources), for
                # the place pages' candidate list (scripts/candidates.ts).
                **({"map": True} if shown is not None and ident is shown else {}),
                **({"votes": int(votes)} if isinstance(votes, (int, float)) and votes > 0 else {}),
            })
        cands = cands[:MAX_SITES]
        if len(cands) < 2:
            continue
        total = sum(max(c["score"], 0) for c in cands)
        disputed = is_disputed(cands)
        per_place[r["id"]] = (len(cands), disputed)
        shares = whole_shares([c["score"] for c in cands])
        for c, whole in zip(cands, shares):
            feats.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(c["lon"], 5), round(c["lat"], 5)]},
                "properties": {
                    "place": r["id"],
                    "rank": c["i"],
                    "label": c["label"],
                    **{k: c[k] for k in ("tpl", "ref", "ref_text", "n", "unit", "map", "votes") if k in c},
                    **({"share": whole} if total > 0 else {}),
                    # Near the disputed rule's 20 % a whole per cent hides which side a share is
                    # on (Nimrim 19.7, Lo-debar's Debir 20.2), and a positive share under half a
                    # per cent would read 0 % like a site OpenBible rates at nothing or less: the
                    # card and the pages print this.
                    **({"share_fine": fine_share(c["score"], total)} if needs_fine_share(c["score"], total) else {}),
                },
            })
    stats = {"places_with_sites": len(per_place), "sites": len(feats)}
    return {"type": "FeatureCollection", "features": feats}, per_place, stats


def main() -> None:
    check_licences(SOURCES, OTHER_SOURCES)
    OUT.mkdir(parents=True, exist_ok=True)
    records = [json.loads(line) for line in fetch("openbible").open(encoding="utf-8")]
    aliases = load_aliases(ROOT / "content" / "place-aliases.json")
    records, aliases_of = merge_aliases(records, aliases)
    modern = load_modern()
    rivers, river_labels, river_stats = build_rivers()
    river_places = {f["properties"]["place"] for f in rivers["features"] if "place" in f["properties"]}
    same_as, chosen_sites, region_items = load_place_points(ROOT / "content" / "place-points.json")
    chosen = {*same_as, *same_as.values(), *chosen_sites, *region_items}
    if chosen & aliases.keys():
        raise SystemExit(f"place-points: names a retired record: {', '.join(sorted(chosen & aliases.keys()))}")
    items = json.loads((ROOT / "content" / "wikidata.json").read_text(encoding="utf-8"))["places"]
    fame = json.loads(FAME_FILE.read_text(encoding="utf-8"))["items"]
    coords = wikidata_coords(sorted(set(region_items.values())))
    missing = sorted(pid for pid, q in region_items.items() if not coords.get(q))
    if missing:
        raise SystemExit(f"place-points: no Wikidata point for {', '.join(missing)}")
    region_points = {pid: coords[q] for pid, q in region_items.items()}
    articles = {
        m.group(1)
        for f in (ROOT / "content" / "articles").glob("*.yaml")
        if (m := re.search(r"^place: (a[0-9a-f]+)", f.read_text(encoding="utf-8"), re.M))
    }
    # A place's point does not depend on its candidates, but its candidates "same place as X"
    # stand on X's point: the points first, then the candidates, then the places with them.
    sites, sites_per_place, _ = build_sites(records, modern)
    first, _, _ = build_places(
        records, modern, sites_per_place, river_places, same_as, chosen_sites, items, fame, region_points, articles
    )
    points = {f["properties"]["id"]: tuple(f["geometry"]["coordinates"]) for f in first["features"]}
    sites, sites_per_place, site_stats = build_sites(records, modern, points, aliases, chosen_sites)
    places, place_stats, excluded_places = build_places(
        records, modern, sites_per_place, river_places, same_as, chosen_sites, items, fame, region_points, articles
    )
    # The ids of the records merged into a place (ADR 0022): a link that names one still opens it.
    for f in places["features"]:
        if f["properties"]["id"] in aliases_of:
            f["properties"]["aliases"] = sorted(aliases_of[f["properties"]["id"]])
    retarget_refs([places, sites], aliases)
    place_stats["records_merged_into_another"] = len(aliases)
    # Candidates of a place left out (licence) would be sites of nothing.
    shipped = {f["properties"]["id"] for f in places["features"]}
    sites["features"] = [f for f in sites["features"] if f["properties"]["place"] in shipped]
    site_stats["sites"] = len(sites["features"])
    # The API promises that the map's point is one of a place's candidates (scripts/api-openapi.ts).
    at = {f["properties"]["id"]: f["geometry"]["coordinates"] for f in places["features"]}
    on = {(f["properties"]["place"], tuple(f["geometry"]["coordinates"])) for f in sites["features"]}
    off = sorted({p for p, _ in on if (p, tuple(at[p])) not in on})
    if off:
        raise SystemExit(f"sites: the map's point is none of the candidates of {', '.join(off)}")
    mark_map_candidates(sites, at)
    assert_no_banned_points({"places.geojson": places, "sites.geojson": sites}, modern)
    polities, polity_labels, polity_stats = build_polities()
    water, coast = build_water()
    outputs = {
        "places.geojson": places,
        "sites.geojson": sites,
        "rivers.geojson": rivers,
        "river-labels.geojson": river_labels,
        "water.geojson": water,
        "coast.geojson": coast,
    }
    for name, data in outputs.items():
        (OUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    # The states as Cliopatria draws them, for the content build to correct and publish
    # (scripts/build-polities.ts): it reads them from here on every run, never its own output.
    for name, data in (("polities.geojson", polities), ("polity-labels.geojson", polity_labels)):
        (CACHE / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    manifest = {
        "schema_version": 1,
        "built_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "sources": {
            k: {
                "license": v["license"],
                "credit": v["credit"],
                "url": v["url"],
                **({"commit": PINS[k]["commit"], "snapshot": PINS[k]["committed"]} if k in PINS else {}),
                "sha256": sha256(fetch(k)),
            }
            for k, v in SOURCES.items()
        },
        "other_sources": OTHER_SOURCES,
        # Places left out because their only point may not be redistributed (ADR 0008).
        # Content may keep verified names for them; they return with a licensed point.
        "excluded_places": sorted(excluded_places),
        "stats": {**place_stats, **site_stats, **river_stats, **polity_stats},
        "files": {name: (OUT / name).stat().st_size for name in outputs},
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(manifest["stats"], ensure_ascii=False), {k: f"{v / 1e6:.1f} MB" for k, v in manifest["files"].items()})


if __name__ == "__main__":
    main()
