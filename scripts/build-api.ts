// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * The open data as static JSON, for other sites and apps (docs/…/api.html): which places a
 * verse names, the places with their coordinates and names in every language of the site,
 * the dated events with the passage that tells them, and the tours. Written to apps/web/public/api/v1/, served
 * as files with `Access-Control-Allow-Origin: *` (vercel.json); no server, no key.
 *
 *   index.json           what is here, the licence and the credits it asks for
 *   places.json          every place: id, names in each language, kind, point, how many verses
 *                        name it, its page in each language
 *   places/<id>.json     one place: its record, the verses that name it, its events, battles,
 *                        tours and questions by id
 *   places.geojson       places.json as GeoJSON points, for maps and GIS
 *   events.geojson       events.json's events with a place, as GeoJSON points
 *   battles.geojson      battles.json as GeoJSON points
 *   tours.geojson        the tours as GeoJSON: a journey's legs as lines, other tours' stops
 *   verses/<Book>.json   "Gen.12.6" → the ids of the places that verse names, one file a book
 *   events.json          dated events, with `ref` where the Bible tells the event
 *   battles.json         battles and sieges: place, year, sides, outcome, `ref` where told
 *   tours.json           the tours: their stops in order, each with its passage and note
 *   questions.json       questions people ask, answered (the /q/ pages), with their sources
 *   ancient.json         what ancient writers outside the Bible say of a place: the passage,
 *                        a free text of it, and a summary in each language
 *   people.json          the people the Bible names (STEPBible TIPNR): id, name, names in the
 *                        other languages where the site has them, sex, verses, first verse
 *   chapters/<Book>.json "Acts.16" → the places and the people that chapter names
 *
 * Usage: node scripts/build-api.ts  (after the data and content builds)
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BOOKS } from "../packages/model/src/scripture.ts";
import { placeSlugs } from "../packages/model/src/slugs.ts";
import { siteCertainty } from "../packages/model/src/sites.ts";
import { LOCALES } from "../packages/model/src/locales.ts";
import { openApi, violations } from "./api-openapi.ts";
import { NOTICE } from "../packages/model/src/notice.ts";
import { Canaries } from "./canary.ts";

const root = join(import.meta.dirname, "..");
const data = join(root, "apps/web/public/data");
/** The questions in every language in one file (build-content.ts). */
const build = join(root, "apps/web/build");
const out = join(root, "apps/web/public/api/v1");

if (!existsSync(join(data, "places.geojson")) || !existsSync(join(data, "content.json"))) {
  console.log("api: no data build yet (pnpm data, then pnpm content), nothing written");
  process.exit(0);
}

interface Place {
  geometry: { coordinates: [number, number] };
  properties: {
    id: string;
    name: string;
    kind: string;
    verses: number;
    osis: string[];
    dup?: boolean;
    disputed?: boolean;
    /** OpenBible's score of the identification shown, 0–1000. */
    confidence?: number;
    /** Ids of OpenBible records merged into this place (ADR 0022). */
    aliases?: string[];
  };
}
const places = (
  JSON.parse(readFileSync(join(data, "places.geojson"), "utf8")) as { features: Place[] }
).features;
const content = JSON.parse(readFileSync(join(data, "content.json"), "utf8")) as {
  /** Each place's names in the languages other than English ("ru", "uk", …), and `osis`. */
  names: Record<string, Record<string, string>>;
  events?: {
    id: string;
    year: number;
    approximate: boolean;
    title: Record<string, string>;
    place?: string;
    site?: { id: string; lon: number; lat: number };
    ref?: string;
    sources: string[];
  }[];
  battles?: {
    id: string;
    year: number;
    approximate: boolean;
    title: Record<string, string>;
    place: string;
    event?: string;
    ref?: string;
    sides: Record<string, string>;
    outcome: Record<string, string>;
    sources: string[];
  }[];
  tours: {
    id: string;
    year: number;
    approximate?: boolean;
    title: Record<string, string>;
    people?: string[];
    walked?: false;
    stops: {
      place: string;
      ref?: string;
      source?: { cite: Record<string, string>; url: string };
      note: Record<string, string>;
      by?: string;
      sailed?: { days: number; about?: true; ref: string };
      took?: { days: number; about?: true; ref: string };
      via?: [number, number][];
      within_next?: true;
    }[];
  }[];
};
const manifest = existsSync(join(data, "manifest.json"))
  ? (JSON.parse(readFileSync(join(data, "manifest.json"), "utf8")) as { built_at?: string })
  : {};

