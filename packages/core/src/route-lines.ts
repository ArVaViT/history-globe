// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { type LegKind, legKind, legWay } from "@hg/model";
import type { LonLat } from "./renderer.ts";

/**
 * A leg of a route as the map draws it: how it went (the tour page's legend: on foot, by
 * sea, not told) and its line from the stop before to its own stop, both included (along
 * the road, through the points it keeps to, or straight; @hg/model route-legs.ts).
 */
export interface RouteLeg {
  readonly kind: LegKind;
  readonly way: readonly LonLat[];
}

/**
 * The legs of a run of stops, by the stop each leads to (none to the first): through each
 * stop's `via`, along `roads[i]` where the leg is walked by a road. A tour that is not a way
 * travelled (`walked: false`, the letters' readers) has no line between its stops, as on
 * its page: every leg null.
 */
export function stopLegs(
  stops: readonly {
    readonly at: LonLat;
    readonly sea?: boolean | undefined;
    readonly untold?: boolean | undefined;
    readonly via?: readonly LonLat[] | undefined;
  }[],
  o: {
    readonly walked?: boolean | undefined;
    /** The way along the roads to each stop, where its leg goes by them. */
    readonly roads?: readonly (readonly LonLat[] | null | undefined)[] | undefined;
  } = {},
): (RouteLeg | null)[] {
  return stops.map((s, i) => {
    const prev = stops[i - 1];
    if (!prev || o.walked === false) return null;
    const kind = legKind(s.sea ? "sea" : s.untold ? "untold" : undefined);
    return { kind, way: legWay(prev.at, s.at, { kind, via: s.via, road: o.roads?.[i] }) };
  });
}

/** One line of the route as the style draws it: the legs of one kind, walked or ahead. */
export interface RouteLine {
  readonly kind: LegKind;
  /** Beyond the current stop: drawn faint. */
  readonly ahead: boolean;
  readonly coordinates: readonly LonLat[];
}

/**
 * The legs of a route, by the stop each leads to (`legs[i]` to stop i; null where no line
 * is drawn), or straight lines on foot when none are given (a way with no tour's data).
 */
export function legsOrStraight(
  coordinates: readonly LonLat[],
  legs: readonly (RouteLeg | null | undefined)[] | undefined,
): (RouteLeg | null)[] {
  return coordinates.map((at, i) => {
    const prev = coordinates[i - 1];
    if (!prev) return null;
    if (legs) return legs[i] ?? null;
    return { kind: "foot", way: [prev, at] };
  });
}

/**
 * The route's lines: the legs walked so far (to the current stop) and those ahead, each run
 * of legs of one kind joined into one line, so a dashed voyage of several legs keeps one
 * rhythm and the map draws few features.
 */
export function routeLines(
  coordinates: readonly LonLat[],
  currentIndex: number,
  legs?: readonly (RouteLeg | null | undefined)[],
): RouteLine[] {
  const lines: { kind: LegKind; ahead: boolean; coordinates: LonLat[] }[] = [];
  /** Whether the last line may go on: no leg without a line since it. */
  let joined = false;
  for (const [i, leg] of legsOrStraight(coordinates, legs).entries()) {
    if (!leg || leg.way.length < 2) {
      joined = false;
      continue;
    }
    const ahead = i > currentIndex;
    const last = lines.at(-1);
    if (joined && last?.kind === leg.kind && last.ahead === ahead)
      last.coordinates.push(...leg.way.slice(1));
    else lines.push({ kind: leg.kind, ahead, coordinates: [...leg.way] });
    joined = true;
  }
  return lines;
}

/** The way of the leg to the current stop (or to the last, past the end), for its lights. */
export function currentLegWay(
  coordinates: readonly LonLat[],
  currentIndex: number,
  legs?: readonly (RouteLeg | null | undefined)[],
): readonly LonLat[] {
  const i = Math.min(currentIndex, coordinates.length - 1);
  return (i >= 1 ? legsOrStraight(coordinates, legs)[i]?.way : undefined) ?? [];
}
