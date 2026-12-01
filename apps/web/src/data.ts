// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { isMajor, NT_FROM, YEAR_MAX, type PlaceInfo, type Tour } from "@hg/core";
import type {
  ChapterYears,
  ContentRelease,
  HistoryBattle,
  HistoryEvent,
  Locale,
  PlaceLife,
  PlacePhoto,
  PleiadesLink,
} from "@hg/model";
import {
  placeName,
  hasNameIn,
  namesOf,
  formatYear,
  formatRange,
  LOCALES,
  ALL_LOCALES,
  foldName,
} from "@hg/model";
import type { Feature, FeatureCollection, Point } from "geojson";

export { foldName, siteCertainty } from "@hg/model";

export interface PlaceProps {
  readonly id: string;
  readonly name: string;
  readonly name_ru?: string;
  /** Verse where the Synodal Russian name was read. */
  readonly name_ru_osis?: string;
  readonly kind: string;
  readonly sites: number;
  /** Candidates more than 5 km from the leading one hold 20 % or more of OpenBible's assessment. */
  readonly disputed: boolean;
  /** OpenBible's score of the shown identification, 0–1000. */
  readonly confidence?: number;
  /** A second record of the same name on the same point: dot only, not listed twice. */
  readonly dup?: boolean;
  /** Ids of OpenBible records merged into this place (ADR 0022): a link naming one opens it. */
  readonly aliases?: readonly string[];
  /** The same in Russian: another record on this point has the same Russian name. */
  readonly dup_ru?: boolean;
  /** First year the place stood, astronomical (content/place-life.yaml). */
  readonly life_from?: number;
  /** First year it no longer stood (half-open end). */
  readonly life_until?: number;
  /** Years in ruins between two lives, half-open [gap_from, gap_until). */
  readonly gap_from?: number;
  readonly gap_until?: number;
  /** Set when the place's own years are known (a curated record, not the city's). */
  readonly life_own?: boolean;
  /** An older town of the same name stood nearby before life_from (place-life.yaml). */
  readonly life_older?: boolean;
  readonly verses: number;
  readonly nt: number;
  readonly ot: number;
  readonly rank: number;
  readonly where: string;
  /** Russian "where it is today", when it names another place ("Вавилон, в радиусе 250 км"). */
  readonly where_ru?: string;
  /** The same names, duplicate marks and "where" lines in the other languages (name_uk, …). */
  readonly [local: `name_${string}` | `dup_${string}` | `where_${string}`]: unknown;
  /** Set when `where` is a template ("within 5 km of X"), not a modern name. */
  readonly where_tpl?: string;
  /** The source's own short name of the site ("Antioch in Pisidia"), before any rewording. */
  readonly where_ref_text?: string;
  readonly osis: readonly string[];
  readonly coord: "openbible" | "wikidata" | "pleiades";
  /** A place of the ancient world the Bible does not name (content/ancient-sites.json):
   *  what it was (city, capital, sanctuary, port, site). The Bible alone hides it. */
  readonly ancient?: string;
  /** Its years are approximate (ancient sites). */
  readonly approx?: boolean;
  /** How much it weighs against other places, in verses (ancient sites, by their rank). */
  readonly weight?: number;
  /** Its Wikidata item (ancient sites). */
  readonly qid?: string;
}

/** A candidate location of a disputed place, with OpenBible's assessment in percent. */
export interface Site {
  readonly label: string;
  /** Russian label where the content build could write one ("там же, где Авила"). */
  readonly labelRu?: string;
  /** The label in the other languages: uk, es, … */
  readonly labels?: Readonly<Record<string, string>>;
  /** null when OpenBible has rated none of the candidates. */
  readonly share: number | null;
  /** The share to one decimal, near the disputed rule's 20 % (`shareText`). */
  readonly share_fine?: number;
  readonly at: readonly [number, number];
  /** The candidate the place's point stands on (the data build's `map`). */
  readonly onMap?: true;
}

/** In ruins in `year`: between its destruction and its rebuilding. */
export function inRuins(place: Pick<PlaceProps, "gap_from" | "gap_until">, year: number): boolean {
  return (
    place.gap_from !== undefined && year >= place.gap_from && year < (place.gap_until ?? Infinity)
  );
}

