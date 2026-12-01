// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import { currentLegWay, routeLines, type RouteLeg, stopLegs } from "./route-lines.ts";

const a = [0, 0] as const;
const b = [1, 0] as const;
const c = [2, 0] as const;
const d = [3, 0] as const;
const leg = (kind: RouteLeg["kind"], ...way: (readonly [number, number])[]): RouteLeg => ({
  kind,
  way,
});

describe("a route's lines", () => {
  it("joins the stops on foot when it knows nothing of the legs", () => {
    expect(routeLines([a, b, c], 1)).toEqual([
      { kind: "foot", ahead: false, coordinates: [a, b] },
      { kind: "foot", ahead: true, coordinates: [b, c] },
    ]);
  });

  it("splits walked from ahead and one kind from another, and joins runs of one kind", () => {
    const legs = [null, leg("sea", a, [0.5, 1], b), leg("sea", b, c), leg("foot", c, [2.5, 1], d)];
    expect(routeLines([a, b, c, d], 2, legs)).toEqual([
      { kind: "sea", ahead: false, coordinates: [a, [0.5, 1], b, c] },
      { kind: "foot", ahead: true, coordinates: [c, [2.5, 1], d] },
    ]);
    // From the first stop all is ahead; past the last, all walked (a printed sheet).
    expect(routeLines([a, b, c, d], 0, legs).every((l) => l.ahead)).toBe(true);
    expect(routeLines([a, b, c, d], 4, legs).every((l) => !l.ahead)).toBe(true);
  });

  it("leaves a gap where a leg has no line, and does not bridge it", () => {
    const legs = [null, leg("foot", a, b), null, leg("foot", c, d)];
    expect(routeLines([a, b, c, d], 3, legs).map((l) => l.coordinates)).toEqual([
      [a, b],
      [c, d],
    ]);
    expect(routeLines([a, b], 1, [null, null])).toEqual([]);
  });

  it("runs the lights along the current leg's line, or the last one past the end", () => {
    const legs = [null, leg("foot", a, [0.5, 1], b), leg("sea", b, c)];
    expect(currentLegWay([a, b, c], 1, legs)).toEqual([a, [0.5, 1], b]);
    expect(currentLegWay([a, b, c], 3, legs)).toEqual([b, c]);
    expect(currentLegWay([a, b, c], 0, legs)).toEqual([]);
    expect(currentLegWay([a, b], 1)).toEqual([a, b]);
  });
});

describe("a run of stops' legs", () => {
  const stops = [
    { at: a },
    { at: b, sea: true, via: [[0.5, -1] as const] },
    { at: c, untold: true },
    { at: d, via: [[2.5, 1] as const] },
  ];

  it("goes through each stop's points, by its kind", () => {
    expect(stopLegs(stops)).toEqual([
      null,
      leg("sea", a, [0.5, -1], b),
      leg("untold", b, c),
      leg("foot", c, [2.5, 1], d),
    ]);
  });

  it("walks along a road where the leg has one, and only on foot", () => {
    const road = [
      [2.01, 0],
      [2.5, -0.5],
      [2.99, 0],
    ] as const;
    const legs = stopLegs(stops, { roads: [null, road, road, road] });
    expect(legs[1]?.way).toHaveLength(3);
    expect(legs[2]?.way).toEqual([b, c]);
    expect(legs[3]?.way).toEqual([c, [2.5, -0.5], d]);
  });

  it("draws no line for stops that are not a way travelled", () => {
    expect(stopLegs(stops, { walked: false })).toEqual([null, null, null, null]);
  });
});
