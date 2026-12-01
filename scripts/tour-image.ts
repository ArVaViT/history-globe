// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * A tour's route picture for link previews and search (1200×630, no words, so one serves
 * every language): land and lakes, the way and the stops' numbers. Each leg is drawn as the
 * tour page's map draws it (tour-page.ts tourWays): along the Roman road where the tour is
 * measured along one, through the points it keeps to round the water or at sea, and by its
 * legend, on foot solid, at sea dashed in the sea's blue, untold dotted. Pure: tour-images.mjs
 * reads the data and photographs the drawing.
 */
import type { TourFile } from "../packages/model/src/content.ts";
import type { LegKind, RoadPaths } from "../packages/model/src/route-legs.ts";
import { legsOf, tourWays } from "./tour-page.ts";

type LonLat = readonly [number, number];
type Pt = [number, number];

export const W = 1200;
export const H = 630;

/** Natural Earth's land or lakes, as GeoJSON features (rings of [lon, lat]). */
export interface AreaFeature {
  readonly geometry:
    | { readonly type: "Polygon"; readonly coordinates: readonly (readonly LonLat[])[] }
    | {
        readonly type: "MultiPolygon";
        readonly coordinates: readonly (readonly (readonly LonLat[])[])[];
      };
}

/** The legend's lines (route-map.ts): solid in the accent, dashed blue, dotted grey. */
const LINE: Record<LegKind, string> = {
  foot: 'stroke="#a63d2a" stroke-width="4.5" stroke-linecap="round"',
  sea: 'stroke="#2c6b94" stroke-width="4.5" stroke-dasharray="12 8"',
  untold: 'stroke="#7b7366" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="0.1 10"',
};

