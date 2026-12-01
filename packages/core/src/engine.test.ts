// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import {
  createEngine,
  TOUR_ZOOM,
  YEAR_MAX,
  YEAR_MIN,
  zoomForSpread,
  type PlaceInfo,
  type Tour,
} from "./engine.ts";
import { FakeRenderer } from "./fake-renderer.ts";
import { zoomForKind } from "./kinds.ts";
import { BESIDE_PX, pxApart } from "./majors.ts";

const places = new Map<string, PlaceInfo>([
  ["capernaum", { id: "capernaum", at: [35.575, 32.881], kind: "settlement" }],
  ["galilee", { id: "galilee", at: [35.4, 32.8], kind: "region" }],
  ["antioch", { id: "antioch", at: [36.17, 36.23], kind: "settlement" }],
]);

const tour: Tour = {
  id: "paul-1",
  year: 47,
  stops: [
    { placeId: "antioch", at: [36.17, 36.23], ref: "Acts.13.1-Acts.13.3", note: {} },
    { placeId: "missing", at: [35.92, 36.12], ref: "Acts.13.4", note: {}, year: 48 },
  ],
};

function setup() {
  const renderer = new FakeRenderer();
  const engine = createEngine({ renderer, places, tours: [tour] });
  return { renderer, engine };
}