const LICENSE = "CC BY 4.0";
// Append only: readers may refer to a line by its position.
const CREDIT = [
  "History Globe by Vadym Arnaut (https://historyglobe.app), CC BY 4.0",
  "Places, verse tags and points: OpenBible.info Bible Geocoding Data (CC BY 4.0, modified); some points from Wikidata (CC0)",
  "Russian names: read from the Russian Synodal translation (public domain)",
  "Names in the other languages: History Globe (CC BY 4.0)",
  "Third-party parts keep their own licences: https://historyglobe.app/docs/sources.html",
  "People and the verses that name them: STEPBible TIPNR by Tyndale House Cambridge (www.STEPBible.org), CC BY 4.0, modified",
  "Pleiades ids: Roger Bagnall et al. (eds.), Pleiades: A Gazetteer of Past Places (https://pleiades.stoa.org), CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/us/); Wikidata ids: Wikidata (CC0), from OpenBible's links, checked against Wikidata: wrong ones left out, merged items followed",
  "TIPNR ids of the places: STEPBible TIPNR (CC BY 4.0), as OpenBible links them, brought to the current TIPNR names",
  "Except questions.json: the answers are History Globe's own texts, CC BY-NC-ND 4.0 (https://creativecommons.org/licenses/by-nc-nd/4.0/): copy and share them unchanged, with credit and the licence named, not for commercial use; do not share changed or translated versions. Text and data mining of them is reserved as far as that licence does not already permit it",
];

// Fresh each build: a book or file that is gone must not linger.
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "verses"), { recursive: true });
mkdirSync(join(out, "places"), { recursive: true });
// The places' records in Wikidata (OpenBible's links, content/wikidata.json) and Pleiades.
const wikidata = (
  JSON.parse(readFileSync(join(root, "content/wikidata.json"), "utf8")) as {
    places: Record<string, string>;
  }
).places;
const pleiades =
  (
    JSON.parse(readFileSync(join(data, "content.json"), "utf8")) as {
      pleiades?: Record<string, { id: string }>;
    }
  ).pleiades ?? {};
// The places' records in STEPBible's TIPNR (OpenBible's links followed to the current
// names, content/tipnr.json): the same ids people.json and the chapters use for people.
const tipnr = (
  JSON.parse(readFileSync(join(root, "content/tipnr.json"), "utf8")) as {
    places: Record<string, string>;
  }
).places;
// Every file is checked against the API's own description (scripts/api-openapi.ts) before
// it is written: a field renamed or dropped would break the sites that import the data
// (AO Lab's Free Use Bible API reads places.json and verses/).
const spec = openApi("1") as {
  paths: Record<
    string,
    { get: { responses: { "200": { content: Record<string, { schema: object }> } } } }
  >;
  components: { schemas: Record<string, object> };
};
const schemaOf = (file: string) => {
  const path = `/${file
    .replace(/^(verses|chapters)\/[^/]+\.json$/, "$1/{book}.json")
    .replace(/^places\/[^/]+\.json$/, "places/{id}.json")}`;
  // One media type per file: application/json, or application/geo+json for .geojson.
  const content = spec.paths[path]?.get.responses["200"].content;
  return content ? Object.values(content)[0]?.schema : undefined;
};
const apiErrors: string[] = [];
const write = (file: string, value: unknown) => {
  const schema = schemaOf(file);
  if (!schema) apiErrors.push(`${file}: not described in scripts/api-openapi.ts`);
  else apiErrors.push(...violations(value, schema, spec.components.schemas, file).slice(0, 5));
  writeFileSync(join(out, file), JSON.stringify(value));
};