/**
 * Not standing in `year` (in ruins, not yet founded, gone, or named only in the New
 * Testament and the year before its events): shown faded.
 */
export function beforeItsTime(
  place: Pick<
    PlaceProps,
    "ot" | "life_from" | "life_until" | "gap_from" | "gap_until" | "life_own"
  >,
  year: number,
): boolean {
  if (inRuins(place, year)) return true;
  if (year >= (place.life_until ?? Infinity)) return true;
  // A known founding year wins; a curated record without one means it stood before our
  // range; otherwise, named only in the New Testament → before 6 BC.
  if (place.life_from !== undefined) return year < place.life_from;
  if (place.life_own) return false;
  return place.ot === 0 && year < NT_FROM;
}

/** The nearest year the place stands in, for a card shown faded in `year`: the end of its
 *  ruin, its founding, its last year, or the New Testament for a place only it names. */
export function standingYear(
  place: Pick<PlaceProps, "ot" | "life_from" | "life_until" | "gap_from" | "gap_until">,
  year: number,
): number | undefined {
  if (inRuins(place, year)) return place.gap_until;
  if (place.life_from !== undefined && year < place.life_from) return place.life_from;
  if (place.life_until !== undefined && year >= place.life_until) return place.life_until - 1;
  if (place.ot === 0 && year < NT_FROM) return NT_FROM;
  return undefined;
}

export interface LoadedData {
  readonly places: FeatureCollection<Point, PlaceProps>;
  readonly byId: ReadonlyMap<string, { readonly props: PlaceProps; readonly info: PlaceInfo }>;
  /** A retired record's id → the place it was merged into (ADR 0022). */
  readonly aliases: ReadonlyMap<string, string>;
  readonly tours: readonly (Tour & {
    readonly title: Readonly<Record<string, string>>;
    /** The year is a conventional point (debated chronology). */
    readonly approximate?: boolean;
    /** Whose way it is (person ids): their card offers the tour. */
    readonly people?: readonly string[];
  })[];
  /** Candidate locations per place id, most supported first. */
  readonly sites: ReadonlyMap<string, readonly Site[]>;
  /** Other records on the same point under another name (Babylon: Babylonia, Babel). */
  readonly alsoHere: Readonly<Record<Locale, ReadonlyMap<string, readonly string[]>>>;
  /** When places existed, with the note and sources (content/place-life.yaml). */
  readonly life: Readonly<Record<string, PlaceLife>>;
  /** Dated events of the history (content/events.yaml), in order. */
  readonly events: readonly HistoryEvent[];
  /** Battles and sieges (content/battles.yaml), in order of year. */
  readonly battles: readonly HistoryBattle[];
  /** Places with an article (place id → article id); the texts load on demand. */
  readonly articles: Readonly<Record<string, string>>;
  /** Photos by place id (content/photos.yaml); the image is data/photos/<id>.jpg. */
  readonly photos: Readonly<Record<string, PlacePhoto>>;
  /** Pleiades record and attested span by place id (content/pleiades.json). */
  readonly pleiades: Readonly<Record<string, PleiadesLink>>;
  /** When the chapters happen: the map's year for a chapter or a person. */
  readonly chapterYears: ChapterYears;
}

// Under the app's base path, so it also works when served from a sub-path.
export const DATA_URL = `${import.meta.env.BASE_URL}data`;

type SiteProps = {
  place: string;
  label: string;
  label_ru?: string;
  share?: number;
  share_fine?: number;
  map?: boolean;
} & Readonly<Record<`label_${string}`, unknown>>;

/** Each retired id of a merged record (ADR 0022) → the place it is merged into. */
export function aliasesOf(
  features: readonly { readonly properties: Pick<PlaceProps, "id" | "aliases"> }[],
): Map<string, string> {
  return new Map(
    features.flatMap((f) =>
      (f.properties.aliases ?? []).map((a): [string, string] => [a, f.properties.id]),
    ),
  );
}

