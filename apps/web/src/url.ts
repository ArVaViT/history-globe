// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { YEAR_MAX, YEAR_MIN, type Camera, type LayerVisibility } from "@hg/core";
import { isLocale, type Locale, type SiteLocale } from "@hg/model";
import { LESSON } from "./lesson";
import { readPref, writePref } from "./storage";

/** The shareable view (ADR 0006): everything needed to reopen the same scene. */
export interface UrlView {
  readonly year?: number;
  readonly place?: string;
  readonly camera?: Camera;
  readonly locale?: Locale;
  /**
   * `hide=relief,roads`: the listed layers off (older links: `layers=`, the listed on);
   * `show=events`: a layer off by default (OPT_IN_LAYERS) turned on.
   */
  readonly layers?: LayerVisibility;
  /** A tour to start (its id is checked against the loaded tours). */
  readonly tour?: string;
  /** The tour's stop, counted from 1 as the card shows it. */
  readonly stop?: number;
  /** A chapter shown on the map (OSIS, English numbering): `ref=Acts.16`. */
  readonly ref?: string;
  /** Inside another site's page (`embed=1`, docs/embed-protocol.md): the map alone. */
  readonly embed?: boolean;
  /**
   * Embedded with `ui=map`: the map alone, for a host with its own search and place box (no
   * card, no chapter bar, the year folded, the link to the globe kept). Only in an embed.
   */
  readonly mapOnly?: boolean;
  /**
   * Two places with the distance between them shown (`measure=a15257a,aaf03fa`, the "how far"
   * question pages): the distance tool open, the first as "from". Whether the data has them,
   * the app checks on loading.
   */
  readonly measure?: readonly [string, string];
}

/**
 * A place id: OpenBible's (`a` and six hex digits), or an ancient site's, by its Pleiades
 * number or, without one, its Wikidata item.
 */
const PLACE_ID = /^(a[0-9a-f]{6}|\d{1,12}|Q\d{1,12})$/;

/** Every layer, as links and the embed protocol name them. */
export const LAYERS = [
  "borders",
  "places",
  "relief",
  "routes",
  "roads",
  "battles",
] as const satisfies readonly (keyof LayerVisibility)[];
/** The layers an older `layers=` link could list: a layer added since stays on in it. */
const LISTED_LAYERS: readonly string[] = ["borders", "places", "relief", "routes", "roads"];

/**
 * The layers off until the reader turns them on: a link names them in `show=` when they are on,
 * so the default view keeps a short link and `hide=` keeps meaning what it always meant.
 */
export const OPT_IN_LAYERS = ["events"] as const satisfies readonly (keyof LayerVisibility)[];

const layersWhere = (
  on: (layer: (typeof LAYERS)[number]) => boolean,
  shown: readonly string[] = [],
): LayerVisibility => ({
  borders: on("borders"),
  places: on("places"),
  relief: on("relief"),
  routes: on("routes"),
  roads: on("roads"),
  battles: on("battles"),
  events: shown.includes("events"),
});

const LOCALE_KEY = "hg:locale";

/**
 * Browser language tags whose language the site publishes under another code: any Norwegian
 * (`no`, `nn`, `nb-NO`) opens the Bokmål, Filipino (`fil`, `fil-PH`) the Tagalog. Every other
 * language is its base tag already (`sr-Cyrl` and `sr-RS` are `sr`, `ro-MD` is `ro`).
 */
const TAG_ALIASES: Readonly<Record<string, string>> = { no: "nb", nn: "nb", fil: "tl" };

/** The site's code for a browser language tag ("pt-BR" → pt, "fil-PH" → tl), published or not. */
export function localeOfTag(tag: string): string {
  const base = tag.toLowerCase().split("-")[0] ?? "";
  return TAG_ALIASES[base] ?? base;
}

/** Keeps the language a reader picked in the settings, for links that name none. */
export function rememberLocale(locale: string): void {
  if (isLocale(locale)) writePref(LOCALE_KEY, locale);
}