const slugs = placeSlugs(places.map((f) => f.properties));
// How sure the identification is, in the words of the dataset's `certainty` column
// (pipeline/build_dataset.py) and the levels of the place card (siteCertainty): nothing where
// OpenBible gives no score, rather than a guess.
const CERTAINTY = {
  agreed: "settled",
  likely: "most likely",
  tentative: "tentative",
  disputed: "disputed",
} as const;
const certaintyOf = (p: Place["properties"]) => {
  const c = siteCertainty({ disputed: p.disputed ?? false, confidence: p.confidence });
  return c === "unknown" ? undefined : CERTAINTY[c];
};
// The candidate sites of a place with more than one (sites.geojson), in OpenBible's order,
// with their share of OpenBible's assessment where it gives one.
interface SiteFeature {
  geometry: { coordinates: [number, number] };
  properties: { place: string; label: string; share?: number } & Record<string, unknown>;
}
const sitesByPlace = new Map<string, SiteFeature[]>();
for (const f of (
  JSON.parse(readFileSync(join(data, "sites.geojson"), "utf8")) as { features: SiteFeature[] }
).features)
  sitesByPlace.set(f.properties.place, [...(sitesByPlace.get(f.properties.place) ?? []), f]);
const sitesOf = (id: string) =>
  (sitesByPlace.get(id) ?? []).map(({ properties: s, geometry: g }) => {
    const names = Object.fromEntries(
      LOCALES.flatMap((l) => {
        const v = s[`label_${l}`];
        return l !== "en" && typeof v === "string" ? [[l, v]] : [];
      }),
    );
    return {
      name: s.label,
      ...(Object.keys(names).length ? { names } : {}),
      lon: g.coordinates[0],
      lat: g.coordinates[1],
      ...(s.share !== undefined ? { share: s.share } : {}),
    };
  });
// The ancient world's sites the map draws (ADR 0018): a tour stop, a battle or an event may
// stand at one, by its Pleiades number; that id is in no file of the API, so the site's name
// and point go with it.
const ancient = new Map(
  (
    JSON.parse(readFileSync(join(data, "ancient.geojson"), "utf8")) as {
      features: {
        geometry: { coordinates: [number, number] };
        properties: Record<string, unknown>;
      }[];
    }
  ).features.map(({ geometry: g, properties: p }) => [
    String(p.id),
    {
      id: String(p.id),
      // English first, then the other languages in which it has a name.
      name: {
        en: String(p.en),
        ...Object.fromEntries(
          LOCALES.flatMap((l) => (l !== "en" && typeof p[l] === "string" ? [[l, p[l]]] : [])),
        ),
      },
      lon: g.coordinates[0],
      lat: g.coordinates[1],
    },
  ]),
);
const placeIds = new Set(places.map((f) => f.properties.id));
/** A place id of places.json as it is, or an ancient site's id with the site beside it. */
const siteOf = (id: string, where: string) => {
  if (placeIds.has(id)) return {};
  const site = ancient.get(id);
  if (!site) apiErrors.push(`${where}: ${id} is neither a place nor an ancient site`);
  return site ? { site } : {};
};
// The marks a copy can be told by (scripts/canary.ts): none without HG_CANARY_SEED.
const canaries = new Canaries();
// A page in every language the site is published in, under the same path.
const pages = (path: string) => Object.fromEntries(LOCALES.map((l) => [l, `/${l}/${path}`]));
/** A place's names in the languages other than English, in the order of LOCALES. */
const namesOf = (id: string): Record<string, string> => {
  const own = content.names[id] ?? {};
  return Object.fromEntries(LOCALES.flatMap((l) => (l !== "en" && own[l] ? [[l, own[l]]] : [])));
};
// The records once: places.json, each place's own file and places.geojson give the same.
const placeRecords = canaries
  .swap("api/v1/places.json", places, (f) => f.properties.id)
  .map(({ properties: p, geometry: g }) =>
    canaries.keys("api/v1/places.json", p.id, {
      id: p.id,
      name: p.name,
      ...(content.names[p.id] ? { names: namesOf(p.id) } : {}),
      // The first version's field, the same as names.ru: kept for the sites that read it.
      ...(content.names[p.id]?.ru ? { name_ru: content.names[p.id]?.ru } : {}),
      kind: p.kind,
      lon: g.coordinates[0],
      lat: g.coordinates[1],
      ...(p.disputed ? { disputed: true } : {}),
      // How sure the identification is, OpenBible's score of it, and the candidate sites
      // (added 2026-11-25: readers ignore a new field).
      ...(certaintyOf(p) ? { certainty: certaintyOf(p) } : {}),
      ...(p.confidence !== undefined ? { confidence: p.confidence } : {}),
      ...(sitesByPlace.has(p.id) ? { sites: sitesOf(p.id) } : {}),
      // Another record of the same place under a repeated name (OpenBible keeps both).
      ...(p.dup ? { duplicate: true } : {}),
      // The ids of records merged into this one (ADR 0022): an id a reader kept still finds it.
      ...(p.aliases?.length ? { aliases: p.aliases } : {}),
      verses: p.verses,
      // The same place in the gazetteers (added in version 1: readers ignore a new field).
      ...(wikidata[p.id] ? { wikidata: wikidata[p.id] } : {}),
      ...(pleiades[p.id]?.id ? { pleiades: pleiades[p.id]?.id } : {}),
      ...(tipnr[p.id] ? { tipnr: tipnr[p.id] } : {}),
      // A page only for a place some verse names (scripts/build-pages.ts writes no other).
      ...(p.verses > 0 ? { page: pages(`place/${slugs.get(p.id) ?? p.id}/`) } : {}),
    }),
  );
