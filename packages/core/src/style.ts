// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import type {
  ExpressionSpecification,
  LayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";
import { DOT_RADIUS } from "./icons.ts";
import { LAST_ZOOM } from "./majors.ts";
import {
  MAP_FONT,
  MAP_FONT_ITALIC,
  T,
  YEAR,
  LOCALE,
  ERA_FILTER,
  SITES_OF_SELECTED,
  inLocale,
  hasInLocale,
  SITE_LABEL,
  SHARE,
  POLITY_LABEL_OFFSETS,
  NAME,
  HAS_LOCAL_NAME,
  UNCERTAIN_SITE,
  WARM,
  polityColor,
  focusMask,
  hasIcon,
  ICON_OF_KIND,
  OUT_OF_TIME,
  IS_SELECTED,
  OFF_TOUR,
  IN_TOUR,
  NOT_HIDDEN,
  LABEL_IN_TIME,
  NOT_TOURING,
  NOT_DUP,
  PLACE_ORDER,
  placeOpacity,
  isSettlement,
  isArea,
  isWater,
  isLandmark,
  visibleAtZoom,
  labelledAtZoom,
  LABEL_PADDING,
  BATTLE_YEAR_WINDOW,
  EVENT_RING,
  TRAVEL_COLORS,
  HOVER_STATE,
  ROAD_MINZOOM,
  ROADS_FROM,
  SELECTED_STATE,
  PICKED,
  TOWN_MARK,
  TOWN_MARK_SIZE,
  markOpacity,
} from "./style-expressions.ts";
export { inFocus } from "./style-expressions.ts";

export interface StyleOptions {
  /** Base URL of the data release, e.g. "/data". */
  readonly dataUrl: string;
  /** Terrain tiles in Terrarium encoding. */
  readonly terrainTiles: string;
  readonly terrainAttribution: string;
  /** font-faces for map labels: family name → WOFF2 files with unicode ranges. */
  readonly fonts: Readonly<Record<string, readonly { url: string; unicodeRange: string }[]>>;
  readonly initialYear: number;
  readonly initialLocale: string;
}

type SymbolLayout = NonNullable<SymbolLayerSpecification["layout"]>;
type SymbolPaint = NonNullable<SymbolLayerSpecification["paint"]>;

/** A town is named at this zoom (the dot alone otherwise: place-dot). */
export const TOWN_NAMED: ExpressionSpecification = [
  "all",
  isSettlement,
  visibleAtZoom,
  labelledAtZoom,
  LABEL_IN_TIME,
  NOT_HIDDEN,
  HAS_LOCAL_NAME,
  NOT_DUP,
  ["!", OFF_TOUR],
  // Another name of a place on the same point (Zion for Jerusalem) is named only up
  // close, unless it is the one picked: at a region's zoom it crowded out its city.
  ["any", ["!=", ["get", "where_tpl"], "same"], [">=", ["zoom"], 11], IS_SELECTED, IN_TOUR],
];
/** TOWN_NAMED for a picked town, whose zoom rules always let it be named. */
const PICKED_NAMED: ExpressionSpecification = [
  "all",
  NOT_HIDDEN,
  HAS_LOCAL_NAME,
  NOT_DUP,
  ["!", OFF_TOUR],
];

/**
 * A great town (rank 0, not a second name on its point) standing in the year, not picked,
 * no tour or chapter in focus: drawn with its name by place-label-major, from its own
 * source (majors.ts), and left out of the town layers here. Placed with the other towns,
 * Tyre's name and the room kept round it took Damascus off the map at zoom 4.
 */
export const MAJOR_TOWN: ExpressionSpecification = [
  "all",
  isSettlement,
  ["==", ["get", "rank"], 0],
  ["!=", ["get", "where_tpl"], "same"],
  ["!", OUT_OF_TIME],
  ["!", PICKED],
  NOT_TOURING,
];
/** The great town keeps its ring at the tile's zoom (majors.ts thinMajors, `keep`). */
export const MAJOR_KEPT: ExpressionSpecification = [
  "any",
  [">=", ["zoom"], LAST_ZOOM],
  ["==", ["%", ["floor", ["/", ["to-number", ["get", "keep"], 0], ["^", 2, ["zoom"]]]], 2], 1],
];

const TOWN_MARK_LAYOUT: SymbolLayout = {
  "icon-image": TOWN_MARK,
  "icon-size": TOWN_MARK_SIZE,
  // The mark's image already has its halo's room round it.
  "icon-padding": 0,
  "symbol-sort-key": PLACE_ORDER,
};
const TOWN_MARK_PAINT: SymbolPaint = {
  "icon-color": ["case", SELECTED_STATE, T.gold, T.accent],
  "icon-halo-color": T.halo,
  "icon-halo-width": [
    "case",
    HOVER_STATE,
    2.6,
    ["all", UNCERTAIN_SITE, ["!", SELECTED_STATE]],
    1.8,
    1.6,
  ],
  "icon-opacity": markOpacity(0.3),
};
const TOWN_TEXT_LAYOUT: SymbolLayout = {
  "text-font": [MAP_FONT],
  // A chapter's or a tour's places, picked out, in one size, as their marks are.
  // The great cities grow from zoom 9 in: at zoom 10 Jerusalem stood at the villages'
  // size among 150 names. Not before: the tiles lay names out at the size one zoom in,
  // and growing from 8 already cost Bethlehem its name at 8.
  "text-size": [
    "interpolate",
    ["linear"],
    ["zoom"],
    9,
    ["case", IN_TOUR, 13.5, ["match", ["get", "rank"], 0, 15, 1, 13.5, 2, 12.5, 11.5]],
    11,
    ["case", IN_TOUR, 13.5, ["match", ["get", "rank"], 0, 17, 1, 14.5, 2, 12.5, 11]],
  ],
  "text-variable-anchor": ["top", "bottom", "right", "left"],
  "text-radial-offset": 0.8,
  "text-justify": "auto",
  "text-padding": LABEL_PADDING,
  // No room for the name: the mark stays alone.
  "text-optional": true,
};
const TOWN_TEXT_PAINT: SymbolPaint = {
  "text-color": ["case", SELECTED_STATE, T.accent, T.ink],
  "text-halo-color": T.halo,
  // A faded name has no halo: on the dark sea a light one read as a smudge.
  "text-halo-width": ["case", OUT_OF_TIME, 0, 1.6],
  "text-opacity": placeOpacity(0.45),
};

