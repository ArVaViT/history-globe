// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * The way a tour's leg is drawn, the same in every view of the route: the tour page's map
 * (scripts/route-map.ts), the tours list's little pictures and the link previews
 * (scripts/build-pages.ts, scripts/tour-images.mjs), and the globe (packages/core). A leg on
 * foot goes along the Roman road where the tour has a way by one (road-paths.json, written by
 * scripts/build-road-legs.ts with the legs' km), else through the points it keeps to round the
 * water (a stop's `via`), else in a straight line; a voyage through its points at sea; a leg
 * the text does not trace straight, as it has no way to follow.
 */

type LonLat = readonly [number, number];

/** How a leg went, as the tour page's legend names it: on foot, by sea, or not told. */
export type LegKind = "foot" | "sea" | "untold";

/** A stop's `by` as a leg's kind. */
export const legKind = (by: "sea" | "untold" | undefined): LegKind => by ?? "foot";

/**
 * The points a leg is measured and drawn through: its `via`, unless the leg is not told (it
 * has no way to follow) or the tour is not a way travelled (`walked: false`, the letters'
 * readers: no line is drawn between its stops, so its legs are straight lines on every view).
 */
export function legVia(
  walked: boolean | undefined,
  by: "sea" | "untold" | undefined,
  via: readonly LonLat[] | undefined,
): readonly LonLat[] | undefined {
  return walked === false || by === "untold" ? undefined : via;
}

/**
 * The ways along the roads by their two places (road-paths.json: "<from>><to>"), kept one
 * way round only: the other is read by turning it, so there and back agree.
 */
export type RoadPaths = Readonly<Record<string, readonly LonLat[] | undefined>>;

/** The way along the roads between two places, either way round, or undefined. */
export function roadPath(paths: RoadPaths, from: string, to: string): LonLat[] | undefined {
  const there = paths[`${from}>${to}`];
  if (there) return [...there];
  const back = paths[`${to}>${from}`];
  return back ? [...back].reverse() : undefined;
}

/**
 * The line of one leg, from the stop before to this one, both included. `road` is the way
 * along the roads, given only where the leg goes by them (its km is the one the page and the
 * card give): its ends, rounded to about 100 m in the data, are put back on the stops, so the
 * line meets their markers. `via` only for a leg that is told (the schema allows none else).
 */
export function legWay(
  from: LonLat,
  to: LonLat,
  o: {
    readonly kind: LegKind;
    readonly via?: readonly LonLat[] | undefined;
    readonly road?: readonly LonLat[] | null | undefined;
  },
): LonLat[] {
  if (o.kind === "foot" && o.road && o.road.length >= 2) return [from, ...o.road.slice(1, -1), to];
  return [from, ...(o.kind === "untold" ? [] : (o.via ?? [])), to];
}
