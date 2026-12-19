// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inOrbis, orbisBand, orbisDays, orbisYear, type OrbisGraph } from "./orbis.ts";

// Rome, Ostia, a junction we do not draw, Puteoli and Alexandria.
const graph: OrbisGraph = {
  kinds: ["road", "upstream", "overseas", "downstream"],
  nodes: [
    [1, "rome"],
    [2, "ostia"],
    [3, null],
    [4, "puteoli"],
    [5, "alexandria"],
  ],
  edges: [
    [1, 2, 120, 0],
    [2, 1, 290, 1],
    [1, 3, 300, 0],
    [3, 4, 200, 0],
    [2, 4, 250, 2],
    [4, 5, 1230, 2],
    [5, 4, 2000, 2],
  ],
};

describe("orbisDays", () => {
  it("takes the fastest way, through nodes it does not draw, and only along an edge's way", () => {
    const fromRome = orbisDays(graph, "rome");
    expect(fromRome.get("ostia")).toBe(1.2);
    // By Ostia and the sea (1.2 + 2.5) beats the road through the junction (3 + 2).
    expect(fromRome.get("puteoli")).toBeCloseTo(3.7, 6);
    expect(fromRome.get("alexandria")).toBeCloseTo(16, 6);
    expect(fromRome.has("rome")).toBe(false);
    // Against the wind the way back is slower: Alexandria to Puteoli 20 days, not 12.3.
    expect(orbisDays(graph, "alexandria").get("puteoli")).toBe(20);
    // Up the river from Ostia to Rome is the edge ORBIS gives, 2.9 days.
    expect(orbisDays(graph, "ostia").get("rome")).toBe(2.9);
  });

  it("gives nothing for a place off the network, and tells which places are on it", () => {
    expect(orbisDays(graph, "jerusalem").size).toBe(0);
    expect(inOrbis(graph, "rome")).toBe(true);
    expect(inOrbis(graph, "jerusalem")).toBe(false);
  });

  it("reaches every drawn place from Jerusalem in the real network, Rome in about a month", () => {
    const real = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../content/orbis-graph.json"), "utf8"),
    ) as OrbisGraph;
    // Jerusalem (a15257a) and Rome by their ids in content/orbis-places.json.
    const days = orbisDays(real, "a15257a");
    expect(days.size).toBeGreaterThan(250);
    const rome = [...days].find(([id]) => id === "afc8e7a")?.[1];
    expect(rome).toBeGreaterThan(20);
    expect(rome).toBeLessThan(40);
  });
});

describe("bands and years", () => {
  it("bands by 3, 7, 14 and 30 days", () => {
    expect([0.5, 3, 3.01, 7, 14, 29.9, 30, 31].map(orbisBand)).toEqual([0, 0, 1, 1, 2, 3, 3, 4]);
  });

  it("stands for the years from 31 BC (astronomical -30) to AD 400", () => {
    expect(orbisYear(-30)).toBe(true);
    expect(orbisYear(400)).toBe(true);
    expect(orbisYear(-31)).toBe(false);
    expect(orbisYear(401)).toBe(false);
  });
});