/** Places drawn with a mark of their own kind: landmarks, and rivers known by a point. */
const LANDMARK_MARKED: ExpressionSpecification = ["any", isLandmark, ["all", isWater, hasIcon]];
/** A landmark's icon (icons.ts), or a small dark dot for a kind without one. */
const LANDMARK_MARK: ExpressionSpecification = ["case", hasIcon, ICON_OF_KIND, "hg-dot"];
const LANDMARK_NAMED: ExpressionSpecification = [
  "all",
  isLandmark,
  visibleAtZoom,
  labelledAtZoom,
  LABEL_IN_TIME,
  NOT_HIDDEN,
  HAS_LOCAL_NAME,
  NOT_DUP,
  ["!", IS_SELECTED],
  ["!", OFF_TOUR],
];
/** A river, wadi or canal known by a point (seas and lakes: place-label-sea). */
const WATER_NAMED: ExpressionSpecification = [
  "all",
  isWater,
  NOT_HIDDEN,
  ["!=", ["get", "kind"], "body of water"],
  visibleAtZoom,
  NOT_DUP,
  ["!", IS_SELECTED],
  ["!", OFF_TOUR],
];
const LANDMARK_MARK_LAYOUT: SymbolLayout = {
  "icon-image": LANDMARK_MARK,
  "icon-size": [
    "case",
    hasIcon,
    ["match", ["get", "rank"], 0, 1.35, 1, 1.2, 1],
    ["case", IS_SELECTED, 6 / DOT_RADIUS, 2.6 / DOT_RADIUS],
  ],
  "icon-padding": 0,
  "symbol-sort-key": PLACE_ORDER,
};
const LANDMARK_MARK_PAINT: SymbolPaint = {
  "icon-color": [
    "case",
    SELECTED_STATE,
    T.gold,
    ["match", ["get", "kind"], ["river", "wadi", "canal"], T.water, T.landmark],
  ],
  "icon-halo-color": T.halo,
  "icon-halo-width": ["case", HOVER_STATE, ["case", hasIcon, 3, 2.6], hasIcon, 1.6, 1.2],
  "icon-opacity": markOpacity(0.3),
};

/** A town standing in the year, or one the reader asked for whenever it stood. */
const TOWN_IN_TIME: ExpressionSpecification = ["any", ["!", OUT_OF_TIME], IS_SELECTED, IN_TOUR];
/** A town layer's filter, for the towns standing in the year or for the others (`-past`). */
const inTime = (filter: ExpressionSpecification, past: boolean): ExpressionSpecification => [
  "all",
  filter,
  past ? ["!", TOWN_IN_TIME] : TOWN_IN_TIME,
];

/**
 * The towns not named at this zoom (the least-named before zoom 10, a second record of a
 * name, a name the map's language lacks…): their dots alone, after the named ones.
 */
const placeDot = (past: boolean): LayerSpecification => ({
  id: past ? "place-dot-past" : "place-dot",
  type: "symbol",
  source: "places",
  metadata: { group: "places" },
  filter: inTime(
    ["all", isSettlement, visibleAtZoom, ["!", PICKED], ["!", TOWN_NAMED], ["!", MAJOR_TOWN]],
    past,
  ),
  layout: TOWN_MARK_LAYOUT,
  paint: TOWN_MARK_PAINT,
});

/**
 * A town's mark and its name, placed together: the most named first, a name moved round the
 * marks already placed or left off, a mark that would cover another or a name left off with
 * its name.
 */
const placeLabel = (past: boolean): LayerSpecification => ({
  id: past ? "place-label-past" : "place-label",
  type: "symbol",
  source: "places",
  metadata: { group: "places" },
  filter: inTime(["all", TOWN_NAMED, ["!", PICKED], ["!", MAJOR_TOWN]], past),
  layout: { ...TOWN_MARK_LAYOUT, ...TOWN_TEXT_LAYOUT, "text-field": NAME },
  paint: { ...TOWN_MARK_PAINT, ...TOWN_TEXT_PAINT },
});

/** An empire's fine grid of label points (build_data.py) only from zoom 6, a tile's whole zoom. */
const POLITY_TIER: ExpressionSpecification = [
  "any",
  ["<", ["coalesce", ["get", "tier"], 0], 2],
  [">=", ["zoom"], 6],
];

const POLITY_TEXT_LAYOUT: SymbolLayout = {
  // A vassal's second line, smaller: "JUDAH / under Assyria".
  "text-field": [
    "case",
    ["has", "v"],
    ["format", ["upcase", NAME], {}, "\n", {}, inLocale("v"), { "font-scale": 0.9 }],
    ["upcase", NAME],
  ],
  "text-font": [MAP_FONT],
  // The size follows the state's area, never below a readable size: a small state's name
  // (Judah, Israel, Philistia) came out at 6 px at a region's view.
  "text-size": [
    "interpolate",
    ["linear"],
    ["zoom"],
    3,
    ["max", 9, ["*", ["get", "size"], 2.6]],
    6,
    ["max", 11, ["*", ["get", "size"], 3.7]],
    8,
    ["max", 13, ["*", ["get", "size"], 4.4]],
  ],
  "text-letter-spacing": 0.28,
  "text-max-width": 7,
  "symbol-sort-key": ["-", 0, ["get", "size"]],
  // Some padding keeps an empire's anchors from crowding one view; 48 px made the box so
  // large that a river label nearby left the Neo-Babylonian Empire unnamed.
  "text-padding": 16,
};