write("places.json", placeRecords);

// Verse → places, a file per book: "Acts.16.12" → ["a49e1d0", …], in the order of the data.
const books = new Map<string, Map<string, string[]>>();
const ORDER = Object.keys(BOOKS);
/** A book's place in the Bible; one the list does not know goes last. */
const canon = (book: string) => (ORDER.includes(book) ? ORDER.indexOf(book) : ORDER.length);
for (const { properties: p } of places)
  for (const ref of p.osis) {
    const book = ref.split(".")[0] ?? "";
    const verses = books.get(book) ?? new Map<string, string[]>();
    books.set(book, verses);
    verses.set(ref, [...(verses.get(ref) ?? []), p.id]);
  }
// In the order of the book: chapter, then verse.
const at = (ref: string) => ref.split(".").slice(1).map(Number);
for (const [book, verses] of books)
  write(
    `verses/${book}.json`,
    Object.fromEntries(
      [...verses]
        .sort(([a], [b]) => {
          const [ca = 0, va = 0] = at(a);
          const [cb = 0, vb = 0] = at(b);
          return ca - cb || va - vb;
        })
        .map(([ref, ids]) => [ref, canaries.ids(`api/v1/verses/${book}.json`, ref, ids)]),
    ),
  );

const eventRecords = (content.events ?? []).map((e) => ({
  id: e.id,
  year: e.year,
  ...(e.approximate ? { approximate: true } : {}),
  title: e.title,
  ...(e.place ? { place: e.place, ...siteOf(e.place, `events.json ${e.id}`) } : {}),
  // Or a site of the ancient world the Bible does not name: its name and where it is.
  ...(e.site ? siteOf(e.site.id, `events.json ${e.id}`) : {}),
  ...(e.ref ? { ref: e.ref } : {}),
  sources: e.sources,
}));
write("events.json", eventRecords);

const battleRecords = (content.battles ?? []).map((b) => ({
  id: b.id,
  year: b.year,
  ...(b.approximate ? { approximate: true } : {}),
  title: b.title,
  place: b.place,
  ...siteOf(b.place, `battles.json ${b.id}`),
  // The event of events.json that tells the same story.
  ...(b.event ? { event: b.event } : {}),
  ...(b.ref ? { ref: b.ref } : {}),
  sides: b.sides,
  outcome: b.outcome,
  sources: b.sources,
}));
write("battles.json", battleRecords);

