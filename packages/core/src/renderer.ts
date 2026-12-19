// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { ALL_LOCALES, type Locale } from "@hg/model";
import type { RouteLeg } from "./route-lines.ts";
import type { LayerVisibility } from "./state.ts";

export type LonLat = readonly [number, number];

export interface Camera {
  readonly center: LonLat;
  readonly zoom: number;
  readonly pitch: number;
  readonly bearing: number;
}

export interface PolityName {
  readonly name: string;
  /** The name in each language the data has one in ("ru" → "Ассирия"). */
  readonly names?: Readonly<Record<string, string>>;
  /** In the years it was a vassal or client: "under Assyria". */
  readonly vassal?: string;
  readonly vassals?: Readonly<Record<string, string>>;
}

/** A state's name, and its vassal line, in the reader's language or English. */
export function polityText(p: PolityName, locale: string): { name: string; vassal?: string } {
  const vassal = p.vassals?.[locale] ?? p.vassal;
  return { name: p.names?.[locale] ?? p.name, ...(vassal ? { vassal } : {}) };
}

/** A place reached in the travel-time view: where it is and its band of days (0–4). */
export interface TravelPoint {
  readonly at: LonLat;
  readonly band: number;
}

export interface BattleInfo {
  /** The battle's name in each language the data has it in; English always. */
  readonly names: Readonly<Partial<Record<Locale, string>>> & { readonly en: string };
  readonly year: number;
  readonly approx: boolean;
}

/** A battle's mark (its battles.geojson properties) for the hover tip; null without a name or a year. */
export function battleInfo(
  p: Readonly<Record<string, unknown>> | null | undefined,
): BattleInfo | null {
  if (typeof p?.["en"] !== "string" || typeof p["year"] !== "number") return null;
  const names: Partial<Record<Locale, string>> = {};
  for (const locale of ALL_LOCALES) {
    const name = p[locale];
    if (typeof name === "string") names[locale] = name;
  }
  return { names: { ...names, en: p["en"] }, year: p["year"], approx: p["approx"] === true };
}

export interface RendererEvents {
  /** A place was clicked on the map (again, too, when it is already selected). */
  pick: (placeId: string) => void;
  /** A click on the map that hit no place and no battle's mark: the map itself. */
  pickNone: () => void;
  /** Hover changed; null when the pointer leaves all places. `at` is in screen pixels. */
  hover: (placeId: string | null, at: { readonly x: number; readonly y: number } | null) => void;
  /** The states under the pointer when it is over no place (topmost first), or null. */
  hoverPolity: (
    polities: readonly PolityName[] | null,
    at: { readonly x: number; readonly y: number } | null,
  ) => void;
  /** A battle's mark under the pointer (its name and year); null when it leaves. */
  hoverBattle: (
    battle: BattleInfo | null,
    at: { readonly x: number; readonly y: number } | null,
  ) => void;
  /** The map finished its first full load and is interactive. */
  ready: () => void;
  /** Camera settled after user interaction or a flight. */
  cameraChanged: (camera: Camera) => void;
}

/**
 * Port between the engine and whatever draws the globe (ADR 0004). MapLibre in the app,
 * FakeRenderer in unit tests.
 */
export interface Renderer {
  setYear(year: number): void;
  setLocale(locale: Locale): void;
  setLayers(layers: LayerVisibility): void;
  setSelected(placeId: string | null): void;
  /** A soft ring at a point, or none: a place named in the text under the reader's pointer. */
  highlight(at: LonLat | null): void;
  flyTo(target: Partial<Camera> & { readonly center: LonLat }, durationMs?: number): void;
  /** Pan, keeping the zoom, if the point lies under the panels and cards. */
  reveal(at: LonLat): void;
  /** The Bible alone (a setting): what it does not tell steps off the map. */
  setBibleOnly(on: boolean): void;
  /** Names kept off the map (a quiz's answers until given): place ids, or none. */
  setHiddenNames(ids: readonly string[]): void;
  /**
   * Days of travel from a place (the ORBIS model, packages/model/src/orbis.ts): each place it
   * reaches coloured by its band, 0 (within 3 days) to 4 (over 30); null takes them off.
   */
  setTravel(points: readonly TravelPoint[] | null): void;
  setRoute(
    coordinates: readonly LonLat[],
    currentIndex: number,
    options?: {
      /** The places the stops stand at: their own marks lie under the stops' discs. */
      readonly placeIds?: readonly string[];
      /** A way shown whole (a chapter's), not one being walked: no lights, no current stop. */
      readonly still?: boolean;
      /**
       * Each leg by the stop it leads to (route-lines.ts): its kind and its line, null where
       * none is drawn. Without them the stops are joined by straight lines on foot.
       */
      readonly legs?: readonly (RouteLeg | null)[];
    },
  ): void;
  /** The places of the running tour (empty when none): the rest of the map steps back. */
  setTourPlaces(placeIds: readonly string[]): void;
  /**
   * Frame these points (a chapter's places), clear of the interface; no closer than
   * `maxZoom` (9 when not given).
   */
  fitTo(points: readonly LonLat[], options?: { readonly maxZoom?: number }): void;
  getCamera(): Camera;
  on<E extends keyof RendererEvents>(event: E, handler: RendererEvents[E]): () => void;
  destroy(): void;
}
