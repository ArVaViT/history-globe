// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import { TourFile } from "../packages/model/src/content.ts";
import { tourImageSvg } from "./tour-image.ts";

const points: Record<string, [number, number]> = {
  a000001: [35.2, 31.7],
  a000002: [35.6, 32.9],
  a000003: [34.6, 33.5],
  a000004: [35.5, 33.3],
};
const loc = (en: string) => ({ en, ru: en });
const tour = TourFile.parse({
  id: "t",
  title: loc("T"),
  year: "AD 47",
  stops: [
    { place: "a000001", ref: "Acts.13.4", note: loc("a") },
    { place: "a000002", ref: "Acts.13.5", note: loc("b") },
    { place: "a000003", ref: "Acts.13.6", note: loc("c"), by: "sea", via: [[34.9, 33.0]] },
    { place: "a000004", ref: "Acts.13.13", note: loc("d"), by: "untold" },
  ],
});
const draw = (t: TourFile, roadLegs: Record<string, (number | null)[]> = {}) =>
  tourImageSvg(t, {
    pointOf: (id) => points[id],
    roadLegs,
    roadPaths: {
      "a000001>a000002": [points.a000001, [35.5, 32.2], [35.4, 32.6], points.a000002],
    } as Record<string, [number, number][]>,
    land: [],
    lakes: [],
  }) ?? "";
const lines = (svg: string, stroke: string) =>
  [...svg.matchAll(new RegExp(`<path d="M([^"]+)" stroke="${stroke}"`, "g"))].map(
    (m) => (m[1] ?? "").split("L").length,
  );

describe("a tour's preview picture", () => {
  it("draws each leg as the map does: along the road, through the points at sea, untold dotted", () => {
    const svg = draw(tour, { t: [null, 120, null, null] });
    expect(lines(svg, "#a63d2a")).toEqual([4]);
    expect(lines(svg, "#2c6b94")).toEqual([3]);
    expect(svg).toMatch(/stroke="#2c6b94"[^>]*stroke-dasharray="12 8"/);
    expect(lines(svg, "#7b7366")).toEqual([2]);
    expect(svg).toMatch(/stroke="#7b7366"[^>]*stroke-dasharray="0.1 10"/);
  });

  it("keeps to the straight line where the tour is not measured along the road", () => {
    expect(lines(draw(tour), "#a63d2a")).toEqual([2]);
  });

  it("frames the points a leg keeps to", () => {
    const far: TourFile = {
      ...tour,
      stops: tour.stops.map((s, i) => (i === 2 ? { ...s, via: [[33.0, 33.0]] } : s)),
    };
    const sea = /<path d="M([^"]+)" stroke="#2c6b94"/.exec(draw(far))?.[1] ?? "";
    for (const p of sea.split("L")) {
      const [x = 0, y = 0] = p.split(" ").map(Number);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(1200);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(630);
    }
  });

  it("draws no way for a tour that is not a journey", () => {
    const svg = draw({ ...tour, walked: false });
    expect(svg).not.toContain('<path d="M');
    expect(svg).toContain("<circle");
  });
});