write(
  "tours.json",
  content.tours.map((t) => ({
    id: t.id,
    year: t.year,
    ...(t.approximate ? { approximate: true } : {}),
    title: t.title,
    ...(t.people ? { people: t.people } : {}),
    stops: t.stops.map((s) => ({
      place: s.place,
      ...siteOf(s.place, `tours.json ${t.id}`),
      ...(s.ref ? { ref: s.ref } : {}),
      ...(s.source ? { source: s.source } : {}),
      note: s.note,
      ...(s.by ? { by: s.by } : {}),
      // Days at sea, only where the text gives them.
      ...(s.sailed ? { sailed: s.sailed } : {}),
      // Days on foot, only where the text gives them (1 Kgs 19:8).
      ...(s.took ? { took: s.took } : {}),
      // The points at sea a voyage keeps to, and a leg within the next one's days (Acts 27:16).
      ...(s.via ? { via: s.via } : {}),
      ...(s.within_next ? { within_next: true } : {}),
    })),
  })),
);

// The questions (content/questions, checked by build-content.ts): the /q/ pages as data.
const questions = existsSync(join(build, "questions.json"))
  ? (JSON.parse(readFileSync(join(build, "questions.json"), "utf8")) as {
      id: string;
      question: Record<string, string>;
      answer: Record<string, string[]>;
      map?: { place?: string; year?: { year: number }; ref?: string };
      scripture: string[];
      sources: string[];
    }[])
  : [];
write(
  "questions.json",
  questions.map((q) => ({
    id: q.id,
    question: q.question,
    answer: q.answer,
    ...(q.map
      ? {
          map: {
            ...(q.map.place ? { place: q.map.place } : {}),
            ...(q.map.year ? { year: q.map.year.year } : {}),
            ...(q.map.ref ? { ref: q.map.ref } : {}),
          },
        }
      : {}),
    scripture: q.scripture,
    sources: q.sources,
    page: pages(`q/${q.id}/`),
    // The answers' own licence on each record, not CC BY as the rest of the API: a copy
    // of the file carries it without the index or the HTTP header (ADR 0016).
    license: "CC BY-NC-ND 4.0",
    license_url: "https://creativecommons.org/licenses/by-nc-nd/4.0/",
  })),
);

// What ancient writers say of places (content/ancient-authors.yaml): place id → mentions.
if (existsSync(join(data, "ancient-authors.json")))
  write("ancient.json", JSON.parse(readFileSync(join(data, "ancient-authors.json"), "utf8")));