export function groupSites(fc: FeatureCollection<Point, SiteProps>): Map<string, Site[]> {
  const sites = new Map<string, Site[]>();
  for (const f of fc.features) {
    const [lon = 0, lat = 0] = f.geometry.coordinates;
    const list = sites.get(f.properties.place) ?? [];
    const { label, label_ru: labelRu } = f.properties;
    const labels: Record<string, string> = {};
    for (const [k, v] of Object.entries(f.properties))
      if (k.startsWith("label_") && k !== "label_ru" && typeof v === "string")
        labels[k.slice(6)] = v;
    list.push({
      label,
      ...(labelRu ? { labelRu } : {}),
      labels,
      share: f.properties.share ?? null,
      ...(f.properties.share_fine !== undefined ? { share_fine: f.properties.share_fine } : {}),
      at: [lon, lat],
      ...(f.properties.map ? { onMap: true as const } : {}),
    });
    sites.set(f.properties.place, list);
  }
  // Stable sort: unrated candidates keep OpenBible's order.
  for (const list of sites.values()) list.sort((a, b) => (b.share ?? 0) - (a.share ?? 0));
  return sites;
}

/**
 * OpenBible keeps one location under several records: another name (Shinar for Babylon),
 * the region around a city, a namesake. For each place, the others on its exact point
 * whose name, in the given language, differs from its own and from those already listed,
 * most mentioned first.
 */
export function alsoHere(
  features: readonly { geometry: Point; properties: PlaceProps }[],
  locale: Locale,
): Map<string, string[]> {
  const shown = (p: PlaceProps) => placeName(p, locale);
  const byPoint = new Map<string, PlaceProps[]>();
  for (const f of features) {
    const key = f.geometry.coordinates.join(",");
    byPoint.set(key, [...(byPoint.get(key) ?? []), f.properties]);
  }
  const out = new Map<string, string[]>();
  for (const group of byPoint.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => b.verses - a.verses);
    for (const p of group) {
      const seen = new Set([shown(p)]);
      const others = sorted
        .filter((o) => {
          // As on the map, a record without a name in the reader's language is not listed:
          // an English "Beyond the River" among Сион and Иевус.
          if (!hasNameIn(o, locale)) return false;
          if (seen.has(shown(o))) return false;
          seen.add(shown(o));
          return true;
        })
        .map((o) => o.id);
      if (others.length > 0) out.set(p.id, others);
    }
  }
  return out;
}

/**
 * Where a place is today in the reader's language: the English line, the Russian one, or
 * another language's where it has one (a modern name; templates stay English for now).
 */
export function whereIn(p: PlaceProps, locale: string): string | undefined {
  if (locale === "en") return p.where;
  if (locale === "ru") return p.where_ru;
  const own = p[`where_${locale}`];
  return typeof own === "string" ? own : undefined;
}

/** Whether a place has its own name in a language other than English. */
export const hasOwnName = (p: PlaceProps, locale: string): boolean =>
  locale !== "en" && typeof p[`name_${locale}`] === "string";

/**
 * Babylon, Babylonia and Babel share a point and the Russian name "Вавилон": only the most
 * mentioned keeps its label on the Russian map (`dup_ru`), as the pipeline does for
 * repeated English names (`dup`). The same for every language's names (`dup_uk`, …).
 */
export function markDuplicates(
  features: { geometry: Point; properties: PlaceProps }[],
  locale: string,
): Set<string> {
  const marked = new Set<string>();
  const best = new Map<string, PlaceProps>();
  for (const f of features) {
    const own = f.properties[`name_${locale}`];
    if (typeof own !== "string") continue;
    // A record already hidden as an English duplicate never keeps the label.
    if (f.properties.dup) continue;
    const key = `${f.geometry.coordinates.join(",")}|${own}`;
    const kept = best.get(key);
    if (!kept) {
      best.set(key, f.properties);
      continue;
    }
    const [winner, loser] =
      kept.verses >= f.properties.verses ? [kept, f.properties] : [f.properties, kept];
    best.set(key, winner);
    const target = features.find((g) => g.properties === loser);
    if (target) {
      target.properties = { ...loser, [`dup_${locale}`]: true };
      marked.add(loser.id);
    }
  }
  return marked;
}

/** A site of the ancient world as the content build writes it (ancient.geojson). */
export type AncientSiteProps = {
  readonly id: string;
  readonly en: string;
  readonly from: number;
  /** Its last year (inclusive). */
  readonly to: number;
  readonly rank: number;
  readonly kind: string;
  readonly approx?: boolean;
  readonly qid?: string;
} & Readonly<Record<string, unknown>>;