const POLITY_LABEL: SymbolLayerSpecification = {
  id: "polity-label",
  type: "symbol",
  source: "polity-labels",
  filter: [
    "all",
    ERA_FILTER,
    POLITY_TIER,
    // A pinned name (polity-label-pin) takes over from zoom 6.
    ["any", ["!", ["has", "pin"]], ["<", ["zoom"], 6]],
    // At a continent's view one point names each state (build_data.py lead_anchor): its grid
    // of points would name Parthia three times across the screen.
    ["any", ["has", "lead"], [">=", ["zoom"], 4]],
  ],
  metadata: { group: "borders" },
  minzoom: 2.5,
  layout: {
    ...POLITY_TEXT_LAYOUT,
    // Room to move off a town instead of disappearing: two ems in eight directions. Assyria's
    // point lies at Nineveh, and a step of 1.2 ems left it unnamed at 701 BC.
    "text-variable-anchor-offset": POLITY_LABEL_OFFSETS,
    "text-allow-overlap": false,
  },
  paint: {
    "text-color": T.polityLabel,
    "text-opacity": 0.82,
    "text-halo-color": T.halo,
    "text-halo-width": 1.2,
  },
};

/** The ground: land, relief, states, water, rivers, roads and the focus mask. */
const BASE_LAYERS: LayerSpecification[] = [
  // The globe is land; the water layer paints seas and lakes over it. A separate land
  // polygon (a fifth of the data download) would only be covered again.
  { id: "land", type: "background", paint: { "background-color": T.land } },
  {
    id: "relief",
    type: "color-relief",
    source: "dem",
    metadata: { group: "relief" },
    paint: {
      "color-relief-color": [
        "interpolate",
        ["linear"],
        ["elevation"],
        -450,
        "#d4c79f",
        0,
        "#ece2c6",
        200,
        "#e7dab8",
        600,
        "#dccaa4",
        1200,
        "#cfb893",
        2000,
        "#c1aa89",
        3000,
        "#d8d1c4",
        4500,
        "#f2efe9",
      ],
    },
  },
  {
    id: "hillshade",
    type: "hillshade",
    source: "dem",
    metadata: { group: "relief" },
    paint: {
      "hillshade-method": "multidirectional",
      "hillshade-illumination-direction": [270, 315, 0, 45],
      "hillshade-illumination-altitude": [35, 35, 35, 35],
      "hillshade-highlight-color": ["#fff8ea", "#fff4e0", "#fff8ea", "#fffaf0"],
      "hillshade-shadow-color": ["#6b5236", "#5b4630", "#6b5236", "#7a6045"],
      "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 3, 0.35, 8, 0.55, 12, 0.7],
    },
  },
  // States are drawn under the sea: Cliopatria's shapes are coarse offshore (square boxes
  // around islands), and a border at sea means nothing on this map.
  {
    id: "polity-fill",
    type: "fill",
    source: "polities",
    filter: ["all", ERA_FILTER, ["!", ["get", "rel"]]],
    metadata: { group: "borders" },
    paint: {
      "fill-color": polityColor,
      // A vassal (build-content.ts) wears its overlord's colour at half the strength.
      "fill-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        3,
        ["*", WARM, ["case", ["has", "vin"], 0, ["has", "v"], 0.12, 0.24]],
        8,
        ["*", WARM, ["case", ["has", "vin"], 0, ["has", "v"], 0.06, 0.12]],
      ],
    },
  },
  {
    id: "polity-line",
    type: "line",
    source: "polities",
    filter: ["all", ERA_FILTER, ["!", ["get", "rel"]]],
    metadata: { group: "borders" },
    paint: {
      "line-color": polityColor,
      "line-opacity": 0.85,
      "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.8, 8, 2],
      "line-dasharray": [4, 2],
    },
  },
  {
    id: "water",
    type: "fill",
    source: "water",
    paint: {
      "fill-color": ["interpolate", ["linear"], ["zoom"], 3, T.ocean, 9, T.oceanShallow],
    },
  },
  {
    id: "coast",
    type: "line",
    // Sea and lake shores around the map's region (not the water polygon's outline,
    // which is cut along the antimeridian).
    source: "coast",
    paint: {
      "line-color": T.coast,
      "line-opacity": 0.55,
      "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.4, 10, 1.2],
    },
  },
  {
    id: "river",
    type: "line",
    source: "rivers",
    // Big rivers from the globe view, small ones only closer in.
    filter: [">=", ["zoom"], ["-", ["get", "rank"], 2]],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": T.oceanShallow,
      "line-opacity": 0.85,
      "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.6, 7, 1.4, 11, 2.6],
    },
  },
  // Roman roads (Itiner-e, CC BY 4.0): thin and quiet. Conjectured stretches are fainter.
  ...(["major", "minor"] as const).map((kind): LayerSpecification => ({
    id: `road-${kind}`,
    type: "line",
    source: `roads-${kind}`,
    metadata: { group: "roads" },
    minzoom: ROAD_MINZOOM[kind],
    filter: [">=", YEAR, ROADS_FROM],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": T.road,
      // Fades in over its first zoom level; zoom must be the outer expression.
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        ROAD_MINZOOM[kind],
        0,
        ROAD_MINZOOM[kind] + 1,
        ["match", ["get", "cert"], "certain", 0.85, 0.55],
      ],
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5,
        kind === "major" ? 1.4 : 1,
        10,
        kind === "major" ? 2.4 : 1.6,
      ],
      "line-dasharray": [2.5, 1.2],
    },
  })),
  {
    id: "mask",
    type: "fill",
    source: "mask",
    paint: { "fill-color": T.mask, "fill-opacity": ["get", "o"] },
  },
];

