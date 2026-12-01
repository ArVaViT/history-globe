// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import { legKind, legVia, legWay, roadPath } from "./route-legs.ts";

const a = [35.2, 31.7] as const;
const b = [35.6, 32.9] as const;

describe("a leg's way", () => {
  it("is straight with nothing to follow", () => {
    expect(legWay(a, b, { kind: "foot" })).toEqual([a, b]);
  });

  it("goes through the points it keeps to, at sea and on foot", () => {
    const via = [[35.25, 32.01] as const];
    expect(legWay(a, b, { kind: "foot", via })).toEqual([a, via[0], b]);
    expect(legWay(a, b, { kind: "sea", via })).toEqual([a, via[0], b]);
  });

  it("follows the road on foot, its ends put back on the stops", () => {
    const road = [[35.201, 31.701] as const, [35.4, 32.2] as const, [35.599, 32.899] as const];
    expect(legWay(a, b, { kind: "foot", road, via: [[0, 0]] })).toEqual([a, [35.4, 32.2], b]);
  });

  it("never sails or crosses an untold leg along a road", () => {
    const road = [a, [35.4, 32.2] as const, b];
    expect(legWay(a, b, { kind: "sea", road })).toEqual([a, b]);
    expect(legWay(a, b, { kind: "untold", road })).toEqual([a, b]);
  });

  it("reads a road either way round", () => {
    const paths = { "x>y": [a, [35.4, 32.2] as const, b] };
    expect(roadPath(paths, "x", "y")).toEqual([a, [35.4, 32.2], b]);
    expect(roadPath(paths, "y", "x")).toEqual([b, [35.4, 32.2], a]);
    expect(roadPath(paths, "x", "z")).toBeUndefined();
    // The data is not turned in place.
    expect(paths["x>y"][0]).toBe(a);
  });

  it("names a stop's `by` as the legend does", () => {
    expect(legKind(undefined)).toBe("foot");
    expect(legKind("sea")).toBe("sea");
    expect(legKind("untold")).toBe("untold");
  });

  it("keeps a leg's points only on a way travelled and told", () => {
    const via = [[35.25, 32.01] as const];
    expect(legVia(undefined, undefined, via)).toBe(via);
    expect(legVia(true, "sea", via)).toBe(via);
    expect(legVia(false, "sea", via)).toBeUndefined();
    expect(legVia(true, "untold", via)).toBeUndefined();
  });
});