describe("engine", () => {
  it("pushes the initial state to the renderer once", () => {
    const { renderer } = setup();
    expect(renderer.calls.map((c) => c.op)).toEqual([
      "year",
      "locale",
      "layers",
      "selected",
      "tourPlaces",
      "route",
    ]);
  });

  it("clamps and rounds years", () => {
    const { engine, renderer } = setup();
    engine.setYear(-99999);
    expect(renderer.last("year")?.year).toBe(YEAR_MIN);
    engine.setYear(1e6);
    expect(renderer.last("year")?.year).toBe(YEAR_MAX);
    engine.setYear(-585.4);
    expect(engine.store.get().year).toBe(-585);
  });

  it("keeps only what the data can show from a link's initial state", () => {
    const renderer = new FakeRenderer();
    const engine = createEngine({
      renderer,
      places,
      initial: { year: Number.NaN, selectedPlace: "a000000" },
    });
    expect(Number.isFinite(engine.store.get().year)).toBe(true);
    expect(engine.store.get().selectedPlace).toBeNull();
    const far = createEngine({ renderer: new FakeRenderer(), places, initial: { year: 5000 } });
    expect(far.store.get().year).toBe(YEAR_MAX);
  });

  it("does not re-send unchanged state", () => {
    const { engine, renderer } = setup();
    const before = renderer.calls.length;
    engine.setYear(engine.store.get().year);
    expect(renderer.calls.length).toBe(before);
  });

  it("selects a known place and flies closer for a town than for a region", () => {
    const { engine, renderer } = setup();
    engine.selectPlace("galilee");
    const regionZoom = renderer.last("flyTo")?.zoom ?? 0;
    engine.selectPlace("capernaum");
    expect(renderer.last("selected")?.placeId).toBe("capernaum");
    expect(renderer.last("flyTo")?.zoom).toBeGreaterThan(regionZoom);
  });

  it("flies close enough to set a place apart from the great town beside it, in the town's years", () => {
    const jerusalem = { gap_from: -585, gap_until: -537 };
    const near = new Map<string, PlaceInfo>([
      [
        "jerusalem",
        { id: "jerusalem", at: [35.23417, 31.77667], kind: "settlement", great: jerusalem },
      ],
      ["golgotha", { id: "golgotha", at: [35.2297, 31.7786], kind: "hill" }],
      ["sinai", { id: "sinai", at: [33.97333, 28.53972], kind: "mountain" }],
      ["judah", { id: "judah", at: [35.2, 31.7], kind: "region" }],
    ]);
    // A fresh engine for each: a flight never zooms out from the camera's zoom.
    const zoomOf = (id: string, year = 30) => {
      const renderer = new FakeRenderer();
      createEngine({ renderer, places: near, initial: { year } }).selectPlace(id);
      return renderer.last("flyTo")?.zoom ?? 0;
    };
    // 460 m apart: from zoom 13.2 the rings stand BESIDE_PX apart, Jerusalem still in view.
    const golgotha = zoomOf("golgotha");
    expect(pxApart([35.2297, 31.7786], [35.23417, 31.77667], golgotha)).toBeCloseTo(BESIDE_PX);
    expect(golgotha).toBeGreaterThan(zoomForKind("hill"));
    // The town itself, a mountain far from towns and a region keep their kind's zoom.
    expect(zoomOf("jerusalem")).toBe(zoomForKind("settlement"));
    expect(zoomOf("sinai")).toBe(zoomForKind("mountain"));
    expect(zoomOf("judah")).toBe(zoomForKind("region"));
    // In the exile Jerusalem is not drawn: nothing to set Golgotha apart from.
    expect(zoomOf("golgotha", -560)).toBe(zoomForKind("hill"));
    // placeZoom tells the same zoom without flying (the phone frames a place's sites by it).
    const engine = createEngine({ renderer: new FakeRenderer(), places: near });
    expect(engine.placeZoom("golgotha")).toBe(golgotha);
    expect(engine.placeZoom("judah")).toBe(zoomForKind("region"));
    expect(engine.placeZoom("atlantis")).toBeUndefined();
  });

  it("ignores unknown places", () => {
    const { engine } = setup();
    engine.selectPlace("atlantis");
    expect(engine.store.get().selectedPlace).toBeNull();
  });

  it("opens a merged record's place by the record's old id", () => {
    const aliases = new Map([["capernaum-2", "capernaum"]]);
    const engine = createEngine({
      renderer: new FakeRenderer(),
      places,
      aliases,
      initial: { selectedPlace: "capernaum-2" },
    });
    expect(engine.store.get().selectedPlace).toBe("capernaum");
    engine.selectPlace(null);
    engine.selectPlace("capernaum-2");
    expect(engine.store.get().selectedPlace).toBe("capernaum");
  });

  it("selects without flying when the user clicks the map", () => {
    const { renderer } = setup();
    const flights = renderer.calls.filter((c) => c.op === "flyTo").length;
    renderer.emitPick("capernaum");
    expect(renderer.last("selected")?.placeId).toBe("capernaum");
    expect(renderer.calls.filter((c) => c.op === "flyTo").length).toBe(flights);
    // Only brought out from under the card, at the zoom it was picked at.
    expect(renderer.last("reveal")).toBeDefined();
  });

  it("opens a tour on its whole route, then flies stop by stop", () => {
    const { engine, renderer } = setup();
    engine.startTour("paul-1");
    expect(renderer.calls.at(-1)).toEqual({ op: "fitTo", count: 2 });
    const flights = renderer.calls.filter((c) => c.op === "flyTo").length;
    engine.goToStop(1);
    engine.goToStop(0);
    expect(renderer.calls.filter((c) => c.op === "flyTo").length).toBe(flights + 2);
    // Started at a later stop (a shared link), it goes straight there.
    engine.startTour("paul-1", 1);
    expect(renderer.calls.at(-1)?.op).toBe("flyTo");
  });

  it("runs a tour: sets its year, draws the whole route with the current stop, selects known stops only", () => {
    const { engine, renderer } = setup();
    engine.startTour("paul-1");
    expect(engine.store.get().year).toBe(47);
    // The tour's stops' places told with it: their marks lie under the discs.
    expect(renderer.last("route")).toEqual({
      op: "route",
      points: 2,
      current: 0,
      stops: 2,
      legs: ["foot:2"],
    });
    engine.goToStop(1);
    expect(renderer.last("route")).toEqual({
      op: "route",
      points: 2,
      current: 1,
      stops: 2,
      legs: ["foot:2"],
    });
    expect(engine.store.get().selectedPlace).toBeNull();
    // A stop with its own year moves the slider; back at a stop without one, the tour's.
    expect(engine.store.get().year).toBe(48);
    engine.goToStop(0);
    expect(engine.store.get().year).toBe(47);
    engine.goToStop(1);
    engine.stopTour();
    expect(renderer.last("route")).toMatchObject({ op: "route", points: 0, current: -1, stops: 0 });
  });

  it("focuses a chapter's known places, at its year, and a tour clears it", () => {
    const { engine, renderer } = setup();
    engine.focusPlaces({ ref: "Acts.13", places: ["antioch", "missing", "galilee"], year: 47 });
    expect(engine.store.get().focus).toEqual({ ref: "Acts.13", places: ["antioch", "galilee"] });
    expect(engine.store.get().year).toBe(47);
    expect(renderer.last("tourPlaces")).toEqual({ op: "tourPlaces", count: 2 });
    expect(renderer.last("fitTo")).toEqual({ op: "fitTo", count: 2 });
    // Nothing on the map: no focus, no flight.
    const flights = renderer.calls.filter((c) => c.op === "fitTo").length;
    engine.focusPlaces({ ref: "Obad.1", places: ["missing"] });
    expect(engine.store.get().focus).toBeNull();
    expect(renderer.calls.filter((c) => c.op === "fitTo").length).toBe(flights);
    // A shared link keeps its camera: no flight.
    const before = renderer.calls.filter((c) => c.op === "fitTo").length;
    engine.focusPlaces({ ref: "Acts.13", places: ["antioch"] }, false);
    expect(renderer.calls.filter((c) => c.op === "fitTo").length).toBe(before);
    expect(engine.store.get().focus?.ref).toBe("Acts.13");
    engine.startTour("paul-1");
    expect(engine.store.get().focus).toBeNull();
  });

  it("draws a chapter's way and frames its own places with it", () => {
    const { engine, renderer } = setup();
    engine.focusPlaces({
      ref: "Acts.13",
      places: ["antioch", "galilee"],
      frame: ["antioch"],
      route: [
        [36, 36],
        [33, 35],
      ],
      routePlaces: ["antioch", "antioch"],
    });
    expect(engine.store.get().focus?.route).toHaveLength(2);
    // Whole and still, its stops' places told (only their marks hide under the discs).
    expect(renderer.last("route")).toEqual({
      op: "route",
      points: 2,
      current: 1,
      stops: 2,
      still: true,
    });
    // One place framed, plus the two points of the way.
    expect(renderer.last("fitTo")).toEqual({ op: "fitTo", count: 3 });
    // A tour takes over the route; leaving the chapter clears it.
    engine.focusPlaces(null);
    expect(renderer.last("route")).toEqual({
      op: "route",
      points: 0,
      current: -1,
      stops: 0,
      still: true,
    });
  });

  it("draws each leg as the tour's page does: through its points, along the roads, by kind", () => {
    const renderer = new FakeRenderer();
    const voyage: Tour = {
      id: "voyage",
      year: 47,
      stops: [
        { placeId: "antioch", at: [36.17, 36.23], note: {} },
        { placeId: "capernaum", at: [35.575, 32.881], note: {}, sea: true, via: [[35.5, 34.5]] },
        { placeId: "galilee", at: [35.4, 32.8], note: {}, untold: true },
        { placeId: "capernaum", at: [35.575, 32.881], note: {} },
      ],
    };
    const engine = createEngine({ renderer, places, tours: [tour, voyage] });
    engine.startTour("voyage");
    expect(renderer.last("route")?.legs).toEqual(["sea:3", "untold:2", "foot:2"]);
    // The whole route framed with the point the voyage keeps to.
    expect(renderer.last("fitTo")).toEqual({ op: "fitTo", count: 5 });
    expect(engine.routePoints()).toHaveLength(5);
    // The roads come later (the app loads them): the route is drawn again along them, and
    // only the running tour's.
    const drawn = renderer.calls.filter((c) => c.op === "route").length;
    engine.setLegRoads("paul-1", [
      null,
      [
        [36, 36],
        [35.9, 36.1],
        [35.9, 36.1],
      ],
    ]);
    expect(renderer.calls.filter((c) => c.op === "route").length).toBe(drawn);
    engine.setLegRoads("voyage", [
      null,
      [
        [1, 1],
        [2, 2],
        [3, 3],
      ],
      null,
      [
        [0, 0],
        [35.5, 32.85],
        [0, 0],
      ],
    ]);
    // A voyage and an untold leg never go by road; the walk does, ending on its stops.
    expect(renderer.last("route")?.legs).toEqual(["sea:3", "untold:2", "foot:3"]);
    // A printed sheet: the whole route walked, then as the tour stands again.
    engine.goToStop(1);
    engine.showWholeRoute(true);
    expect(renderer.last("route")).toMatchObject({ current: 4, stops: 4 });
    // The roads arriving while the sheet is drawn keep the route whole.
    engine.setLegRoads("voyage", [null, null, null, null]);
    expect(renderer.last("route")).toMatchObject({
      current: 4,
      legs: ["sea:3", "untold:2", "foot:2"],
    });
    engine.showWholeRoute(false);
    expect(renderer.last("route")).toMatchObject({ current: 1 });
    engine.stopTour();
    expect(engine.routePoints()).toEqual([]);
  });

  it("joins no stops of a tour that is not a way travelled", () => {
    const renderer = new FakeRenderer();
    const letters: Tour = { ...tour, id: "letters", walked: false };
    const engine = createEngine({ renderer, places, tours: [letters] });
    engine.startTour("letters");
    expect(renderer.last("route")?.legs).toEqual(["-"]);
  });

  it("draws a chapter's way as the legs of the tour it is a run of", () => {
    const renderer = new FakeRenderer();
    const voyage: Tour = {
      id: "voyage",
      year: 47,
      stops: [
        { placeId: "capernaum", at: [35.575, 32.881], note: {} },
        { placeId: "antioch", at: [36.17, 36.23], note: {}, sea: true, via: [[35.5, 34.5]] },
        { placeId: "galilee", at: [35.4, 32.8], note: {} },
      ],
    };
    const engine = createEngine({ renderer, places, tours: [voyage] });
    const route: [number, number][] = [
      [35.575, 32.881],
      [36.17, 36.23],
    ];
    engine.focusPlaces({
      ref: "Acts.13",
      places: ["capernaum", "antioch"],
      route,
      routePlaces: ["capernaum", "antioch"],
      routeOf: { tour: "voyage", from: 0 },
    });
    expect(renderer.last("route")).toMatchObject({ still: true, legs: ["sea:3"] });
    expect(engine.store.get().focus?.routeOf).toEqual({ tour: "voyage", from: 0 });
    // A way that is not those stops claims no legs: straight lines, as before.
    engine.focusPlaces({
      ref: "Acts.14",
      places: ["capernaum", "antioch"],
      route,
      routePlaces: ["capernaum", "antioch"],
      routeOf: { tour: "voyage", from: 1 },
    });
    expect(renderer.last("route")).not.toHaveProperty("legs");
  });

  it("starts a tour at a given stop and tells the renderer its places", () => {
    const { engine, renderer } = setup();
    engine.startTour("paul-1", 1);
    expect(engine.store.get().tour).toEqual({ id: "paul-1", step: 1 });
    expect(renderer.last("tourPlaces")).toEqual({ op: "tourPlaces", count: 2 });
    engine.startTour("paul-1", 9);
    expect(engine.store.get().tour?.step).toBe(1);
    engine.stopTour();
    expect(renderer.last("tourPlaces")).toEqual({ op: "tourPlaces", count: 0 });
  });

  it("leaves a tour when another place is picked, not the stop's own", () => {
    const { engine, renderer } = setup();
    engine.startTour("paul-1");
    engine.selectPlace("antioch");
    expect(engine.store.get().tour).not.toBeNull();
    renderer.emitPick("capernaum");
    expect(engine.store.get().tour).toBeNull();
    expect(engine.store.get().selectedPlace).toBe("capernaum");
  });

  it("does not start a tour without stops", () => {
    const renderer = new FakeRenderer();
    const engine = createEngine({
      renderer,
      places,
      tours: [{ id: "empty", year: 47, stops: [] }],
    });
    const calls = renderer.calls.length;
    engine.startTour("empty");
    expect(engine.store.get().tour).toBeNull();
    expect(renderer.calls).toHaveLength(calls);
  });
});