/** A marked leg's colour by its kind (route-lines.ts): at sea, untold. */
const ROUTE_COLOR: ExpressionSpecification = [
  "match",
  ["get", "kind"],
  "sea",
  T.routeSea,
  T.routeUntold,
];
/** A route's line, and one beyond the current stop (drawn faint). */
const IS_LINE: ExpressionSpecification = ["==", ["geometry-type"], "LineString"];
const IS_AHEAD: ExpressionSpecification = ["boolean", ["get", "ahead"], false];
/**
 * A leg on foot is solid, in layers of its own with no dash pattern: a solid "dash" ([1, 0])
 * with round caps leaves notches along the line in MapLibre's dash atlas.
 */
const ON_FOOT: ExpressionSpecification = ["==", ["get", "kind"], "foot"];
/** Dashed at sea, dots (round caps on dashes of no length) where the way is not told. */
const ROUTE_DASH: ExpressionSpecification = [
  "match",
  ["get", "kind"],
  "sea",
  ["literal", [2.4, 1.6]],
  ["literal", [0, 2]],
];
/** A dash at sea ends square, so the rhythm reads; a dot is a round cap. */
const ROUTE_CAP: ExpressionSpecification = ["match", ["get", "kind"], "sea", "butt", "round"];

/** The measured line and a tour's route with its numbered stops, over the ground. */
const WAY_LAYERS: LayerSpecification[] = [
  // "Distance from here": a dashed straight line of its own, not a route (no lights, and
  // it shows whatever the routes switch says).
  {
    // The days of travel from a place (ORBIS), while the reader has that view open: a disc
    // under each place reached, coloured by its band: under a route's line and numbers, the
    // towns' marks and every name.
    id: "travel-band",
    type: "circle",
    source: "travel",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 5, 7, 9],
      "circle-color": [
        "match",
        ["get", "band"],
        0,
        TRAVEL_COLORS[0],
        1,
        TRAVEL_COLORS[1],
        2,
        TRAVEL_COLORS[2],
        3,
        TRAVEL_COLORS[3],
        TRAVEL_COLORS[4],
      ],
      "circle-opacity": 0.9,
      "circle-stroke-color": T.ink,
      "circle-stroke-width": 0.8,
      "circle-stroke-opacity": 0.6,
    },
  },
  {
    id: "measure-halo",
    type: "line",
    source: "measure",
    layout: { "line-cap": "round" },
    paint: { "line-color": T.halo, "line-width": 5, "line-opacity": 0.8 },
  },
  {
    id: "measure",
    type: "line",
    source: "measure",
    layout: { "line-cap": "round" },
    paint: { "line-color": T.accent, "line-width": 2, "line-dasharray": [1.5, 1.5] },
  },
  // A tour's way, leg by leg as its page draws it (route-lines.ts): on foot a solid line in
  // the accent, at sea dashed in the sea's blue, a leg the text does not trace dotted in grey.
  // The way walked so far is drawn full, on a halo; the rest of it faint, so where it goes is
  // seen from the first stop.
  {
    id: "route-ahead",
    type: "line",
    source: "route",
    metadata: { group: "routes" },
    filter: ["all", IS_LINE, IS_AHEAD, ON_FOOT],
    layout: { "line-cap": "round", "line-join": "round" },
    // Faint, but read on the relief's browns: at 0.4 and 2 px it was lost there.
    paint: { "line-color": T.accent, "line-width": 2.4, "line-opacity": 0.6 },
  },
  {
    id: "route-ahead-marked",
    type: "line",
    source: "route",
    metadata: { group: "routes" },
    filter: ["all", IS_LINE, IS_AHEAD, ["!", ON_FOOT]],
    layout: { "line-cap": ROUTE_CAP, "line-join": "round" },
    paint: {
      "line-color": ROUTE_COLOR,
      "line-width": ["match", ["get", "kind"], "untold", 2.6, 2.4],
      "line-opacity": 0.6,
      "line-dasharray": ROUTE_DASH,
    },
  },
  {
    id: "route-halo",
    type: "line",
    source: "route",
    metadata: { group: "routes" },
    filter: ["all", IS_LINE, ["!", IS_AHEAD]],
    layout: { "line-cap": "round", "line-join": "round" },
    // At sea the halo is the sea's own dark: the dashes read on the water and on a coast.
    paint: {
      "line-color": ["match", ["get", "kind"], "sea", T.seaHalo, T.halo],
      "line-width": 8,
      "line-opacity": 0.9,
    },
  },
  {
    id: "route",
    type: "line",
    source: "route",
    metadata: { group: "routes" },
    filter: ["all", IS_LINE, ["!", IS_AHEAD], ON_FOOT],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": T.accent, "line-width": 4 },
  },
  {
    id: "route-marked",
    type: "line",
    source: "route",
    metadata: { group: "routes" },
    filter: ["all", IS_LINE, ["!", IS_AHEAD], ["!", ON_FOOT]],
    layout: { "line-cap": ROUTE_CAP, "line-join": "round" },
    paint: {
      "line-color": ROUTE_COLOR,
      "line-width": ["match", ["get", "kind"], "sea", 3.5, 4],
      "line-dasharray": ROUTE_DASH,
    },
  },
  // Tour stops lie under the labels: an island named at its centre (Melita) stays readable.
  {
    id: "route-stop",
    type: "circle",
    source: "route",
    metadata: { group: "routes" },
    filter: ["==", ["geometry-type"], "Point"],
    // Big enough to hold the stop's number; the stops ahead are hollow.
    paint: {
      "circle-radius": ["case", ["get", "current"], 9.5, 7.5],
      "circle-color": [
        "case",
        ["get", "current"],
        T.gold,
        ["boolean", ["get", "ahead"], false],
        T.halo,
        T.accent,
      ],
      "circle-stroke-color": ["case", ["boolean", ["get", "ahead"], false], T.accent, T.halo],
      "circle-stroke-width": ["case", ["boolean", ["get", "ahead"], false], 1.5, 2],
    },
  },
  {
    id: "route-num",
    type: "symbol",
    source: "route",
    metadata: { group: "routes" },
    filter: ["==", ["geometry-type"], "Point"],
    layout: {
      "text-field": ["to-string", ["get", "n"]],
      "text-font": [MAP_FONT],
      "text-size": ["case", ["get", "current"], 11.5, 10],
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: {
      "text-color": [
        "case",
        ["get", "current"],
        T.ink,
        ["boolean", ["get", "ahead"], false],
        T.accent,
        T.halo,
      ],
    },
  },
  {
    // The other stops at a place the tour comes back to, beside its disc.
    id: "route-also",
    type: "symbol",
    source: "route",
    metadata: { group: "routes" },
    filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "also"]],
    layout: {
      "text-field": ["get", "also"],
      "text-font": [MAP_FONT],
      "text-size": 10,
      "text-anchor": "left",
      "text-offset": [1.4, 0],
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: { "text-color": T.accent, "text-halo-color": T.halo, "text-halo-width": 1.5 },
  },
];