/**
 * An ancient site's rank (0-2) on the places' scale (0-3): one step down, so that a site
 * shows a zoom later than a biblical place of the same rank. The great rings (rank 0) stay
 * with the most-named: Mycenae in 500 BC crowded Corinth off the map. Its weight, in verses,
 * is the least a biblical place of that rank has, so a town the Bible names keeps the room
 * by its side.
 */
const ANCIENT_RANK = [1, 2, 3];
const RANK_WEIGHT = [15, 4, 1, 1];

/**
 * The ancient world's sites as places like any other: one map, one card, one search. Only
 * `ancient` tells them apart, for the Bible alone (a setting) to leave them out.
 */
export function ancientPlaces(
  fc: FeatureCollection<Point, AncientSiteProps>,
  firstId: number,
): Feature<Point, PlaceProps>[] {
  return fc.features.map((f, i) => {
    const { id, en, from, to, rank, kind, approx, qid, ...names } = f.properties;
    const local: Record<string, string> = {};
    for (const [l, v] of Object.entries(names)) if (typeof v === "string") local[`name_${l}`] = v;
    return {
      type: "Feature",
      id: firstId + i,
      geometry: f.geometry,
      properties: {
        id,
        name: en,
        ...local,
        kind: "settlement",
        ancient: kind,
        sites: 0,
        disputed: false,
        verses: 0,
        nt: 0,
        ot: 0,
        rank: ANCIENT_RANK[rank] ?? 3,
        weight: RANK_WEIGHT[ANCIENT_RANK[rank] ?? 3] ?? 1,
        where: "",
        osis: [],
        coord: "pleiades",
        life_from: from,
        life_until: to + 1,
        ...(approx ? { approx: true } : {}),
        ...(qid ? { qid } : {}),
      },
    };
  });
}

/**
 * When a place of the ancient world stood, as its card and the search write it: "c. 1263
 * BC – AD 1300", or "from c. 1263 BC" for one standing to the map's last year.
 */
export function standingSpan(
  p: Pick<PlaceProps, "life_from" | "life_until" | "approx">,
  t: (key: string, o?: Readonly<Record<string, string | number>>) => string,
  locale: Locale,
): string {
  const range = { from: p.life_from ?? 0, to: p.life_until ?? YEAR_MAX + 1 };
  const circa = p.approx ? `${t("place.circa")} ` : "";
  return range.to > YEAR_MAX
    ? t("ancient.since", { year: circa + formatYear(range.from, locale) })
    : circa + formatRange(range, locale);
}

/** A data file as JSON; a missing file (404, a host's HTML page) fails by its name. */
async function getJson<T>(file: string): Promise<T> {
  const r = await fetch(`${DATA_URL}/${file}`);
  if (!r.ok) throw new Error(`${file}: ${String(r.status)}`);
  return (await r.json()) as T;
}

const fetched = new Map<string, Promise<unknown>>();

/**
 * A data file fetched once, when first asked for, and shared by every caller. A failure is
 * forgotten, so the next ask tries again. With `missing`, a 404 reads as that value and is
 * kept: the file is not shipped (a few Synodal chapters have no verses file).
 */
export function cachedJson<T>(file: string, options: { readonly missing?: T } = {}): Promise<T> {
  let got = fetched.get(file) as Promise<T> | undefined;
  if (!got) {
    got = fetch(`${DATA_URL}/${file}`).then((r) => {
      if (r.status === 404 && options.missing !== undefined) return options.missing;
      if (!r.ok) throw new Error(`${file}: ${String(r.status)}`);
      return r.json() as Promise<T>;
    });
    fetched.set(file, got);
    got.catch(() => fetched.delete(file));
  }
  return got;
}