/**
 * The language to open in when the link names none: the one the reader picked before, else
 * the first of the browser's languages the site is published in ("pt-BR" → pt, localeOfTag),
 * else English.
 */
export function preferredLocale(
  // Old web views have no navigator.languages, only navigator.language.
  languages: readonly string[] = typeof navigator === "undefined"
    ? []
    : "languages" in navigator && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language],
  saved: () => string | null = () => readPref(LOCALE_KEY),
): SiteLocale {
  const picked = saved();
  if (isLocale(picked)) return picked;
  for (const tag of languages) {
    const code = localeOfTag(tag);
    if (isLocale(code)) return code;
  }
  return "en";
}

/**
 * The language a view opens in: the link's, else the reader's (preferredLocale). A map
 * embedded in another site without one takes the browser's language, not the one the reader
 * picked on this site: the host's page decides what its readers see.
 */
export function startLocale(view: UrlView): SiteLocale {
  if (view.locale && isLocale(view.locale)) return view.locale;
  return view.embed ? preferredLocale(undefined, () => null) : preferredLocale();
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Into [-180, 180): the same meridian however many turns the link adds. */
const wrap180 = (v: number) => (v >= -180 && v < 180 ? v : ((((v + 180) % 360) + 360) % 360) - 180);

/**
 * A camera from outside (a link, a host page) brought into range: out-of-range values make
 * MapLibre throw before the first frame. The parts it lacks stay out.
 */
export function cameraInRange<C extends Partial<Camera>>(c: C): C {
  return {
    ...c,
    ...(c.center ? { center: [wrap180(c.center[0]), clamp(c.center[1], -85, 85)] } : {}),
    ...(c.zoom === undefined ? {} : { zoom: clamp(c.zoom, 0, 22) }),
    ...(c.pitch === undefined ? {} : { pitch: clamp(c.pitch, 0, 80) }),
    ...(c.bearing === undefined ? {} : { bearing: wrap180(c.bearing) }),
  };
}

export function readUrl(
  search = window.location.search,
  path = typeof window === "undefined" ? "/" : window.location.pathname,
): UrlView {
  const p = new URLSearchParams(search);
  const view: { -readonly [K in keyof UrlView]: UrlView[K] } = {};
  const yearText = p.get("year")?.trim() ?? "";
  const year = Number(yearText);
  if (yearText !== "" && Number.isInteger(year)) view.year = clamp(year, YEAR_MIN, YEAR_MAX);
  const place = p.get("place");
  if (place && PLACE_ID.test(place)) view.place = place;
  const cam = p.get("camera")?.split(",").map(Number);
  if (cam?.length === 5 && cam.every(Number.isFinite)) {
    const [lon = 0, lat = 0, zoom = 0, pitch = 0, bearing = 0] = cam;
    view.camera = cameraInRange({ center: [lon, lat], zoom, pitch, bearing });
  }
  const locale = p.get("locale");
  if (isLocale(locale)) view.locale = locale;
  const hidden = p.get("hide")?.split(",");
  // `ancient` in an older link is passed over: the ancient world's places are places now.
  const listed = p.get("layers")?.split(",");
  const shown = (p.get("show")?.split(",") ?? []).filter((l) =>
    (OPT_IN_LAYERS as readonly string[]).includes(l),
  );
  if (hidden?.some((l) => (LAYERS as readonly string[]).includes(l))) {
    view.layers = layersWhere((l) => !hidden.includes(l), shown);
  } else if (listed?.some((l) => (LAYERS as readonly string[]).includes(l))) {
    view.layers = layersWhere((l) => listed.includes(l) || !LISTED_LAYERS.includes(l), shown);
  } else if (shown.length > 0) {
    view.layers = layersWhere(() => true, shown);
  }
  const tour = p.get("tour");
  if (tour && /^[a-z0-9-]{1,40}$/.test(tour)) {
    view.tour = tour;
    const stop = Number(p.get("stop"));
    if (Number.isInteger(stop) && stop >= 1 && stop <= 500) view.stop = stop;
  }
  // The embed address itself, served as the app by hosts that skip the redirect page.
  if (p.get("embed") === "1" || /\/embed\/v1\/?$/.test(path)) view.embed = true;
  // The globe's own page keeps its whole interface whatever a link says.
  if (view.embed && p.get("ui") === "map") view.mapOnly = true;
  const ref = p.get("ref");
  const part = "[1-4]?[A-Za-z]{2,6}\\.\\d{1,3}(?:\\.\\d{1,3})?";
  // A chapter, a range, or a whole book (`ref=Acts`).
  if (ref && (new RegExp(`^${part}(?:-${part})?$`).test(ref) || /^[1-4]?[A-Za-z]{2,6}$/.test(ref)))
    view.ref = ref;
  // Two different place ids, or nothing: a distance needs both ends.
  const [from, to, ...more] = p.get("measure")?.split(",") ?? [];
  if (from && to && more.length === 0 && from !== to && PLACE_ID.test(from) && PLACE_ID.test(to))
    view.measure = [from, to];
  return view;
}

type WritableView = Required<Pick<UrlView, "year" | "camera" | "locale">> &
  Pick<UrlView, "place" | "layers" | "tour" | "stop" | "ref" | "measure">;

export function writeUrl(view: WritableView, push = false): void {
  const url = `?${viewSearch(view, window.location.search)}`;
  // A new place, tour or chapter is a step Back returns from; the camera and the year are not.
  if (push) window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

/** The query string for a view. Parameters this app does not own (theme from an
 * embedding host, docs/embed-protocol.md) are kept, not wiped. */
export function viewSearch(view: WritableView, current = ""): string {
  const p = new URLSearchParams(current);
  p.set("year", String(view.year));
  if (view.place) p.set("place", view.place);
  else p.delete("place");
  const c = view.camera;
  p.set(
    "camera",
    [
      c.center[0].toFixed(4),
      c.center[1].toFixed(4),
      c.zoom.toFixed(2),
      c.pitch.toFixed(0),
      c.bearing.toFixed(0),
    ].join(","),
  );
  p.set("locale", view.locale);
  // Layers are written only when some are off: the default view keeps a short link.
  const off = view.layers ? LAYERS.filter((l) => !view.layers?.[l]) : [];
  p.delete("layers");
  if (off.length > 0) p.set("hide", off.join(","));
  else p.delete("hide");
  const on = view.layers ? OPT_IN_LAYERS.filter((l) => view.layers?.[l]) : [];
  if (on.length > 0) p.set("show", on.join(","));
  else p.delete("show");
  if (view.tour) p.set("tour", view.tour);
  else p.delete("tour");
  // A lesson's places and name stay in the link while one of its places is open (a
  // reload or a copied link keeps the lesson); another tour takes them out.
  if (view.tour && view.tour !== LESSON) {
    p.delete("lesson");
    p.delete("title");
  }
  // The first stop is where a tour starts anyway: only later ones are written.
  if (view.tour && view.stop !== undefined && view.stop > 1) p.set("stop", String(view.stop));
  else p.delete("stop");
  if (view.ref) p.set("ref", view.ref);
  else p.delete("ref");
  // The distance shown stays in the link while both its ends are set; closing the tool takes
  // it out, so a copied link never reopens a measurement no longer on the map.
  if (view.measure) p.set("measure", view.measure.join(","));
  else p.delete("measure");
  return p.toString();
}

/**
 * The query string of the embed's link to the whole globe (EmbedBar): the frame's view
 * without the frame's own marks, `embed` and its map-only look (`ui`), so the globe opens
 * whole at the same place, year and camera.
 */
export function globeLinkSearch(search: string): string {
  const p = new URLSearchParams(search);
  p.delete("embed");
  p.delete("ui");
  return p.toString();
}
