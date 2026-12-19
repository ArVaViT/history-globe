// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * Days of travel from a place across the Roman world, by the ORBIS model (content/orbis-graph.json,
 * pipeline/orbis/build.py): the fastest way by road, river or sea along ORBIS's network, as it
 * reckons an average summer journey around AD 200 (30 km a day on foot, winds on the sea). A
 * model's estimate, never a record: Pliny's fastest voyages took half the days or less (Natural
 * History 19.3–4), and ORBIS keeps one way between two towns, the cheapest.
 */

/** The graph as built: nodes [ORBIS id, our place or site id or null], edges [from, to, days × 100, kind]. */
export interface OrbisGraph {
  readonly kinds: readonly string[];
  readonly nodes: readonly (readonly [number, string | null])[];
  readonly edges: readonly (readonly [number, number, number, number])[];
}

/** The years the network stands for: from Actium, 31 BC (astronomical -30), to AD 400 (ADR 0024). */
export const ORBIS_YEARS = { from: -30, until: 400 } as const;

/** The bands the map colours places by, in days: within 3, 7, 14, 30, and further. */
export const ORBIS_BANDS = [3, 7, 14, 30] as const;

/** Whether the network can be shown in this year (astronomical, ADR 0003). */
export const orbisYear = (year: number): boolean =>
  year >= ORBIS_YEARS.from && year <= ORBIS_YEARS.until;

/** A place's band: 0 for within 3 days, … 4 for over 30. */
export const orbisBand = (days: number): number => {
  const i = ORBIS_BANDS.findIndex((b) => days <= b);
  return i === -1 ? ORBIS_BANDS.length : i;
};

/** Whether a place of ours is a node of the network (one it can draw days from). */
export const inOrbis = (graph: OrbisGraph, place: string): boolean =>
  graph.nodes.some(([, ours]) => ours === place);

/**
 * The days from `place` to every other place of ours the network reaches, the fastest way
 * (Dijkstra over the directed edges: up a river or against the wind is slower than back). Empty
 * when the place is not a node of the network. The place itself is not in the result.
 */
export function orbisDays(graph: OrbisGraph, place: string): Map<string, number> {
  const index = new Map(graph.nodes.map(([id], i) => [id, i]));
  const out: [number, number][][] = graph.nodes.map(() => []);
  for (const [a, b, hundredths] of graph.edges) {
    const i = index.get(a);
    const j = index.get(b);
    if (i !== undefined && j !== undefined) out[i]?.push([j, hundredths]);
  }
  const best = new Float64Array(graph.nodes.length).fill(Infinity);
  // A binary heap of [hundredths, node]: a few hundred nodes, a few thousand edges.
  const heap: [number, number][] = [];
  const push = (x: [number, number]) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if ((heap[up]?.[0] ?? 0) <= x[0]) break;
      heap[i] = heap[up] as [number, number];
      i = up;
    }
    heap[i] = x;
  };
  const pop = (): [number, number] | undefined => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        const at = (k: number) => (k === i ? last[0] : (heap[k]?.[0] ?? Infinity));
        if (l < heap.length && at(l) < at(m)) m = l;
        if (r < heap.length && at(r) < at(m)) m = r;
        if (m === i) break;
        heap[i] = heap[m] as [number, number];
        i = m;
      }
      heap[i] = last;
    }
    return top;
  };
  graph.nodes.forEach(([, ours], i) => {
    if (ours === place) {
      best[i] = 0;
      push([0, i]);
    }
  });
  for (let x = pop(); x; x = pop()) {
    const [d, i] = x;
    if (d > (best[i] ?? Infinity)) continue;
    for (const [j, w] of out[i] ?? []) {
      if (d + w < (best[j] ?? Infinity)) {
        best[j] = d + w;
        push([d + w, j]);
      }
    }
  }
  const days = new Map<string, number>();
  graph.nodes.forEach(([, ours], i) => {
    const d = best[i] ?? Infinity;
    if (ours && ours !== place && Number.isFinite(d)) {
      const prev = days.get(ours);
      if (prev === undefined || d / 100 < prev) days.set(ours, d / 100);
    }
  });
  return days;
}