export async function loadData(): Promise<LoadedData> {
  const [places, content, siteFc, ancientFc] = await Promise.all([
    getJson<LoadedData["places"]>("places.geojson"),
    getJson<ContentRelease>("content.json"),
    getJson<FeatureCollection<Point, SiteProps>>("sites.geojson"),
    // The ancient world is the setting, not the Bible's places: without it the map still opens.
    getJson<FeatureCollection<Point, AncientSiteProps>>("ancient.geojson").catch(
      (): FeatureCollection<Point, AncientSiteProps> => ({
        type: "FeatureCollection",
        features: [],
      }),
    ),
  ]);
  const sites = groupSites(siteFc);
  const byId = new Map<string, { props: PlaceProps; info: PlaceInfo }>();
  for (const f of places.features) {
    const entry = content.names[f.properties.id];
    const whereRu = content.where_ru?.[f.properties.id];
    const life = content.life?.[f.properties.id];
    // name_ru, name_uk, … from the content's names; where_uk, … from its "where" lines.
    const local: Record<string, string> = {};
    for (const [l, v] of Object.entries(entry ?? {}))
      if (l !== "osis" && typeof v === "string") local[`name_${l}`] = v;
    for (const [l, by] of Object.entries(content.where_in ?? {})) {
      const w = by[f.properties.id];
      if (w) local[`where_${l}`] = w;
    }
    const props: PlaceProps = {
      ...f.properties,
      ...local,
      ...(entry?.osis ? { name_ru_osis: entry.osis } : {}),
      ...(whereRu ? { where_ru: whereRu } : {}),
      ...(content.where_en?.[f.properties.id] ? { where: content.where_en[f.properties.id] } : {}),
      ...(life?.from ? { life_from: life.from.year } : {}),
      ...(life?.until ? { life_until: life.until.year + 1 } : {}),
      ...(life?.gap ? { gap_from: life.gap.from.year, gap_until: life.gap.until.year + 1 } : {}),
      ...(life && !life.inherited ? { life_own: true } : {}),
      ...(life?.older ? { life_older: true } : {}),
    };
    f.properties = props;
    const [lon = 0, lat = 0] = f.geometry.coordinates;
    byId.set(props.id, {
      props,
      info: {
        id: props.id,
        at: [lon, lat],
        kind: props.kind,
        ...(isMajor(props) ? { great: props } : {}),
      },
    });
  }
  const lastId = Math.max(-1, ...places.features.map((f) => Number(f.id ?? -1)));
  for (const f of ancientPlaces(ancientFc, lastId + 1)) {
    places.features.push(f);
    const [lon = 0, lat = 0] = f.geometry.coordinates;
    byId.set(f.properties.id, {
      props: f.properties,
      info: { id: f.properties.id, at: [lon, lat], kind: f.properties.kind },
    });
  }
  const tours: LoadedData["tours"][number][] = content.tours.map((t) => ({
    id: t.id,
    year: t.year,
    ...(t.approximate ? { approximate: true } : {}),
    ...(t.walked === false ? { walked: false } : {}),
    ...(t.people ? { people: t.people } : {}),
    title: t.title,
    stops: t.stops.map((s) => ({
      placeId: s.place,
      at: byId.get(s.place)?.info.at ?? [0, 0],
      ...(s.ref ? { ref: s.ref } : {}),
      ...(s.source ? { source: s.source } : {}),
      note: s.note,
      ...(s.year !== undefined ? { year: s.year } : {}),
      ...(s.by === "sea" ? { sea: true } : {}),
      ...(s.by === "untold" ? { untold: true } : {}),
      ...(s.sailed ? { sailed: s.sailed } : {}),
      ...(s.via ? { via: s.via } : {}),
    })),
  }));
  // A lesson in the address (lesson.ts): its code loads only then.
  if (typeof window !== "undefined" && /[?&]lesson=/.test(window.location.search)) {
    const { lessonTour } = await import("./lesson-tour");
    const lesson = lessonTour(
      window.location.search,
      byId,
      content.chapter_years ?? {},
      aliasesOf(places.features),
    );
    if (lesson) tours.unshift(lesson);
  }
  const marked = new Set(
    LOCALES.flatMap((l) => (l === "en" ? [] : [...markDuplicates(places.features, l)])),
  );
  for (const f of places.features) {
    const entry = byId.get(f.properties.id);
    if (entry && marked.has(f.properties.id))
      byId.set(f.properties.id, { ...entry, props: f.properties });
  }
  // Every language the code knows; one without names yet lists as English does.
  const english = alsoHere(places.features, "en");
  const here = Object.fromEntries(
    ALL_LOCALES.map((l) => [
      l,
      places.features.some((f) => typeof f.properties[`name_${l}`] === "string")
        ? alsoHere(places.features, l)
        : english,
    ]),
  ) as Record<Locale, Map<string, string[]>>;
  return {
    places,
    byId,
    aliases: aliasesOf(places.features),
    tours,
    sites,
    alsoHere: here,
    life: content.life ?? {},
    events: content.events ?? [],
    battles: content.battles ?? [],
    articles: content.articles ?? {},
    photos: content.photos ?? {},
    pleiades: content.pleiades ?? {},
    chapterYears: content.chapter_years ?? {},
  };
}