// The people the Bible names, from STEPBible's TIPNR as the people build parsed it
// (pipeline/people/parse_tipnr.py), and the places and people of every chapter. Only people
// named in the text: TIPNR's records for the unnamed ("daughter_of_Lot") are left out, as on
// the map. A chapter is listed when it names a place or a person.
const TIPNR = join(root, "pipeline/.cache/people/tipnr-parsed.json");
const NAMED_FORMS = new Set([
  "Named",
  "Spelled",
  "Mentioned",
  "Aramaic",
  "Name combined",
  "(same form with Variant)",
  "(same ref[s] with Variant)",
]);
let peopleCount = 0;
const chapters = new Map<string, Map<string, { places: Set<string>; people: Set<string> }>>();
const chapterOf = (ref: string) => {
  const [book = "", chapter = ""] = ref.split(".");
  const inBook =
    chapters.get(book) ?? new Map<string, { places: Set<string>; people: Set<string> }>();
  chapters.set(book, inBook);
  const key = `${book}.${chapter}`;
  const at = inBook.get(key) ?? { places: new Set<string>(), people: new Set<string>() };
  inBook.set(key, at);
  return at;
};
for (const { properties: p } of places) for (const ref of p.osis) chapterOf(ref).places.add(p.id);
if (existsSync(TIPNR)) {
  const site = (
    existsSync(join(data, "people.json"))
      ? JSON.parse(readFileSync(join(data, "people.json"), "utf8"))
      : { people: [], names: {} }
  ) as {
    people: [string, string, string | null, ...unknown[]][];
    names: Record<string, Record<string, string>>;
  };
  const ru = new Map(site.people.map((row) => [row[0], row[2]]));
  const records = (
    JSON.parse(readFileSync(TIPNR, "utf8")) as {
      kind: string;
      key: string;
      name: string;
      type: string;
      forms?: { significance: string; translated: string; refs?: string[] }[];
    }[]
  ).filter((r) => {
    const base = r.key.split("@")[0] ?? "";
    return (
      r.kind.includes("PERSON") &&
      (r.type === "Male" || r.type === "Female") &&
      !(base.slice(0, 1) === base.slice(0, 1).toLowerCase() || /_(wives|woman)$/.test(base))
    );
  });
  // The people build's own reading of each record (pipeline/people/build.py): which are
  // unnamed ("Unnamed#3"), and which are eponyms. An eponym whose name is also a tribe's or a
  // nation's (Jacob-Israel, Judah, Ephraim, Heth: TIPNR has a Group form for them; and
  // Jacob's sons) keeps only the verses about the man: Genesis, Exodus 1-6 and the
  // genealogies (1 Chr 1-2, Matt 1, Luke 3); "the Jews" in Gal 2 or Israel in Amos are the
  // people. Abraham, Isaac or Sarah, eponyms of no nation, keep every verse.
  const built = join(root, "pipeline/.cache/people/tipnr-people.json");
  const reading = new Map(
    (existsSync(built)
      ? (
          JSON.parse(readFileSync(built, "utf8")) as {
            people: { id: string; anonymous: boolean; life_refs_note: string | null }[];
          }
        ).people
      : []
    ).map((p) => [p.id, p]),
  );
  const TRIBES = new Set(["Dan", "Gad", "Issachar", "Naphtali", "Simeon", "Joseph"]);
  const ownLife = (ref: string) => {
    const [book = "", chapter = 0] = ref.split(".").map((x, i) => (i === 1 ? Number(x) : x));
    return (
      book === "Gen" ||
      (book === "Exod" && Number(chapter) <= 6) ||
      (book === "1Chr" && Number(chapter) <= 2) ||
      (book === "Matt" && chapter === 1) ||
      (book === "Luke" && chapter === 3)
    );
  };
  const people = records.flatMap((r) => {
    const read = reading.get(r.key);
    if (read?.anonymous) return [];
    const eponym =
      (read?.life_refs_note?.startsWith("eponym") ?? false) &&
      ((r.forms ?? []).some((f) => f.significance === "Group") || TRIBES.has(r.name));
    // Only where the text names the person: not where TIPNR tags the people called after
    // them (Javan for "Greek", Judah for "Jews"), a form with another meaning, or the LXX.
    const named = (r.forms ?? []).filter(
      (f) =>
        NAMED_FORMS.has(f.significance) ||
        (f.significance === "Greek" && f.translated.split(/[ =,]/)[0] === r.name),
    );
    const refs = [...new Set(named.flatMap((f) => f.refs ?? []))].filter(
      (ref) => /^[1-3]?[A-Z][A-Za-z]+\.\d+\.\d+/.test(ref) && (!eponym || ownLife(ref)),
    );
    if (refs.length === 0) return [];
    for (const ref of refs) chapterOf(ref).people.add(r.key);
    const names = Object.fromEntries(
      LOCALES.flatMap((l) => {
        const name = l === "ru" ? ru.get(r.key) : site.names[l]?.[r.key];
        return l !== "en" && name ? [[l, name]] : [];
      }),
    );
    return [
      {
        id: r.key,
        name: r.name,
        ...(Object.keys(names).length ? { names } : {}),
        sex: r.type === "Female" ? "f" : "m",
        verses: refs.length,
        first: r.key.split("@")[1]?.split("-")[0] ?? "",
      },
    ];
  });
  peopleCount = people.length;
  write("people.json", people);
} else
  console.log("api: no TIPNR parse (pnpm people), people.json and the chapters' people left out");
mkdirSync(join(out, "chapters"), { recursive: true });
const chapterNumber = (key: string) => Number(key.split(".")[1]);
for (const [book, inBook] of chapters)
  write(
    `chapters/${book}.json`,
    Object.fromEntries(
      [...inBook]
        .sort(([a], [b]) => chapterNumber(a) - chapterNumber(b))
        .map(([key, at]) => [key, { places: [...at.places], people: [...at.people] }]),
    ),
  );