/** Marks and names, and the candidate sites of a disputed place. */
const LABEL_LAYERS: LayerSpecification[] = [
  // Every mark on the map is a symbol, not a circle, so it takes part in the collision of
  // labels: placed by importance, a mark that would cover a more important one, or a
  // name, is left off until the map is closer, and a globe's view is not a pile of towns,
  // battles and names round Jerusalem. Symbol layers are placed from the top of the stack
  // down: the reader's picks first, then the towns with their names, battles, the unnamed
  // towns, states, landmarks, the towns not standing in the year, and last the landmarks
  // too small to be named at the zoom.
  {
    // Mountains, springs, gates…, without their name at this zoom: an icon that says what
    // the place is, or a small dark dot.
    id: "landmark-icon",
    type: "symbol",
    source: "places",
    metadata: { group: "places" },
    filter: [
      "all",
      LANDMARK_MARKED,
      visibleAtZoom,
      ["!", IS_SELECTED],
      ["!", LANDMARK_NAMED],
      ["!", WATER_NAMED],
    ],
    layout: LANDMARK_MARK_LAYOUT,
    paint: LANDMARK_MARK_PAINT,
  },
  // A town not standing in the year (Antioch in 1300 BC) is named faded, and below the
  // states and landmarks: a town that does stand then wins the room over it (Ugarit). Its
  // dot alone, the same way.
  placeDot(true),
  placeLabel(true),
  {
    id: "place-label-area",
    type: "symbol",
    source: "places",
    metadata: { group: "places" },
    filter: [
      "all",
      isArea,
      visibleAtZoom,
      LABEL_IN_TIME,
      NOT_HIDDEN,
      NOT_DUP,
      ["!", IS_SELECTED],
      ["!", OFF_TOUR],
    ],
    layout: {
      // Biblical regions are not states: italic and sentence case, so they never read
      // as the polity labels (upper case) of the chosen year.
      "text-field": NAME,
      "text-font": [MAP_FONT_ITALIC],
      "text-size": ["match", ["get", "rank"], 0, 14, 1, 12.5, 11.5],
      "text-letter-spacing": 0.04,
      "text-max-width": 8,
      "symbol-sort-key": PLACE_ORDER,
    },
    paint: {
      "text-color": T.region,
      "text-halo-color": T.halo,
      "text-halo-width": ["case", OUT_OF_TIME, 0, 1.4],
      "text-opacity": placeOpacity(0.4),
    },
  },
  {
    id: "place-label-water",
    type: "symbol",
    source: "places",
    metadata: { group: "places" },
    // A river, wadi or canal known by a point: its wave mark, the name beside it.
    filter: WATER_NAMED,
    layout: {
      ...LANDMARK_MARK_LAYOUT,
      "text-optional": true,
      "text-field": NAME,
      "text-font": [MAP_FONT_ITALIC],
      "text-size": ["match", ["get", "rank"], 0, 14, 1, 12.5, 11.5],
      "text-letter-spacing": 0.06,
      "text-variable-anchor": ["top", "bottom", "right", "left"],
      "text-radial-offset": 1,
      "text-justify": "auto",
      "text-max-width": 5,
      "text-padding": LABEL_PADDING,
    },
    paint: {
      ...LANDMARK_MARK_PAINT,
      "text-color": T.water,
      "text-halo-color": T.halo,
      "text-halo-width": 1.3,
    },
  },
  {
    id: "place-label-landmark",
    type: "symbol",
    source: "places",
    metadata: { group: "places" },
    filter: LANDMARK_NAMED,
    layout: {
      ...LANDMARK_MARK_LAYOUT,
      "text-optional": true,
      "text-field": NAME,
      "text-font": [MAP_FONT_ITALIC],
      "text-size": ["match", ["get", "rank"], 0, 13.5, 1, 12.5, 11.5],
      "text-variable-anchor": ["top", "bottom", "right", "left"],
      "text-radial-offset": 1,
      "text-justify": "auto",
      "symbol-sort-key": PLACE_ORDER,
      "text-padding": LABEL_PADDING,
    },
    paint: {
      ...LANDMARK_MARK_PAINT,
      "text-color": ["case", SELECTED_STATE, T.accent, T.landmark],
      "text-halo-color": T.halo,
      "text-halo-width": ["case", OUT_OF_TIME, 0, 1.5],
      "text-opacity": placeOpacity(0.45),
    },
  },
  // A large state at the edge of the view whose own points are off screen (Parthia east of
  // the first view): MapLibreRenderer.nameEdgeStates writes a point inside its part in
  // view, named after the main labels have their room.
  { ...POLITY_LABEL, id: "polity-label-edge", source: "polity-edge-labels", filter: ERA_FILTER },
  POLITY_LABEL,
  placeDot(false),
  {
    id: "place-label-sea",
    type: "symbol",
    source: "sea-labels",
    metadata: { group: "places" },
    // The source holds the seas and lakes alone (seaLabels).
    filter: ["all", NOT_HIDDEN, visibleAtZoom, NOT_DUP, ["!", IS_SELECTED], ["!", OFF_TOUR]],
    layout: {
      "text-field": NAME,
      "text-font": [MAP_FONT_ITALIC],
      "text-size": ["match", ["get", "rank"], 0, 14, 1, 12.5, 11.5],
      "text-letter-spacing": 0.06,
      "symbol-sort-key": PLACE_ORDER,
      // A sea's name on two short lines rather than one long one across the coast.
      "text-max-width": 5,
      // Off its point when a town's mark or name is there: placed after the towns, it does
      // not cover Jerusalem far out, and, free to move, it is not lost to Capernaum and
      // Jericho at zoom 8.
      "text-variable-anchor": ["center", "top", "bottom", "left", "right"],
      "text-radial-offset": 0.6,
    },
    paint: { "text-color": T.seaLabel, "text-halo-color": T.seaHalo, "text-halo-width": 1.3 },
  },
  {
    id: "polity-label-pin",
    type: "symbol",
    source: "polity-labels",
    filter: ["all", ERA_FILTER, POLITY_TIER, ["has", "pin"]],
    metadata: { group: "borders" },
    // The small states among the Bible's towns (Judah, Israel, Philistia), their label
    // moved by build-content.ts to the emptiest point of its shape near the middle, from
    // zoom 6. Its point is the one farthest from any town named at that zoom. Placed
    // after the towns, their marks and the battles, before the unnamed dots and seas: placed
    // first, with the towns' marks taking part in the collision, "KINGDOM OF JUDAH" would
    // take Jerusalem off the map at zoom 6. Never drawn across a name or a mark.
    minzoom: 6,
    layout: {
      ...POLITY_TEXT_LAYOUT,
      // Room to move off a river or a town instead of disappearing.
      "text-variable-anchor": ["center", "top", "bottom"],
      "text-radial-offset": 1.2,
      "text-allow-overlap": false,
    },
    paint: {
      "text-color": T.polityLabel,
      // Drawn over the thick of the towns (Judah's middle is Jerusalem's hills): a full
      // halo, so the letters read over the dots rather than among them.
      "text-opacity": 0.88,
      "text-halo-color": T.halo,
      "text-halo-width": 2.4,
      "text-halo-blur": 0.6,
    },
  },
  {
    // Dated events (events.geojson) within BATTLE_YEAR_WINDOW of the year: a gold ring round
    // their place's own mark, so it is read as that place's, not a neighbour's (a ring set
    // beside it sat under Samaria's name for Jerusalem's tunnel on a phone). A full line for a
    // year the sources give, a thinner, fainter one for a "c." one; a light halo under it, as under the names, so the
    // gold holds on the tan of the land. Named only on hover, as on the
    // slider: a label on every mark is the clutter this map avoids. Drawn under the towns'
    // names, so a ring never covers one. Under "the Bible alone",
    // only the events it tells (with a `ref`). The layer is off until the reader turns it on.
    id: "event-mark-halo",
    type: "circle",
    source: "events",
    metadata: { group: "events" },
    filter: [
      "all",
      [">=", YEAR, ["-", ["get", "year"], BATTLE_YEAR_WINDOW]],
      ["<=", YEAR, ["+", ["get", "year"], BATTLE_YEAR_WINDOW]],
      ["any", ["!", ["boolean", ["global-state", "bibleOnly"], false]], ["has", "ref"]],
    ],
    paint: {
      "circle-radius": EVENT_RING,
      "circle-opacity": 0,
      "circle-stroke-color": T.halo,
      "circle-stroke-width": 5,
      "circle-stroke-opacity": 0.85,
    },
  },
  {
    id: "event-mark",
    type: "circle",
    source: "events",
    metadata: { group: "events" },
    filter: [
      "all",
      [">=", YEAR, ["-", ["get", "year"], BATTLE_YEAR_WINDOW]],
      ["<=", YEAR, ["+", ["get", "year"], BATTLE_YEAR_WINDOW]],
      ["any", ["!", ["boolean", ["global-state", "bibleOnly"], false]], ["has", "ref"]],
    ],
    paint: {
      "circle-radius": EVENT_RING,
      "circle-opacity": 0,
      "circle-stroke-color": T.gold,
      "circle-stroke-width": ["case", ["boolean", ["get", "approx"], false], 2, 3],
      "circle-stroke-opacity": ["case", ["boolean", ["get", "approx"], false], 0.8, 1],
    },
  },
  placeLabel(false),
  {
    // Battles and sieges within BATTLE_YEAR_WINDOW of the year, beside their place. Placed
    // after the great towns and before the other towns, states, seas and unnamed dots, so a
    // battle wins room over a lesser name. Names from zoom 6. Under "the Bible alone", only
    // the battles it tells (with a `ref`).
    id: "battle-icon",
    type: "symbol",
    source: "battles",
    metadata: { group: "battles" },
    filter: [
      "all",
      [">=", YEAR, ["-", ["get", "year"], BATTLE_YEAR_WINDOW]],
      ["<=", YEAR, ["+", ["get", "year"], BATTLE_YEAR_WINDOW]],
      ["any", ["!", ["boolean", ["global-state", "bibleOnly"], false]], ["has", "ref"]],
    ],
    layout: {
      "icon-image": "hg-battle",
      "icon-size": 1.45,
      // Up and right of the place, clear of its mark: closer in, their own town's ring
      // (Jerusalem in AD 70) left no room for the swords at any zoom.
      "icon-offset": [17, -17],
      // The swords cross on a diagonal: their box is drawn in from the icon's square and
      // its halo's room, so it stays off the place's ring.
      "icon-padding": -5,
      "text-field": ["step", ["zoom"], "", 6, ["coalesce", ["get", LOCALE], ["get", "en"]]],
      "text-font": [MAP_FONT],
      "text-size": 11,
      "text-anchor": "left",
      "text-offset": [2.6, -1.2],
      "text-optional": true,
      "text-padding": LABEL_PADDING,
    },
    paint: {
      "icon-color": T.battle,
      "icon-halo-color": T.halo,
      "icon-halo-width": 1.6,
      "text-color": T.battle,
      "text-halo-color": T.halo,
      "text-halo-width": 1.4,
    },
  },
  {
    id: "river-label",
    type: "symbol",
    // Placed before towns and states compete for space (higher in the stack = placed
    // first); a line label takes little room. A smoothed copy of the course: MapLibre
    // drops line labels on sharp bends.
    source: "river-labels",
    // Only rivers that are biblical places carry a label: no modern local names. Outside
    // English, only rivers whose name the data has in that language.
    filter: ["all", ["has", "place"], hasInLocale("name")],
    minzoom: 4.5,
    layout: {
      "symbol-placement": "line",
      "text-field": NAME,
      "text-font": [MAP_FONT_ITALIC],
      "text-size": ["interpolate", ["linear"], ["zoom"], 5, 11.5, 10, 14],
      "text-letter-spacing": 0.12,
      // Once or twice a screen: at 280 px the Euphrates was named four times in one view.
      "symbol-spacing": ["interpolate", ["linear"], ["zoom"], 5, 700, 10, 450],
      "text-max-angle": 55,
    },
    paint: { "text-color": T.water, "text-halo-color": T.halo, "text-halo-width": 1.4 },
  },
  // Candidate locations of the selected place, when its location is disputed.
  {
    id: "site-alt",
    type: "circle",
    source: "sites",
    filter: ["all", SITES_OF_SELECTED, NOT_TOURING],
    paint: {
      "circle-radius": ["interpolate", ["linear"], SHARE, 0, 6, 100, 13],
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": T.accent,
      "circle-stroke-width": 2,
      "circle-stroke-opacity": ["interpolate", ["linear"], SHARE, 0, 0.45, 50, 1],
    },
  },
  {
    id: "site-label",
    type: "symbol",
    source: "sites",
    // Candidates rated 0 % stay unlabelled; unrated ones (no `share`) keep their name.
    // During a tour the candidates of a disputed stop would crowd the route: the card
    // shows them when the place is opened.
    filter: [
      "all",
      SITES_OF_SELECTED,
      NOT_TOURING,
      ["any", ["!", ["has", "share"]], [">", SHARE, 0]],
    ],
    layout: {
      "text-field": [
        "case",
        // A sole candidate (Capernaum at Tell Hum) is the place: no “100 %” beside it.
        ["all", ["has", "share"], ["<", SHARE, 100]],
        ["concat", SITE_LABEL, " · ", ["to-string", SHARE], "%"],
        SITE_LABEL,
      ],
      "text-font": [MAP_FONT_ITALIC],
      "text-size": 12,
      "text-variable-anchor": ["left", "right", "top", "bottom"],
      "text-radial-offset": 1.3,
      // Candidates close together keep apart rather than print over each other.
      "text-padding": 6,
    },
    paint: { "text-color": T.accent, "text-halo-color": T.halo, "text-halo-width": 1.6 },
  },
  {
    // The great towns with their names, placed right after the reader's picks: their
    // rings are drawn whatever lies near, and names, states, battles, seas and lesser
    // marks give way to them. Far out only a greater town's ring keeps one off the map
    // (majors.ts thins them, as MapLibre would not: here they never give way).
    id: "place-label-major",
    type: "symbol",
    source: "majors",
    metadata: { group: "places" },
    filter: ["all", MAJOR_TOWN, visibleAtZoom, MAJOR_KEPT],
    layout: {
      ...TOWN_MARK_LAYOUT,
      ...TOWN_TEXT_LAYOUT,
      "icon-allow-overlap": true,
      // TOWN_NAMED for a great town standing in the year, whose zoom rules let it be named.
      "text-field": ["case", ["all", NOT_HIDDEN, HAS_LOCAL_NAME, NOT_DUP], NAME, ""],
    },
    paint: { ...TOWN_MARK_PAINT, ...TOWN_TEXT_PAINT },
  },
  {
    // The selected town and the places of a tour, a chapter or a person: placed before
    // every other mark and name, and drawn whatever lies near (the reader asked for them).
    // Their names still give way to each other.
    id: "place-label-picked",
    type: "symbol",
    source: "places",
    metadata: { group: "places" },
    filter: ["all", isSettlement, visibleAtZoom, PICKED],
    layout: {
      ...TOWN_MARK_LAYOUT,
      ...TOWN_TEXT_LAYOUT,
      "icon-allow-overlap": true,
      "text-field": ["case", PICKED_NAMED, NAME, ""],
    },
    paint: { ...TOWN_MARK_PAINT, ...TOWN_TEXT_PAINT },
  },
  {
    // The selected region, sea, mountain or spring: their layers are placed after towns,
    // so its own layer, placed first, keeps a town beside it from taking its label's room.
    // A mountain or a spring keeps its mark here, drawn whatever lies near. A river drawn
    // as a line is named here too, beside its ring, with no mark of its own: its line label
    // stands somewhere along the course, often far from the point the reader asked for
    // (Abana, named up the Barada while its ring stood at Damascus).
    id: "place-label-selected",
    type: "symbol",
    source: "places",
    metadata: { group: "places" },
    filter: ["all", IS_SELECTED, ["!", isSettlement], visibleAtZoom],
    layout: {
      ...LANDMARK_MARK_LAYOUT,
      // Regions and seas have no mark: their name is all there is. Nor has a river drawn as a
      // line: the ring marks its point.
      "icon-image": ["case", ["has", "line"], "", LANDMARK_MARKED, LANDMARK_MARK, ""],
      "icon-allow-overlap": true,
      "text-optional": true,
      "text-field": [
        "case",
        ["all", NOT_HIDDEN, ["any", ["!", isLandmark], HAS_LOCAL_NAME]],
        NAME,
        "",
      ],
      "text-font": [MAP_FONT_ITALIC],
      "text-size": 13.5,
      "text-variable-anchor": ["top", "bottom", "right", "left"],
      "text-radial-offset": 1,
      "text-justify": "auto",
    },
    paint: {
      ...LANDMARK_MARK_PAINT,
      "text-color": T.accent,
      "text-halo-color": T.halo,
      "text-halo-width": 1.5,
    },
  },
];