/** The tour's way on an equirectangular plane (longitude scaled at its middle latitude). */
export function tourImageSvg(
  tour: TourFile,
  o: {
    readonly pointOf: (id: string) => LonLat | undefined;
    readonly roadLegs: Readonly<Record<string, readonly (number | null)[] | undefined>>;
    readonly roadPaths: RoadPaths;
    readonly land: readonly AreaFeature[];
    readonly lakes: readonly AreaFeature[];
  },
): string | null {
  const pts = tour.stops.flatMap((s) => {
    const at = o.pointOf(s.place);
    return at ? [at] : [];
  });
  if (pts.length === 0) return null;
  // Each leg's line and kind; none for a tour that is not a journey (its stops a theme).
  const ways = tourWays({
    t: tour,
    pointOf: o.pointOf,
    roadPaths: o.roadPaths,
    legs: legsOf(tour, o.pointOf, o.roadLegs),
  });
  // Framed on the lines too, so a way round a cape or a lake is not cut off.
  const framed = [...pts, ...ways.flatMap((w) => w.way)];
  const lons = framed.map((p) => p[0]);
  const lats = framed.map((p) => p[1]);
  const [x0, x1, y0, y1] = [
    Math.min(...lons),
    Math.max(...lons),
    Math.min(...lats),
    Math.max(...lats),
  ];
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
  // No closer than about 1.2° across: a walk in Jerusalem does not shrink to one blot.
  // Margins of 18% on every side, and the frame's proportions.
  let spanY = Math.max(y1 - y0, 1.2) * 1.36;
  let spanX = Math.max((x1 - x0) * k, 1.44) * 1.36;
  if (spanX / spanY < W / H) spanX = (spanY * W) / H;
  else spanY = (spanX * H) / W;
  const cx = ((x0 + x1) / 2) * k;
  const cy = (y0 + y1) / 2;
  const px = (p: LonLat): Pt => [
    ((p[0] * k - cx) / spanX) * W + W / 2,
    ((cy - p[1]) / spanY) * H + H / 2,
  ];
  const f1 = (v: number) => v.toFixed(1);
  const line = (r: readonly LonLat[]) => r.map((p) => px(p).map(f1).join(" ")).join("L");
  const near = (r: readonly LonLat[]) =>
    r.some((p) => {
      const [x, y] = px(p);
      return x > -W && x < 2 * W && y > -H && y < 2 * H;
    });
  const polys = (fs: readonly AreaFeature[]) =>
    fs
      .flatMap((f) =>
        f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates,
      )
      .filter((p) => p[0] !== undefined && near(p[0]))
      .map((p) => p.map((r) => `M${line(r)}Z`).join(""))
      .join("");
  const xy = pts.map(px);
  const legs = ways.map(({ kind, way }) => ({ d: `M${line(way)}`, kind }));
  // A place come back to is one marker with all its numbers ("1·18"), and so are stops whose
  // markers would cover each other's numbers (Paul's 13 and 14 at Troas and Neapolis): a
  // disc, widened into a pill for a longer label, merged again until none hides another.
  const spots = new Set(xy.map((p) => p.map((v) => v.toFixed(0)).join(","))).size;
  const r = spots > 25 ? 9 : 13;
  /** 6, 7, 8, 18 → "6–8·18". */
  const label = (ns: readonly number[]) =>
    ns
      .reduce<Pt[]>((runs, n) => {
        const last = runs.at(-1);
        if (last && n === last[1] + 1) last[1] = n;
        else runs.push([n, n]);
        return runs;
      }, [])
      .map(([a, b]) =>
        a === b
          ? String(a)
          : b === a + 1
            ? `${String(a)}·${String(b)}`
            : `${String(a)}–${String(b)}`,
      )
      .join("·");
  const widthOf = (n: readonly number[]) => Math.max(2 * r, label(n).length * r * 0.62 + r);
  interface Marker {
    p: Pt;
    pts: Pt[];
    n: number[];
  }
  // Markers may touch and overlap a little, as the discs always did; not more.
  const covers = (a: Marker, b: Marker) =>
    Math.abs(a.p[0] - b.p[0]) < (widthOf(a.n) + widthOf(b.n)) / 2 - r / 2 &&
    Math.abs(a.p[1] - b.p[1]) < 1.5 * r;
  const stops: Marker[] = xy.map((p, i) => ({ p, pts: [p], n: [i + 1] }));
  for (let i = 0; i < stops.length; i++)
    for (let j = i + 1; j < stops.length; j++) {
      const a = stops[i] as Marker;
      const b = stops[j] as Marker;
      if (!covers(a, b)) continue;
      a.pts.push(...b.pts);
      a.n = [...a.n, ...b.n].sort((x, y) => x - y);
      const mean = (c: 0 | 1) => a.pts.reduce((s, q) => s + q[c], 0) / a.pts.length;
      a.p = [mean(0), mean(1)];
      stops.splice(j, 1);
      // The marker moved and grew: look again from the start.
      i = -1;
      break;
    }
  const halo = legs.map(
    (l) =>
      `<path d="${l.d}" stroke="#fffaf0" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="0.85"/>`,
  );
  const way = legs.map(
    (l) => `<path d="${l.d}" ${LINE[l.kind]} stroke-linejoin="round" fill="none"/>`,
  );
  const discs = stops.map(({ p, n }) => {
    const text = label(n);
    // A disc for one or two digits, widened into a pill for more.
    const w = widthOf(n);
    return (
      (w === 2 * r
        ? `<circle cx="${f1(p[0])}" cy="${f1(p[1])}" r="${String(r)}" fill="#a63d2a" stroke="#fffaf0" stroke-width="3"/>`
        : `<rect x="${f1(p[0] - w / 2)}" y="${f1(p[1] - r)}" width="${f1(w)}" height="${String(2 * r)}" rx="${String(r)}" fill="#a63d2a" stroke="#fffaf0" stroke-width="3"/>`) +
      (stops.length <= 40
        ? `<text x="${f1(p[0])}" y="${f1(p[1] + r * 0.36)}" font-family="Helvetica, Arial, sans-serif" font-size="${String(r * 1.05)}" font-weight="700" fill="#fffaf0" text-anchor="middle">${text}</text>`
        : "")
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(W)}" height="${String(H)}" viewBox="0 0 ${String(W)} ${String(H)}"><rect width="${String(W)}" height="${String(H)}" fill="#cfdde3"/><path d="${polys(o.land)}" fill="#ece1cb" stroke="#b9a98a" stroke-width="1.2" fill-rule="evenodd"/><path d="${polys(o.lakes)}" fill="#cfdde3" stroke="#b9a98a" stroke-width="0.8"/>${halo.join("")}${way.join("")}${discs.join("")}</svg>`;
}