// Each place on its own (places/{id}.json): its record, and what the other files say of it by
// id, so a reader asks for one place without walking 66 books of verses. The events at an
// ancient site have no place file (the site is no place of places.json).
const verseOrder = (a: string, b: string) => {
  const [ba = "", ca = 0, va = 0] = [a.split(".")[0], ...at(a)];
  const [bb = "", cb = 0, vb = 0] = [b.split(".")[0], ...at(b)];
  return canon(ba) - canon(bb) || ca - cb || va - vb;
};
// Every stop a tour makes at a place, counted from 1: Paul's journeys leave Antioch and come
// back to it.
const toursAt = new Map<string, { id: string; stops: number[] }[]>();
for (const t of content.tours)
  t.stops.forEach((s, i) => {
    const list = toursAt.get(s.place) ?? [];
    const entry = list.find((x) => x.id === t.id);
    if (entry) entry.stops.push(i + 1);
    else list.push({ id: t.id, stops: [i + 1] });
    toursAt.set(s.place, list);
  });
// By id: the canaries may reorder the records (canary.ts).
const recordOf = new Map(placeRecords.map((r) => [r.id, r]));
// A place's id is a file's name: only OpenBible's form (a and six hex digits) is one.
const PLACE_FILE = /^a[0-9a-f]{6}$/;
for (const f of places) {
  const id = f.properties.id;
  if (!PLACE_FILE.test(id)) {
    apiErrors.push(`places/${id}.json: the id is not a place id (a and six hex digits)`);
    continue;
  }
  write(`places/${id}.json`, {
    place: recordOf.get(id),
    verses: [...new Set(f.properties.osis)].sort(verseOrder),
    events: (content.events ?? []).filter((e) => e.place === id).map((e) => e.id),
    battles: (content.battles ?? []).filter((b) => b.place === id).map((b) => b.id),
    tours: toursAt.get(id) ?? [],
    questions: questions.filter((q) => q.map?.place === id).map((q) => q.id),
  });
}
write("places.geojson", {
  type: "FeatureCollection",
  features: placeRecords.map(({ lon, lat, ...properties }) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [lon, lat] },
    properties,
  })),
});

// The tours for maps and GIS (tours.geojson): a journey as its legs, stop to stop, by the
// points at sea a voyage keeps to; a tour that is no journey (walked: false: the churches the
// letters went to, the councils) as its stops, unjoined, as the site draws it. A leg the text
// does not tell (by: untold) is drawn straight, as on the map, and named so in `legs`.
const pointOf = new Map<string, [number, number]>([
  ...places.map((f) => [f.properties.id, f.geometry.coordinates] as [string, [number, number]]),
  ...[...ancient.values()].map((s) => [s.id, [s.lon, s.lat]] as [string, [number, number]]),
]);
write("tours.geojson", {
  type: "FeatureCollection",
  features: content.tours.map((t) => {
    const at = t.stops.map((s) => {
      const p = pointOf.get(s.place);
      if (!p) apiErrors.push(`tours.geojson ${t.id}: no point for ${s.place}`);
      return p ?? [0, 0];
    });
    const common = {
      id: t.id,
      year: t.year,
      ...(t.approximate ? { approximate: true } : {}),
      title: t.title,
      stops: t.stops.map((s) => s.place),
    };
    if (t.walked === false)
      return {
        type: "Feature",
        geometry: { type: "MultiPoint", coordinates: at },
        properties: { ...common, journey: false },
      };
    return {
      type: "Feature",
      geometry: {
        type: "MultiLineString",
        coordinates: t.stops.slice(1).map((s, i) => [at[i], ...(s.via ?? []), at[i + 1]]),
      },
      properties: {
        ...common,
        journey: true,
        legs: t.stops.slice(1).map((s) => s.by ?? "land"),
      },
    };
  }),
});

// The events and battles with a point, for maps and GIS: each record as events.json and
// battles.json give it, at its place or ancient site. An event told at no place is left out.
const pointsOf = (records: readonly { place?: string; site?: { id: string } }[]) => ({
  type: "FeatureCollection",
  features: records.flatMap((r) => {
    const id = r.site?.id ?? r.place;
    const at = id ? pointOf.get(id) : undefined;
    return at
      ? [{ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: r }]
      : [];
  }),
});
write("events.geojson", pointsOf(eventRecords));
write("battles.geojson", pointsOf(battleRecords));

