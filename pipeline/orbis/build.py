# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under section 7: see LICENSING.md

"""ORBIS's travel network into content/orbis-graph.json, for the map's travel times.

ORBIS (v2) Network Edge and Node Tables: Meeks, Scheidel, Weiland and Arcenas (2014), Stanford
Digital Repository, https://purl.stanford.edu/mn425tz9757, CC BY 3.0 (the licence's text in
LICENSES/CC-BY-3.0.txt). Two CSVs (orbis_nodes_0514.csv, orbis_edges_0514.csv; the page's
"Version 1, Jul 27, 2026" of the 2014 tables), downloaded 2026-12-19, fetched once into the
pipeline cache and checked against the SHA-256 they had then.

The graph keeps every node (a route may pass through one we do not draw) with the place or
ancient site content/orbis-places.json matches it to, and every directed edge with its days in
hundredths and its kind: ORBIS's days are a model of an average summer journey around AD 200
(30 km a day on a road, winds on the sea), not anyone's record. Where ORBIS links two nodes by
more than one way the open table keeps only the cheapest, so a river leg can stand where a road
was quicker (Ostia to Rome, 2.9 days); it is kept as ORBIS gives it.

Usage: python3 -m pipeline.orbis.build
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import pathlib

from pipeline.net import get

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
CACHE = ROOT / "pipeline" / ".cache" / "orbis"
FILES = {
    "orbis_nodes_0514.csv": "4c331dff0780882ac66adde8cb531f051d1f5ae3cc8f1f3193b2006077ee8a19",
    "orbis_edges_0514.csv": "9f50bff2c72995009427b8062a5180fc0060f5c889233bdeaf0c44077f15f0be",
}
URL = "https://stacks.stanford.edu/file/mn425tz9757/"
OUT = ROOT / "content" / "orbis-graph.json"
CROSSWALK = ROOT / "content" / "orbis-places.json"
CITATION = (
    "Meeks, Scheidel, Weiland and Arcenas (2014). ORBIS (v2) Network Edge and Node Tables. "
    "Stanford Digital Repository, http://purl.stanford.edu/mn425tz9757. CC BY 3.0."
)


def fetch(name: str) -> str:
    """A table's text, from the cache or ORBIS's repository; refused if it is not the pinned one."""
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        path.write_bytes(get(URL + name))
    data = path.read_bytes()
    got = hashlib.sha256(data).hexdigest()
    if got != FILES[name]:
        raise SystemExit(f"{name}: sha256 {got}, expected {FILES[name]}")
    return data.decode("utf-8")


def build(nodes_csv: str, edges_csv: str, crosswalk: dict[str, str]) -> dict:
    """The graph: nodes [orbis id, our id or null], edges [from, to, days × 100, kind index]."""
    ids = sorted(int(r["id"]) for r in csv.DictReader(io.StringIO(nodes_csv)))
    known = set(ids)
    unknown = sorted(set(crosswalk) - {str(i) for i in ids})
    if unknown:
        raise SystemExit(f"orbis-places.json: no such ORBIS node {', '.join(unknown)}")
    kinds: list[str] = []
    edges = []
    for r in csv.DictReader(io.StringIO(edges_csv)):
        a, b = int(r["source"]), int(r["target"])
        if a not in known or b not in known:
            raise SystemExit(f"orbis edge {a}→{b}: a node not in the node table")
        days = float(r["days"])
        if not days > 0:
            raise SystemExit(f"orbis edge {a}→{b}: {r['days']} days")
        kind = r["type"]
        if kind not in kinds:
            kinds.append(kind)
        edges.append([a, b, round(days * 100), kinds.index(kind)])
    edges.sort()
    return {
        "_": CITATION
        + " https://creativecommons.org/licenses/by/3.0/. Tables of 2026-12-19, built by"
        + " pipeline/orbis/build.py; days are hundredths.",
        "kinds": kinds,
        "nodes": [[i, crosswalk.get(str(i))] for i in ids],
        "edges": edges,
    }


def main() -> None:
    cw = json.loads(CROSSWALK.read_text("utf-8"))["nodes"]
    graph = build(
        fetch("orbis_nodes_0514.csv"),
        fetch("orbis_edges_0514.csv"),
        {k: v["id"] for k, v in cw.items()},
    )
    OUT.write_text(json.dumps(graph, separators=(",", ":")) + "\n", "utf-8")
    drawn = sum(1 for _, ours in graph["nodes"] if ours)
    print(f"orbis: {len(graph['nodes'])} nodes ({drawn} drawn), {len(graph['edges'])} edges")


if __name__ == "__main__":
    main()
