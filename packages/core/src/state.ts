// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import type { Locale } from "@hg/model";
import type { Camera, LonLat } from "./renderer.ts";

export interface LayerVisibility {
  readonly borders: boolean;
  readonly places: boolean;
  readonly relief: boolean;
  readonly routes: boolean;
  /** Roman roads (Itiner-e), from 312 BC and zoom 5. */
  readonly roads: boolean;
  /** Battles and sieges, each in its years (content/battles.yaml). */
  readonly battles: boolean;
  /** Dated events (content/events.yaml), each in its years; off until the reader turns it on. */
  readonly events: boolean;
}

export interface TourState {
  readonly id: string;
  readonly step: number;
}

/** A chapter's places, picked out without a tour. */
export interface Focus {
  /** The chapter (OSIS, `Acts.16`). */
  readonly ref: string;
  readonly places: readonly string[];
  /** The way the chapter's stops were travelled (a tour's legs that read it), if any. */
  readonly route?: readonly LonLat[];
  /** The places of the way's stops, in its order (their marks lie under the discs). */
  readonly routePlaces?: readonly string[];
  /**
   * The tour the way is a run of, and the index of its first stop: its legs are then drawn
   * as the tour's (through their points round the water, along the roads, by sea dashed).
   */
  readonly routeOf?: { readonly tour: string; readonly from: number };
}

/** The single store of globe state (ADR 0004). */
export interface GlobeState {
  readonly year: number;
  readonly selectedPlace: string | null;
  readonly locale: Locale;
  readonly layers: LayerVisibility;
  readonly tour: TourState | null;
  /**
   * Places picked out without a tour (a chapter typed in the search): the rest of the map
   * steps back as during a tour. A tour, once started, takes over. The link keeps its `ref`
   * and the interface shows it in its language.
   */
  readonly focus: Focus | null;
  /**
   * The settled view, as the renderer reports it after each move. It flows one way,
   * renderer → store: the camera is moved by commands (selectPlace, lookAt, tours).
   */
  readonly camera: Camera | null;
}

export const DEFAULT_STATE: GlobeState = {
  year: 30,
  selectedPlace: null,
  locale: "en",
  layers: {
    borders: true,
    places: true,
    relief: true,
    routes: true,
    roads: true,
    battles: true,
    events: false,
  },
  tour: null,
  focus: null,
  camera: null,
};

export type Listener = (state: GlobeState, previous: GlobeState) => void;

export interface Store {
  readonly get: () => GlobeState;
  readonly set: (patch: Partial<GlobeState>) => void;
  readonly subscribe: (listener: Listener) => () => void;
}

export function createStore(initial: GlobeState = DEFAULT_STATE): Store {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set: (patch) => {
      const previous = state;
      state = { ...state, ...patch };
      for (const l of listeners) l(state, previous);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
