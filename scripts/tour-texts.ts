// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * A tour's page texts (content/tours/*.yaml: `intro`, `sources` and each stop's `story`):
 * what build-content.ts checks of them and the shape it writes for build-pages.ts
 * (apps/web/build/tour-texts.json). The map does not read them, so content.json keeps the
 * tours without them.
 */
import type { TourFile } from "../packages/model/src/content.ts";
import type { Locale } from "../packages/model/src/locales.ts";

/** What tour-texts.json holds for one tour, in every language. */
export interface TourTexts {
  readonly intro: Readonly<Partial<Record<Locale, readonly string[]>>>;
  /** Each stop's story, in the order of the stops. */
  readonly stories: readonly Readonly<Partial<Record<Locale, string>>>[];
  readonly sources: readonly string[];
  readonly sources_ru?: readonly string[];
  readonly sources_in?: Readonly<Partial<Record<Locale, readonly string[]>>>;
}

/**
 * Whether a tour's texts are whole: an intro comes with sources and a story at every stop,
 * each in every language (ADR 0015); a story or sources without an intro are half a page.
 */
export function tourTextErrors(t: TourFile, locales: readonly Locale[]): string[] {
  const at = `tours/${t.id}.yaml`;
  const stories = t.stops.filter((s) => s.story !== undefined).length;
  if (!t.intro) {
    if (stories > 0 || t.sources) return [`${at}: stories or sources without an intro`];
    return [];
  }
  const errors: string[] = [];
  if (!t.sources) errors.push(`${at}: an intro without sources`);
  for (const l of locales) {
    if (!t.intro[l]) errors.push(`${at}: no ${l} intro`);
    t.stops.forEach((s, i) => {
      if (!s.story?.[l]) errors.push(`${at}: stop ${String(i + 1)} has no ${l} story`);
    });
  }
  return errors;
}

/** The tour without its page texts, as content.json carries it for the map. */
export function withoutTexts(t: TourFile): TourFile {
  const rest: TourFile = { ...t, stops: t.stops.map((s) => ({ ...s })) };
  delete rest.intro;
  delete rest.sources;
  for (const s of rest.stops) delete s.story;
  return rest;
}

/** "In a straight line" as each language's intros say it, of how travel times are measured. */
const STRAIGHT: Readonly<Partial<Record<Locale, RegExp>>> = {
  en: /straight line/i,
  ru: /по прямой/,
  uk: /по прямій/,
  es: /línea recta/,
  pt: /linha reta/,
  de: /gerade[nr]? Linie|Luftlinie/,
  fr: /ligne droite|vol d’oiseau/,
  pl: /lini[ia] prost/,
  it: /linea retta/,
  nl: /rechte lijn|hemelsbreed/,
  cs: /vzdušnou čarou|přímk/,
  sv: /fågelvägen|raka? linje/,
  nb: /luftlinje|rette? linje/,
  da: /lige linje|luftlinje/,
  tl: /tuwid/,
  sr: /правом линијом|ваздушн/,
  hu: /légvonal|egyenes vonal/,
  fi: /suora|linnuntie/,
  vi: /đường thẳng|chim bay/,
  ro: /linie dreaptă|linii drepte/,
  bg: /права линия|прави линии/,
};
/** The water a line goes round, which a sentence on straight lines must then name. */
const WATER: Readonly<Partial<Record<Locale, RegExp>>> = {
  en: /water/,
  ru: /вод/,
  uk: /вод/,
  es: /agua/,
  pt: /água/,
  de: /Wasser/,
  fr: /l’eau/,
  pl: /wod/,
  it: /acqua/,
  nl: /water/,
  cs: /vod/,
  sv: /vatt/,
  nb: /vann/,
  da: /vand/,
  tl: /tubig/,
  sr: /вод/,
  hu: /víz/,
  fi: /ve[dts]/,
  vi: /nước/,
  ro: /apa|apă/,
  bg: /вод/,
};

/**
 * An intro that says the travel times are measured in straight lines, on a tour with a leg
 * the map draws round the water or at sea through its points (`via`), must say so too: the
 * sentence that speaks of straight lines names the water the line goes round (Ruth's and
 * Moses's intros, whose legs all keep to such points, speak of no straight line at all).
 */
export function straightLineErrors(t: TourFile, locales: readonly Locale[]): string[] {
  if (!t.intro || t.walked === false || !t.stops.some((s) => s.via && s.by !== "untold")) return [];
  const errors: string[] = [];
  for (const l of locales) {
    const [straight, water] = [STRAIGHT[l], WATER[l]];
    if (!straight || !water) continue;
    for (const sentence of (t.intro[l] ?? []).flatMap((p) => p.split(/(?<=[.;])\s/u)))
      if (straight.test(sentence) && !water.test(sentence))
        errors.push(
          `tours/${t.id}.yaml: the ${l} intro measures in straight lines, but a leg goes round the water (via): "${sentence.slice(0, 80)}…"`,
        );
  }
  return errors;
}