write("index.json", {
  name: "History Globe dataset",
  version: 1,
  ...(manifest.built_at ? { built_at: manifest.built_at } : {}),
  license: LICENSE,
  license_url: "https://creativecommons.org/licenses/by/4.0/",
  credit: CREDIT,
  // The same words a page's head and llms.txt carry.
  notice: NOTICE,
  years: "astronomical: 1 BC is 0, 586 BC is -585",
  refs: "OSIS with English book abbreviations and KJV numbering: Gen.12.6, Acts.16.12-Acts.16.15",
  files: {
    "places.json":
      "every place: id, name (English), names (each other language: ru, uk, …), kind, lon, lat, verses, page (each language); name_ru, the same as names.ru, is kept for the first version's readers",
    "places/{id}.json":
      "one place: its record as in places.json, the verses that name it (in the order of the Bible), and the ids of its events, battles, tours (with every stop there, from 1) and questions",
    "places.geojson":
      "the records of places.json as a GeoJSON FeatureCollection of points, for maps and GIS",
    "events.geojson":
      "the events of events.json that have a place or an ancient site, as GeoJSON points, the record as their properties",
    "battles.geojson":
      "the battles of battles.json as GeoJSON points at their place, the record as their properties",
    "tours.geojson":
      "the tours as GeoJSON: a journey as its legs (a MultiLineString, stop to stop, by the points at sea a voyage keeps to; legs says each one's kind: land, sea, untold), a tour that is no journey as its stops (a MultiPoint)",
    "verses/{Book}.json": "a verse (OSIS) → the ids of the places it names; one file a book",
    "events.json": "dated events; ref where the Bible tells the event",
    "battles.json": "battles and sieges: place, year, sides, outcome; ref where the Bible tells it",
    "questions.json":
      "questions people ask, answered in each language, with the map's view and sources; the answers are CC BY-NC-ND 4.0, not CC BY (see credit)",
    "ancient.json":
      "place id → what ancient writers outside the Bible say of it: author, work, passage, url, summary",
    "tours.json":
      "tours: stops in order, each with its passage and note; by sea, and the days sailed or walked where the text says",
    "people.json":
      "the people the Bible names (STEPBible TIPNR ids): name, names (other languages where the site has them), sex, verses, first (TIPNR's first verse, STEPBible abbreviations)",
    "chapters/{Book}.json":
      "a chapter (OSIS book.chapter, e.g. Acts.16) → places (our ids) and people (TIPNR ids) it names; one file a book",
    "openapi.json": "this API described in OpenAPI 3.1",
  },
  fields_added: {
    "places.json":
      "wikidata (Wikidata item, from OpenBible's links, checked against Wikidata) and pleiades (Pleiades id), 2026-10; tipnr (STEPBible TIPNR unique name, the id people.json uses), 2026-10-19; certainty, confidence and sites (how sure the identification is, OpenBible's score of it, the candidate sites with their shares) and aliases (ids of records merged into the place, which no longer appear on their own), 2026-11-25",
    "index.json": "notice (what may be taken and how), 2026-10",
    "questions.json": "license and license_url (the answers' licence) on each question, 2026-11",
    "tours.json":
      "site (id, name in each language, lon, lat) on a stop at an ancient site, whose id is in no other file, 2026-11",
    "battles.json":
      "site, as in tours.json; event (the id in events.json that tells the same story), 2026-11",
    "events.json": "site.name (the ancient site's name in each language), 2026-11",
  },
  // In the order of the Bible, as a reader of the list expects them.
  books: [...books.keys()].sort((a, b) => canon(a) - canon(b)),
});

write("openapi.json", openApi("1"));
canaries.report("api");
if (apiErrors.length) {
  console.error(
    `api: the files break their description:\n  ${apiErrors.slice(0, 20).join("\n  ")}`,
  );
  process.exit(1);
}

console.log(
  `api: ${String(places.length)} places, ${String(peopleCount)} people, ${String(chapters.size)} books of chapters, ${String(books.size)} books of verses, ${String(content.events?.length ?? 0)} events, ${String(content.battles?.length ?? 0)} battles, ${String(content.tours.length)} tours`,
);
