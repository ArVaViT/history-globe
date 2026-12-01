// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * The tours' route pictures (1200×630, no words, so one serves every language), drawn by
 * tour-image.ts: land and lakes from Natural Earth (public domain, pipeline/.cache from
 * `pnpm data`), each leg as the tour page's map draws it, and the stops' numbers. Written to
 * apps/web/public/og/tour/<id>.jpg: each tour page shows its picture and gives it to link
 * previews (build-pages.ts). Run after a tour's stops change, after `pnpm content` (it reads
 * the legs along the roads, build-road-legs.ts), with Playwright's Chromium, as for
 * e2e/browser.mjs:
 *
 *   pnpm tour-images [id,id…]
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launch } from "../e2e/browser.mjs";
import { H, tourImageSvg, W } from "./tour-image.ts";

const root = join(import.meta.dirname, "..");
const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
const content = read("apps/web/public/data/content.json");
// The Bible's places and the ancient world's sites: a stop may stand at either (ADR 0018).
const places = new Map(
  [
    ...read("apps/web/public/data/places.geojson").features,
    ...read("apps/web/public/data/ancient.geojson").features,
  ].map((f) => [f.properties.id, f.geometry.coordinates]),
);
const layers = {
  pointOf: (id) => places.get(id),
  roadLegs: read("apps/web/public/data/road-legs.json"),
  roadPaths: read("apps/web/public/data/road-paths.json"),
  land: read("pipeline/.cache/ne_50m_land.geojson").features,
  lakes: read("pipeline/.cache/ne_50m_lakes.geojson").features,
};
const out = join(root, "apps/web/public/og/tour");
mkdirSync(out, { recursive: true });
const only = process.argv[2]?.split(",");

const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
let n = 0;
for (const tour of content.tours) {
  if (only && !only.includes(tour.id)) continue;
  const svg = tourImageSvg(tour, layers);
  if (!svg) continue;
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.screenshot({ path: `${out}/${tour.id}.jpg`, type: "jpeg", quality: 80 });
  n++;
}
await browser.close();
console.log(`tour images: ${n}`);
