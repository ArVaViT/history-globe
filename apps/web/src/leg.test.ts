// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { afterEach, describe, expect, it, vi } from "vitest";
import { isVoyage, legRoads, profileShape, roadKm, romanLeg, stopDistance } from "./leg";

describe("isVoyage", () => {
  it("takes a leg mostly at sea for a voyage", () => {
    expect(isVoyage([10, null, null, null, 5])).toBe(true);
    // No heights at all: the tiles did not load, which says nothing of the sea.
    expect(isVoyage([null, null, null])).toBe(false);
    expect(isVoyage([10, 20, null, 30, 40, 50, 60, 70])).toBe(false);
    expect(isVoyage([])).toBe(false);
  });
});

describe("profileShape", () => {
  it("finds a ridge crossed between two low ends", () => {
    const s = profileShape([0, 300, 800, 300, 0], 100, 40);
    expect(s?.peak).toMatchObject({ at: 0.5, m: 800, kind: "high" });
  });

  it("finds a valley gone down into", () => {
    const s = profileShape([750, 0, -390, 0, 600], 100, 40);
    expect(s?.peak?.kind).toBe("low");
    expect(s?.peak?.m).toBe(-390);
    expect(s?.sea).not.toBeNull();
  });

  it("says nothing of a climb, steady or not", () => {
    // Jericho up to Jerusalem or Ai: the ends say it all.
    expect(profileShape([-250, 0, 250, 500, 750], 100, 40)?.peak).toBeNull();
    expect(profileShape([-209, -100, 0, 130, 120, 300, 831], 100, 40)?.peak).toBeNull();
  });

  it("bridges gaps and gives null without heights", () => {
    const s = profileShape([100, null, 300], 100, 40);
    expect(s?.line.split("L")).toHaveLength(3);
    expect(profileShape([null, null], 100, 40)).toBeNull();
  });

  it("keeps a plain flat", () => {
    const s = profileShape([10, 20, 15], 100, 40);
    const ys = (s?.line ?? "")
      .replace("M", "")
      .split("L")
      .map((p) => Number(p.split(",")[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(4);
  });
});

describe("romanLeg", () => {
  const stop = (year?: number) => ({
    placeId: "a15257a",
    at: [35, 31] as const,
    ref: "Acts.1.1",
    note: {},
    ...(year === undefined ? {} : { year }),
  });
  it("gives the roads to a tour of their time, not to Abraham's", () => {
    expect(romanLeg({ id: "paul-1", year: 47, stops: [stop(), stop()] }, 1)).toBe(true);
    expect(romanLeg({ id: "samaria-falls", year: -730, stops: [stop(), stop()] }, 1)).toBe(false);
  });
  it("judges a lesson's stop by the year it was picked at", () => {
    const lesson = { id: "lesson", year: 47, stops: [stop(47), stop(-1000), stop()] };
    expect(romanLeg(lesson, 1)).toBe(false);
    expect(romanLeg(lesson, 2)).toBe(true);
  });
});

describe("roadKm", () => {
  const stop = (placeId: string, more: { sea?: boolean; year?: number } = {}) => ({
    placeId,
    at: [35, 31] as const,
    ref: "Acts.1.1",
    note: {},
    ...more,
  });
  const legs = { tours: { "paul-1": [null, 120, null] }, pairs: { "a>b": 40, "b>c": 70 } };

  it("takes the tour's own leg, else the two places' way in the roads' time", () => {
    const tour = { id: "paul-1", year: 47, stops: [stop("x"), stop("y"), stop("b"), stop("c")] };
    expect(roadKm(legs, tour, 1)).toBe(120);
    expect(roadKm(legs, tour, 3)).toBe(70);
    expect(roadKm(legs, tour, 0)).toBeNull();
    // The same for the card and the sheet, a lesson or not.
    const lesson = { id: "lesson", year: 47, stops: [stop("a"), stop("b")] };
    expect(roadKm(legs, lesson, 1)).toBe(40);
  });

  it("gives no road at sea, on a tour not walked, or before the roads", () => {
    const sea = { id: "t", year: 47, stops: [stop("a"), stop("b", { sea: true })] };
    expect(roadKm(legs, sea, 1)).toBeNull();
    const told = { id: "t", year: 47, walked: false, stops: [stop("a"), stop("b")] };
    expect(roadKm(legs, told, 1)).toBeNull();
    const early = { id: "t", year: -1000, stops: [stop("a"), stop("b")] };
    expect(roadKm(legs, early, 1)).toBeNull();
    // A leg the text does not trace claims no road, even where the tour's own leg has one.
    const untold = { id: "paul-1", year: 47, stops: [stop("x"), { ...stop("y"), untold: true }] };
    expect(roadKm(legs, untold, 1)).toBeNull();
  });
});

describe("stopDistance", () => {
  const stop = (lon: number, more: { via?: [number, number][] } = {}) => ({
    placeId: `p${String(lon)}`,
    at: [lon, 31] as const,
    note: {},
    ...more,
  });

  it("says a leg is a straight line, or along the course it keeps to", () => {
    const tour = {
      id: "t",
      year: -1000,
      stops: [stop(35), stop(36), stop(37, { via: [[36.5, 32]] })],
    };
    expect(stopDistance(tour, 1)).toMatchObject({ key: "tours.distance_from", whole: false });
    const course = stopDistance(tour, 2);
    expect(course).toMatchObject({ key: "tours.distance_course", whole: false });
    // Measured through the point, longer than the straight line (about 95 km).
    expect(course?.km).toBeGreaterThan(140);
  });

  it("says the whole route is along a course too when a leg is", () => {
    const straight = { id: "t", year: 0, stops: [stop(35), stop(36)] };
    expect(stopDistance(straight, 0)).toMatchObject({ key: "tours.distance_total", whole: true });
    const round = { id: "t", year: 0, stops: [stop(35), stop(36, { via: [[35.5, 32]] })] };
    expect(stopDistance(round, 0)).toMatchObject({
      key: "tours.distance_total_course",
      whole: true,
    });
  });

  it("measures a tour that is not a way travelled in straight lines, as its page does", () => {
    const letters = {
      id: "t",
      year: 107,
      walked: false,
      stops: [stop(35), stop(36, { via: [[35.5, 33]] })],
    };
    const straight = stopDistance({ ...letters, stops: [stop(35), stop(36)] }, 1);
    expect(stopDistance(letters, 1)).toEqual(straight);
    expect(stopDistance(letters, 1)?.key).toBe("tours.distance_from");
    expect(stopDistance(letters, 0)?.key).toBe("tours.distance_total");
  });

  it("says nothing of a walk within a city", () => {
    const city = { id: "t", year: 0, stops: [stop(35.2), stop(35.201)] };
    expect(stopDistance(city, 1)).toBeNull();
    expect(stopDistance(city, 0)).toBeNull();
    expect(stopDistance(city, 5)).toBeNull();
  });
});

describe("legRoads", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const files: Record<string, unknown> = {
    "road-legs.json": { "paul-1": [null, 120, null], "@pairs": {} },
    // One way round only: the other is read by turning it.
    "road-paths.json": {
      "b>a": [
        [36, 36],
        [35.5, 35.5],
        [35, 35],
      ],
    },
  };
  const stop = (placeId: string, more: { sea?: boolean } = {}) => ({
    placeId,
    at: [35, 31] as const,
    note: {},
    ...more,
  });

  it("gives the map each leg's way by road where the card gives its km", async () => {
    const fetch = vi.fn((url: string) => {
      const body = files[url.split("/").pop() ?? ""];
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
    });
    vi.stubGlobal("fetch", fetch);
    const tour = {
      id: "paul-1",
      year: 47,
      stops: [stop("a"), stop("b"), stop("c", { sea: true })],
    };
    expect(await legRoads(tour)).toEqual([
      null,
      [
        [35, 35],
        [35.5, 35.5],
        [36, 36],
      ],
      null,
    ]);
    // A tour with no leg by road does not fetch the ways.
    const calls = fetch.mock.calls.length;
    expect(await legRoads({ id: "jacob", year: -1800, stops: [stop("a"), stop("b")] })).toEqual([
      null,
      null,
    ]);
    expect(fetch.mock.calls.slice(calls).map(([u]) => u.split("/").pop())).not.toContain(
      "road-paths.json",
    );
  });
});