/**
 * The map style, written as code (ADR 0004). Year and locale are global-state properties,
 * so the slider and the language switch never rebuild tiles or the style.
 */
export function buildStyle(o: StyleOptions): StyleSpecification {
  return {
    version: 8,
    projection: { type: "globe" },
    state: {
      year: { default: o.initialYear },
      locale: { default: o.initialLocale },
      selected: { default: "" },
      tourPlaces: { default: [] },
      stops: { default: false },
      stopPlaces: { default: [] },
      bibleOnly: { default: false },
      hiddenNames: { default: [] },
    },
    "font-faces": Object.fromEntries(
      Object.entries(o.fonts).map(([family, files]) => [
        family,
        files.map((f) => ({
          url: f.url,
          // CSS-style "U+0000-00FF, U+0131" → ["U+0000-00FF", "U+0131"], as MapLibre expects.
          "unicode-range": f.unicodeRange.split(",").map((r) => r.trim()),
        })),
      ]),
    ),
    sky: {
      "sky-color": "#0c1520",
      "horizon-color": "#35536b",
      "fog-color": "#cdd8df",
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 6, 0.45, 10, 0],
    },
    sources: {
      dem: {
        type: "raster-dem",
        tiles: [o.terrainTiles],
        encoding: "terrarium",
        tileSize: 512,
        maxzoom: 12,
        attribution: o.terrainAttribution,
      },
      // A second source of the same tiles for 3D terrain: MapLibre renders better when
      // shading layers and terrain do not share one source.
      "dem-terrain": {
        type: "raster-dem",
        tiles: [o.terrainTiles],
        encoding: "terrarium",
        tileSize: 512,
        maxzoom: 12,
      },
      // Not simplified (tolerance 0): the islands are joined to the sea's outline by
      // zero-width cuts (pipeline/build_data.py, join_holes), and simplifying the two sides
      // of a cut apart opens it into a hairline of land across the sea.
      water: {
        type: "geojson",
        data: `${o.dataUrl}/water.geojson`,
        attribution: "Natural Earth",
        tolerance: 0,
      },
      coast: { type: "geojson", data: `${o.dataUrl}/coast.geojson` },
      polities: {
        type: "geojson",
        data: `${o.dataUrl}/polities.geojson`,
        attribution: "Cliopatria / Seshat (CC BY 4.0, modified)",
      },
      "polity-labels": { type: "geojson", data: `${o.dataUrl}/polity-labels.geojson` },
      // Filled from the view (edge-labels.ts).
      "polity-edge-labels": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      rivers: {
        type: "geojson",
        data: `${o.dataUrl}/rivers.geojson`,
        // The rivers of the Bible are RiverATLAS lines (pipeline/rivers/), CC BY 4.0.
        attribution:
          "Natural Earth; rivers of the Bible: RiverATLAS (Linke et al. 2019), CC BY 4.0",
      },
      "river-labels": { type: "geojson", data: `${o.dataUrl}/river-labels.geojson` },
      places: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        attribution:
          'OpenBible.info (CC BY 4.0, modified); Ancient sites: <a href="https://pleiades.stoa.org">Pleiades</a> (CC BY 3.0), <a href="https://www.wikidata.org">Wikidata</a> (CC0)',
      },
      // The seas' and lakes' names at their own points (seaLabels): filled with the places.
      "sea-labels": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      // The great towns standing in the year, thinned by zoom (majors.ts): filled with the
      // places and again when the year or the selected place changes.
      majors: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      mask: { type: "geojson", data: focusMask() },
      sites: { type: "geojson", data: `${o.dataUrl}/sites.geojson` },
      route: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      measure: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      // Filled on demand (MapLibreRenderer.loadRoads): 1.3 MB the first frame does not need.
      "roads-major": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        attribution:
          'Roman roads: <a href="https://doi.org/10.5281/zenodo.17122148">Itiner-e</a> (de Soto, Pažout, Brughmans et al. 2025), CC BY 4.0',
      },
      "roads-minor": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      // Filled once the map has loaded (MapLibreRenderer.loadBattles).
      battles: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      // The days of travel from a place, while that view is open (MapLibreRenderer.setTravel).
      travel: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        attribution:
          '<a href="https://purl.stanford.edu/mn425tz9757">ORBIS</a> (Meeks, Scheidel, Weiland and Arcenas 2014, CC BY 3.0)',
      },
      // Filled when the events layer is first turned on (MapLibreRenderer.loadEvents).
      events: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [...BASE_LAYERS, ...WAY_LAYERS, ...LABEL_LAYERS],
  };
}

