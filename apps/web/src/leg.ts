// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * A tour's leg as its card draws it: the relief along the way from the stop before, and
 * whether the leg is a walk at all.
 */
import type { LonLat, Tour } from "@hg/core";
import { legVia, roadPath, type RoadPaths, wayKm } from "@hg/model";
import { cachedJson } from "./data";
import { LESSON } from "./lesson";

/** The Via Appia, 312 BC: the road network (and so a way by road) begins then. */
const ROADS_FROM = -311;
/**
 * Whether a leg may go by the Roman roads: a tour of their time (build-road-legs.ts takes
 * the same ones), or a lesson's stop picked in their time. The same two places walked in
 * Abraham's day had no road.
 */
export const romanLeg = (tour: Tour, step: number): boolean =>
  (tour.id === LESSON ? (tour.stops[step]?.year ?? tour.year) : tour.year) >= ROADS_FROM;

/** The legs' lengths along the Roman roads, in km (road-legs.json, build-road-legs.ts). */
export interface RoadLegs {
  /** Each tour's legs by the stop they lead to; null where no road runs. */
  readonly tours: Readonly<Record<string, readonly (number | null)[]>>;
  /** Two places' way by road, "a>b", for a lesson's legs walked in no tour of their own. */
  readonly pairs: Readonly<Record<string, number>>;
}

const NO_ROADS: RoadLegs = { tours: {}, pairs: {} };

/** The roads' legs, loaded once; without them every leg is a straight line. */
export function loadRoadLegs(): Promise<RoadLegs> {
  return cachedJson<Record<string, unknown>>("road-legs.json").then(
    ({ "@pairs": pairs = {}, ...tours }) => ({
      tours: tours as RoadLegs["tours"],
      pairs: pairs as RoadLegs["pairs"],
    }),
    () => NO_ROADS,
  );
}

/**
 * The way by road to a tour's stop, in km, or null: none for a voyage or for stops that are
 * not a way travelled. The tour's own leg, else the same two places' way by road when the
 * leg is of the roads' time.
 */
export function roadKm(legs: RoadLegs, tour: Tour, step: number): number | null {
  const stop = tour.stops[step];
  const prev = tour.stops[step - 1];
  // A leg the text does not trace has no way to follow, by road or any other (as the page).
  if (!stop || !prev || stop.sea || stop.untold || tour.walked === false) return null;
  return (
    legs.tours[tour.id]?.[step] ??
    (romanLeg(tour, step) ? (legs.pairs[`${prev.placeId}>${stop.placeId}`] ?? null) : null)
  );
}

/**
 * The ways along the Roman roads of a tour's legs, by the stop each leads to, for the map to
 * draw (Engine.setLegRoads): a leg's way where it goes by road (roadKm, the distance the card
 * gives; road-paths.json), else null. The ways are fetched only for a tour with a leg by road.
 */
export async function legRoads(tour: Tour): Promise<(LonLat[] | null)[]> {
  const legs = await loadRoadLegs();
  const by = tour.stops.map((_, i) => roadKm(legs, tour, i) !== null);
  if (!by.includes(true)) return tour.stops.map(() => null);
  const paths = await cachedJson<RoadPaths>("road-paths.json");
  return tour.stops.map((stop, i) => {
    const prev = tour.stops[i - 1];
    return prev && by[i] ? (roadPath(paths, prev.placeId, stop.placeId) ?? null) : null;
  });
}

/**
 * What a stop's card says of distance, in the tour page's words: from the stop before in a
 * straight line, the only distance the data can vouch for, or, for a leg that keeps to
 * points round the water or at sea (`via`), along the course the map draws through them;
 * at the start, the whole route's length, said to be along a course too when a leg is. Null
 * under 2 km (a walk within a city). The way by road, where there is one, the card gives
 * with the time on foot.
 */
export function stopDistance(
  tour: Tour,
  step: number,
): {
  readonly key:
    | "tours.distance_from"
    | "tours.distance_course"
    | "tours.distance_total"
    | "tours.distance_total_course";
  readonly km: number;
  /** The whole route's length (at the first stop), not a leg's. */
  readonly whole: boolean;
} | null {
  const stop = tour.stops[step];
  if (!stop) return null;
  // The points a leg is measured through, as the page and the map take them (none on a
  // tour that is not a way travelled, whose stops the map does not join).
  const via = (i: number) => {
    const s = tour.stops[i];
    return s && legVia(tour.walked, s.sea ? "sea" : s.untold ? "untold" : undefined, s.via);
  };
  const leg = (i: number) => {
    const a = tour.stops[i - 1];
    const b = tour.stops[i];
    return a && b ? wayKm(a.at, b.at, via(i)) : 0;
  };
  if (step > 0) {
    const km = leg(step);
    if (km < 2) return null;
    return { key: via(step) ? "tours.distance_course" : "tours.distance_from", km, whole: false };
  }
  const km = tour.stops.reduce((sum, _, i) => sum + (i > 0 ? leg(i) : 0), 0);
  if (km < 2) return null;
  const course = tour.stops.some((_, i) => i > 0 && via(i) !== undefined);
  return { key: course ? "tours.distance_total_course" : "tours.distance_total", km, whole: true };
}