describe("marks without moving the map", () => {
  it("rings a point and takes the ring away", () => {
    const { engine, renderer } = setup();
    engine.highlight([35.2, 31.7]);
    expect(renderer.last("highlight")).toEqual({ op: "highlight", at: [35.2, 31.7] });
    engine.highlight(null);
    expect(renderer.last("highlight")).toEqual({ op: "highlight", at: null });
    expect(renderer.last("flyTo")).toBeUndefined();
  });
});

describe("camera commands", () => {
  it("turns north up without moving away", () => {
    const { engine, renderer } = setup();
    engine.lookAt([35.2, 31.7]);
    engine.northUp();
    expect(renderer.getCamera()).toMatchObject({ center: [35.2, 31.7], bearing: 0 });
  });
});

describe("camera in the store", () => {
  it("holds the settled view the renderer reports", () => {
    const { engine } = setup();
    expect(engine.store.get().camera).not.toBeNull();
    engine.lookAt([23.7, 37.97]);
    expect(engine.store.get().camera?.center).toEqual([23.7, 37.97]);
  });
});

describe("zoomForSpread", () => {
  it("keeps TOUR_ZOOM for a long journey and comes closer for a walk through a city", () => {
    expect(
      zoomForSpread([
        [35.2, 31.8],
        [12.5, 41.9],
      ]),
    ).toBe(TOUR_ZOOM);
    expect(
      zoomForSpread([
        [35.23, 31.78],
        [35.24, 31.77],
        [35.235, 31.775],
      ]),
    ).toBeGreaterThan(12);
    expect(zoomForSpread([])).toBe(TOUR_ZOOM);
  });
});