/** Prepositions a Russian query may start with: «в Вифлееме», «из Дамаска». */
const RU_PREPOSITIONS = new Set([
  "в",
  "во",
  "из",
  "изо",
  "к",
  "ко",
  "у",
  "до",
  "от",
  "на",
  "под",
  "при",
  "около",
  "близ",
  "через",
]);
/** Case endings, longest first: what is left is compared with the start of a name. */
const RU_ENDINGS = [
  "ами",
  "ями",
  "ом",
  "ем",
  "ой",
  "ей",
  "ою",
  "ах",
  "ях",
  "ам",
  "ям",
  "е",
  "а",
  "у",
  "ю",
  "ы",
  "и",
  "я",
];

/**
 * A Russian query in another case («в Вифлееме», «из Дамаска»): its stem without the
 * preposition and the ending, or null. Only names at most two letters longer than the
 * stem match it, so a short stem does not catch half the map.
 */
export function russianStem(query: string): string | null {
  const words = query.toLocaleLowerCase("ru").trim().split(/\s+/);
  if (words.length > 1 && RU_PREPOSITIONS.has(words[0] ?? "")) words.shift();
  const q = foldName(words.join(" "));
  if (!/^[а-я]+$/.test(q)) return null;
  const ending = RU_ENDINGS.find((e) => q.endsWith(e) && q.length - e.length >= 3);
  return ending ? q.slice(0, -ending.length) : null;
}

/** A place's weight against others: its verses, or an ancient site's rank in verses. */
export const weightOf = (p: Pick<PlaceProps, "verses" | "weight">): number => p.weight ?? p.verses;

/** Search by English or Russian name; exact prefix first, then by importance. */
export function searchPlaces(
  data: LoadedData,
  query: string,
  limit = 8,
  bibleOnly = false,
): { readonly props: PlaceProps }[] {
  if (query.trim().length < 2) return [];
  const q = foldName(query);
  if (q.length === 0) return [];
  const stem = russianStem(query);
  // A vowel that drops in other cases comes back: «в Египте» → «египт» → «египет».
  const stems =
    stem === null
      ? []
      : [stem, `${stem.slice(0, -1)}е${stem.slice(-1)}`, `${stem.slice(0, -1)}о${stem.slice(-1)}`];
  const scored: { props: PlaceProps; score: number }[] = [];
  // A second record of a name on the same point is found by its first (not listed twice),
  // unless its Russian name is its own (Димон beside Дивон, Мицпа beside Массифа).
  const first = new Set<string>();
  for (const { props, info } of data.byId.values())
    if (!props.dup) first.add(`${info.at.join()}|${props.name_ru ?? props.name}`);
  for (const { props, info } of data.byId.values()) {
    if (bibleOnly && props.ancient) continue;
    if (props.dup && first.has(`${info.at.join()}|${props.name_ru ?? props.name}`)) continue;
    const names = namesOf(props).map(foldName);
    const prefix =
      names.some((n) => n.startsWith(q)) ||
      stems.some((st) => names.some((n) => n.startsWith(st) && n.length - st.length <= 2));
    const inside = !prefix && names.some((n) => n.includes(q));
    // The modern name finds its place too, after its own names, in English ("Tell Hum"
    // for Capernaum) or in Russian («Телль-эс-Султан»): only where the today line is a
    // name, not a description ("south of Hebron" must not answer "Hebron").
    const modern = props.where_tpl === "name" ? [props.where, props.where_ru] : [];
    const today =
      !prefix && !inside && modern.some((m) => m !== undefined && foldName(m).includes(q));
    if (prefix || inside || today)
      scored.push({ props, score: (prefix ? 0 : inside ? 10 : 20) + props.rank });
  }
  return scored
    .sort((a, b) => a.score - b.score || weightOf(b.props) - weightOf(a.props))
    .slice(0, limit);
}