/**
 * A leg mostly over the sea is a voyage (Paul's to Cyprus and Rome): no walking time, no
 * relief to draw. The relief reads null at sea; a coast crossed at a slant or a bay gives
 * a few nulls on a walk too, so it takes a quarter of the line. A leg with no heights at
 * all is unknown (the tiles did not load), not a voyage: its walking time stays.
 */
export function isVoyage(profile: readonly (number | null)[]): boolean {
  const sea = profile.filter((h) => h === null).length;
  return sea < profile.length && sea / profile.length > 0.25;
}

/** A leg's relief is drawn in a box of these units, stretched to the card's width. */
export const PROFILE_W = 320;
export const PROFILE_H = 44;

/** A height or a climb as the card says it: to 10 m, the relief's precision, a true minus. */
export const formatMetres = (n: number, locale: string): string =>
  // `|| 0`: a height of −1 to −5 m rounds to −0.
  new Intl.NumberFormat(locale).format(Math.round(n / 10) * 10 || 0).replace("-", "−");

export interface ProfileShape {
  /** The relief as a filled area, in a `w`×`h` box. */
  readonly area: string;
  /** Its upper edge. */
  readonly line: string;
  /** Sea level's height in the box, when the leg goes below it (the Jordan valley). */
  readonly sea: number | null;
  /**
   * The way's highest point when it is at least `apart` metres above both ends (a ridge
   * crossed), or else its lowest when as far below both (a valley gone down into and up out
   * of); the ends' own heights the card already says.
   */
  readonly peak: {
    /** Across the box, 0–1. */
    readonly at: number;
    /** Down the box, in its units. */
    readonly y: number;
    readonly m: number;
    readonly kind: "high" | "low";
  } | null;
}

/**
 * The shape of a leg's relief. Gaps (the sea, a tile that would not load) take the height
 * of their neighbours, so the line stays whole; a leg with no height at all gives null.
 * The vertical scale starts at the lowest point less a margin, and spans at least 300 m,
 * so a plain does not look like mountains.
 */
export function profileShape(
  values: readonly (number | null)[],
  w: number,
  h: number,
  apart = 150,
): ProfileShape | null {
  const known = values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
  const first = known[0];
  const last = known[known.length - 1];
  if (!first || !last || values.length < 2) return null;
  const filled = values.map((v, i) => {
    if (v !== null) return v;
    const before = [...known].reverse().find((k) => k.i < i);
    const after = known.find((k) => k.i > i);
    return before && after
      ? before.v + ((after.v - before.v) * (i - before.i)) / (after.i - before.i)
      : (before ?? after ?? first).v;
  });
  const lo = Math.min(...filled);
  const hi = Math.max(...filled);
  const span = Math.max(hi - lo, 300);
  const base = lo - span * 0.12;
  const top = base + span * 1.3;
  const x = (i: number) => (i / (filled.length - 1)) * w;
  const y = (m: number) => h - ((m - base) / (top - base)) * h;
  const pts = filled.map((m, i) => `${x(i).toFixed(1)},${y(m).toFixed(1)}`);
  const line = `M${pts.join("L")}`;
  const area = `${line}L${w},${h}L0,${h}Z`;
  // Above both ends, or below both: a ridge or a valley on the way.
  const a = filled[0] ?? 0;
  const b = filled[filled.length - 1] ?? 0;
  const at = (m: number) => filled.indexOf(m);
  const peak: ProfileShape["peak"] =
    hi >= Math.max(a, b) + apart
      ? { at: x(at(hi)) / w, y: y(hi), m: hi, kind: "high" }
      : lo <= Math.min(a, b) - apart
        ? { at: x(at(lo)) / w, y: y(lo), m: lo, kind: "low" }
        : null;
  return { area, line, sea: lo < 0 && hi > 0 ? y(0) : null, peak };
}
