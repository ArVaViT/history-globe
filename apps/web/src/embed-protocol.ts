// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { isLocale } from "@hg/model";
import type { Camera, Engine, Renderer } from "@hg/core";
import { chapterFocus, chapterOf, withoutYear } from "./chapter";
import type { LoadedData } from "./data";
import type { EmbedView } from "./embed";
import { cameraInRange, LAYERS, OPT_IN_LAYERS } from "./url";

const viewOf = (engine: Engine): EmbedView => {
  const s = engine.store.get();
  const chapter = chapterOf(s.focus);
  return {
    year: s.year,
    locale: s.locale,
    ...(s.selectedPlace ? { place: s.selectedPlace } : {}),
    ...(s.tour ? { tour: s.tour.id, stop: s.tour.step + 1 } : {}),
    // A person's places are not a chapter: the host gets no ref for them (nor does the URL).
    ...(chapter ? { ref: chapter.ref } : {}),
    ...(s.camera ? { camera: rounded(s.camera) } : {}),
    layers: s.layers,
  };
};

const r = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const rounded = (c: Camera) => ({
  center: [r(c.center[0], 4), r(c.center[1], 4)] as [number, number],
  zoom: r(c.zoom, 2),
  pitch: Math.round(c.pitch),
  bearing: Math.round(c.bearing),
});

/** What the protocol needs of the map: flights, and (optionally) its clicks. */
export type EmbedRenderer = Pick<Renderer, "flyTo"> & Partial<Pick<Renderer, "on">>;

/**
 * The embed protocol's work (docs/embed-protocol.md, v1), loaded only inside a frame: tell
 * the host when the map is ready, when the view settles and which place was clicked, take
 * its views and language. Map-only (`ui=map`), a click on the map itself clears the
 * selection: the host's own box is the card, and it has no close button of ours.
 * Returns what undoes it.
 */
export function attachEmbed(
  renderer: EmbedRenderer | undefined,
  engine: Engine,
  data: LoadedData,
  mapOnly = false,
): () => void {
  // Only a view that differs from the last one sent goes out: the store also changes
  // with every camera move, and a host that answers each message must not loop.
  let last = "";
  const post = (type: string) => {
    const view = viewOf(engine);
    const key = JSON.stringify(view);
    if (type === "hg:view-changed" && key === last) return;
    last = key;
    window.parent.postMessage({ type, v: 1, view }, "*");
  };
  post("hg:ready");
  // Every click on a place, the selected one too: the store does not change then, so
  // hg:view-changed stays silent, and a host that closed its box would not hear it.
  const offPick = renderer?.on?.("pick", (place) => {
    window.parent.postMessage({ type: "hg:place-clicked", v: 1, place }, "*");
  });
  // Nothing selected and no tour, as Escape leaves the map: what `place: null` asks for.
  const clear = () => {
    const s = engine.store.get();
    if (s.selectedPlace !== null) engine.selectPlace(null);
    if (s.tour) engine.stopTour();
  };
  // Map-only, a click on the map itself (not a drag, a double-click or a press that stopped
  // the camera: empty-click.ts) puts the place away, as closing the card would; a tour under
  // way goes on, the host ends it.
  const offNone = mapOnly
    ? renderer?.on?.("pickNone", () => {
        if (engine.store.get().selectedPlace !== null) engine.selectPlace(null);
      })
    : undefined;
  let timer = 0;
  const off = engine.store.subscribe(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      post("hg:view-changed");
    }, 400);
  });
  const onMessage = (e: MessageEvent) => {
    if (e.source !== window.parent || typeof e.data !== "object" || e.data === null) return;
    const m = e.data as {
      type?: unknown;
      v?: unknown;
      view?: (Omit<Partial<EmbedView>, "place"> & { place?: string | null }) | null;
      locale?: unknown;
    };
    if (m.v !== 1) return;
    if (m.type === "hg:set-locale" && isLocale(m.locale)) engine.setLocale(m.locale);
    if (m.type !== "hg:set-view" || typeof m.view !== "object" || m.view === null) return;
    // What already holds is left alone: no flight for a view the map already shows.
    const v = m.view;
    const s = engine.store.get();
    const year = Number.isFinite(v.year) ? Math.round(v.year ?? 0) : undefined;
    if (year !== undefined && year !== s.year) engine.setYear(year);
    if (typeof v.tour === "string" && data.tours.some((t) => t.id === v.tour)) {
      const step = Number.isInteger(v.stop) && (v.stop ?? 0) >= 1 ? (v.stop ?? 1) - 1 : 0;
      if (s.tour?.id !== v.tour || s.tour.step !== step) engine.startTour(v.tour, step);
      return;
    }
    if (typeof v.ref === "string" && v.ref !== s.focus?.ref) {
      const focus = chapterFocus(data, v.ref);
      if (focus) engine.focusPlaces(year !== undefined ? withoutYear(focus) : focus);
    }
    // `null` clears the selection (and a tour under way). The place already selected is
    // flown to again (the reader may have moved away) unless the view names a camera too: a
    // host that sends back the view it was told keeps the camera the reader left.
    if (v.place === null) clear();
    // A merged record's old id names its place (ADR 0022).
    const place = typeof v.place === "string" ? (data.aliases.get(v.place) ?? v.place) : null;
    if (
      place !== null &&
      data.byId.has(place) &&
      (place !== s.selectedPlace || v.camera === undefined)
    )
      engine.selectPlace(place);
    if (v.layers)
      for (const k of [...LAYERS, ...OPT_IN_LAYERS]) {
        const on = v.layers[k];
        if (typeof on === "boolean" && on !== s.layers[k]) engine.setLayer(k, on);
      }
    const c = v.camera;
    const [lon, lat] = Array.isArray(c?.center) ? c.center : [NaN, NaN];
    if (renderer && c && Number.isFinite(lon) && Number.isFinite(lat)) {
      const target = cameraInRange({
        center: [lon, lat] as const,
        ...(Number.isFinite(c.zoom) ? { zoom: c.zoom } : {}),
        ...(Number.isFinite(c.pitch) ? { pitch: c.pitch } : {}),
        ...(Number.isFinite(c.bearing) ? { bearing: c.bearing } : {}),
      });
      // A camera already there is not flown to again.
      if (
        JSON.stringify(rounded({ ...s.camera, ...target } as Camera)) !==
        JSON.stringify(s.camera && rounded(s.camera))
      )
        renderer.flyTo(target, 1200);
    }
  };
  window.addEventListener("message", onMessage);
  return () => {
    off();
    offPick?.();
    offNone?.();
    window.clearTimeout(timer);
    window.removeEventListener("message", onMessage);
  };
}
