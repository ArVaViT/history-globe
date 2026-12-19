# 0024. Days of travel from the ORBIS model

- Status: proposed
- Date: 2026-12-19

## Context

The map shows where things were and when; it did not show how far they were from one another
in the terms of the time. A kilometre misleads: by sea Ephesus was nearer Jerusalem than towns a
few days' walk inland. Stanford's ORBIS models travel across the Roman world (Scheidel, Meeks
and Weiland), and its network is open: ORBIS (v2) Network Edge and Node Tables, Stanford
Digital Repository, CC BY 3.0, on the allowlist of ADR 0008.

## Decision

- From a place's card, in the years 31 BC – AD 400 (astronomical −30 – 400), "Days of travel
  from here" colours every place the network reaches by its days from there: within 3, 7, 14,
  30 days, and further. A key says what the figures are: ORBIS's model of an average summer
  journey around AD 200, by road, river or sea; an estimate, not a record.
- The network is taken in by `pipeline/orbis/build.py` (the two CSVs pinned by SHA-256) into
  `content/orbis-graph.json`: every node and directed edge, days in hundredths. Its nodes are
  matched to our places and ancient sites by hand-checked rules in `content/orbis-places.json`
  (315 of 678; a node unmatched routes but is not drawn).
- The days are found in the browser (Dijkstra, `packages/model/src/orbis.ts`) from the 16 kB
  graph, fetched only when a card opens in those years; nothing before the first frame.
- Kept as ORBIS gives it: one season, one way between two towns (the cheapest, so a river
  leg can stand where a road was quicker), no years before Augustus.

## Alternatives considered

- Precomputed bands for a few cities: smaller, but the reader could not start anywhere.
- Our own network from Itiner-e's roads: certain for 2.7 % of its length; ORBIS is the
  published model scholars cite.
- Showing figures to the day in tips: reads as fact; the bands keep it an estimate.

## Consequences

- A view the other atlases do not have, from data with a citation scholars know.
- The figures run slower than the fastest voyages on record (Pliny, Natural History 19.3–4:
  Puteoli to Alexandria in 9 days; the model 12.3): the key says "average", not "record".
- Before it ships: the words in every language (done with this record), the methodology's
  paragraph, and a review of the node matches by someone who knows the Roman network.
