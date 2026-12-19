// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { pointInRing, type Ring, ringArea } from "./geo.ts";

const square: Ring = [
  [0, 0],
  [2, 0],
  [2, 2],
  [0, 2],
  [0, 0],
];
// A "C" open to the east: its middle lies outside.
const c: Ring = [
  [0, 0],
  [3, 0],
  [3, 1],
  [1, 1],
  [1, 2],
  [3, 2],
  [3, 3],
  [0, 3],
  [0, 0],
];

describe("pointInRing", () => {
  it("tells inside from outside, a concave ring too", () => {
    expect(pointInRing([1, 1], square)).toBe(true);
    expect(pointInRing([3, 1], square)).toBe(false);
    expect(pointInRing([0.5, 1.5], c)).toBe(true);
    expect(pointInRing([2, 1.5], c)).toBe(false);
  });
});

/** The plain loop the banded index must agree with, edge for edge. */
const plain = ([x, y]: [number, number], ring: Ring): boolean => {
  let inside = false;
  for (let k = 0, m = ring.length - 1; k < ring.length; m = k++) {
    const [xk, yk] = ring[k] ?? [0, 0];
    const [xm, ym] = ring[m] ?? [0, 0];
    if (yk > y !== ym > y && x < ((xm - xk) * (y - yk)) / (ym - yk) + xk) inside = !inside;
  }
  return inside;
};

// A jagged ring round the origin: enough points that it gets its index of bands.
const jagged = (radii: number[]): Ring => {
  const ring: Ring = radii.map((r, i) => {
    const a = (2 * Math.PI * i) / radii.length;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  return [...ring, ring[0] ?? [0, 0]];
};

describe("pointInRing on a large ring asked often (its bands)", () => {
  it("answers as the plain loop does, at vertices' heights and outside the ring too", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0.5, max: 10, noNaN: true }), { minLength: 70, maxLength: 400 }),
        fc.array(fc.tuple(fc.double({ min: -12, max: 12, noNaN: true }), fc.nat()), {
          minLength: 40,
          maxLength: 80,
        }),
        (radii, asks) => {
          const ring = jagged(radii);
          for (const [x, k] of asks) {
            // Every other point at the height of a vertex, where rays meet edge ends.
            const y = k % 2 === 0 ? (ring[k % ring.length]?.[1] ?? 0) : x / 2;
            expect(pointInRing([x, y], ring)).toBe(plain([x, y], ring));
          }
        },
      ),
      { numRuns: 200 },
    );
  });
  it("sees a ring changed in place after its bands were built", () => {
    const ring = jagged(Array.from({ length: 100 }, () => 1));
    for (let i = 0; i < 20; i++) expect(pointInRing([0, 0], ring)).toBe(true);
    // The ring moved far north, point by point, its length unchanged but its ends new.
    ring.splice(0, ring.length, ...ring.map(([x, y]): [number, number] => [x, y + 50]));
    expect(pointInRing([0, 0], ring)).toBe(false);
    expect(pointInRing([0, 50], ring)).toBe(true);
  });
});

describe("ringArea", () => {
  it("is the same either way round", () => {
    expect(ringArea(square)).toBe(4);
    expect(ringArea([...square].reverse())).toBe(4);
    expect(ringArea(c)).toBe(7);
  });
});