/** Layer ids per toggle group, read from layer metadata. */
export function layersInGroup(style: StyleSpecification, group: string): string[] {
  return style.layers
    .filter((l) => (l.metadata as { group?: string } | undefined)?.group === group)
    .map((l) => l.id);
}

/**
 * Where a sea's name is written, when its point is not a good place for it: OpenBible puts
 * the Great Sea just off Ashdod, where its name lay over the coast's towns. A cartographer's
 * choice, not the place's location (the point itself is unchanged).
 */
const SEA_LABEL_AT: Readonly<Record<string, readonly [number, number]>> = {
  aa805fb: [33.3, 33.0], // the Great Sea: open water between Cyprus and the Levant
};

/** The seas and lakes among the places, each at the point its name is written. */
export function seaLabels<F extends { properties: unknown; geometry: unknown }>(places: {
  readonly features: readonly F[];
}): { type: "FeatureCollection"; features: F[] } {
  return {
    type: "FeatureCollection",
    features: places.features
      .filter((f) => (f.properties as { kind?: string } | null)?.kind === "body of water")
      .map((f) => {
        const at = SEA_LABEL_AT[(f.properties as { id?: string }).id ?? ""];
        return at ? { ...f, geometry: { type: "Point", coordinates: [...at] } } : f;
      }),
  };
}
