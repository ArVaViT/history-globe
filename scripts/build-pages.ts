// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * Writes a plain HTML page for every place with verses and for every tour, in every language
 * of the site (apps/web/public/<lang>/…), with an index of each, so search engines and link
 * previews find what the map holds: «где находился Вифсаида» lands on Bethsaida's page,
 * and its "Open on the map" button opens the globe there. The pages carry the place's
 * names, where it is today, its dates and events, its article, its verses (with their
 * text) and the tours through it. No app bundle: they load at once (the indexes carry a
 * few lines of script for their search, and work without it).
 *
 * With SITE_URL set (https://example.org, no trailing slash) the pages also get canonical
 * and hreflang links and Open Graph tags, and sitemap.xml is written; these need absolute
 * URLs, so without it they are left out.
 *
 * Usage: node scripts/build-pages.ts  (after build-content; verse texts are used when
 * build-verses has run)
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ContentRelease, PlaceLife } from "../packages/model/src/content.ts";
import {
  BOOKS,
  canonicalPosition,
  formatRefOr,
  NT_BOOKS,
} from "../packages/model/src/scripture.ts";
import { sourcesOf } from "../packages/model/src/citation.ts";
import { verseUrl } from "../packages/model/src/bible-gateway.ts";
import { rebuiltIn } from "../packages/model/src/place-life-links.ts";
import { formatYear } from "../packages/model/src/time.ts";
import { isLocale, LOCALE_NAMES, LOCALES, type SiteLocale } from "../packages/model/src/locales.ts";
import { bodyEnd, esc, headMeta, sansPreload } from "./page-shell.ts";
import { versioned } from "./content-hash.ts";
import { NOTICE_COMMENT } from "../packages/model/src/notice.ts";
import { robotsTxt, TDM_META, tdmrep } from "../packages/model/src/reservation.ts";
import { jpegSize } from "./jpeg-size.ts";
import { TYPESET } from "./typeset.ts";
import { clientScript } from "./client-script.ts";
import { REPOSITORY, SITE_ORIGIN } from "../packages/model/src/site.ts";
import { DOC_PAGES, docsPath } from "../packages/model/src/docs.ts";
import {
  commonsPage,
  creditLine,
  creditNamesCommons,
  licenceUrl,
} from "../packages/model/src/photos.ts";
import { LANDING, LISTS, T } from "./page-words.ts";
import {
  candidateList,
  candidatesHtml,
  checkCandidateSources,
  checkLabelsInArticles,
  listsCandidates,
  loadCandidateData,
} from "./candidates.ts";
import { siteCertainty } from "../packages/model/src/sites.ts";
import { loadAllLocaleData } from "../packages/model/src/locale-data.ts";
import { placeSlugs } from "../packages/model/src/slugs.ts";
import { roundKm, wayKm } from "../packages/model/src/distance.ts";
import { splitPlaces, textPlacesFrom, type TextPlaces } from "../packages/model/src/text-places.ts";
import {
  type ItemReview,
  type ReviewKind,
  type ReviewRecord,
  translationsRead,
} from "../packages/model/src/reviews.ts";
import { itemReviewLd, reviewPages, statusLine } from "./review-pages.ts";
import { REVIEW_WORDS } from "./review-words.ts";
import {
  factsLine,
  givesTime,
  introHtml,
  legLine,
  legsOf,
  loadMapLayers,
  mapFigure,
  routeThumb,
  sourcesHtml,
  stopText,
  tourLd,
  tourMaps,
} from "./tour-page.ts";
import type { TourTexts } from "./tour-texts.ts";
import { TOUR_WORDS } from "./tour-words.ts";
import { DUPLICATE_SHARE, indexPolicy, NEAR_SHARE, type IndexOverrides } from "./index-policy.ts";
import { placeRelatedHtml } from "./place-related-html.ts";

// Every language is written here, so every language's words are loaded first.
await loadAllLocaleData();

const root = join(import.meta.dirname, "..");

/** Whether a tour's stops read from both testaments (as ToursPanel.tsx groups them). */
const testamentOf = (
  stops: readonly { readonly ref?: string | undefined; readonly source?: unknown }[],
): "whole" | "ot" | "nt" | "beyond" => {
  if (stops.some((s) => s.source)) return "beyond";
  const nt = stops.map((s) => NT_BOOKS.has(s.ref?.split(".")[0] ?? ""));
  return nt.includes(true) && nt.includes(false) ? "whole" : nt.includes(true) ? "nt" : "ot";
};
const pub = join(root, "apps/web/public");
const data = join(pub, "data");
/** The stylesheet's address with its version (content-hash.ts versioned). */
const PAGES_CSS = versioned("pages.css", readFileSync(join(pub, "pages.css")));
/** The articles and questions in every language, one file each (build-content.ts). */
const build = join(root, "apps/web/build");
const site = process.env.SITE_URL?.replace(/\/+$/, "") ?? "";

type Lang = SiteLocale;
const LANGS: readonly Lang[] = LOCALES;

interface Props {
  id: string;
  name: string;
  kind: string;
  verses: number;
  where: string;
  where_tpl?: string;
  osis: string[];
  /** A second record of the same name on the same point (pipeline). */
  dup?: boolean;
  /** Ids of OpenBible records merged into this place (ADR 0022). */
  aliases?: string[];
  disputed: boolean;
  /** OpenBible's score of the shown identification, 0–1000. */
  confidence?: number;
}
interface Article {
  id: string;
  place: string;
  title: Record<Lang, string>;
  body: Record<Lang, string[]>;
  scripture: string[];
  sources: string[];
  sources_ru?: string[];
  sources_in?: Partial<Record<Lang, string[]>>;
}

/**
 * Every text in the content ({ en, ru, … }) in each site language: a language not yet
 * translated there reads the English, so its pages are whole from the first day.
 */
function inEveryLanguage<T>(o: T): T {
  if (Array.isArray(o)) for (const x of o) inEveryLanguage(x);
  else if (o && typeof o === "object") {
    const rec = o as Record<string, unknown>;
    if ("en" in rec && "ru" in rec) {
      for (const l of LANGS) if (rec[l] === undefined) rec[l] = rec.en;
    } else for (const v of Object.values(rec)) inEveryLanguage(v);
  }
  return o;
}

const places = (
  JSON.parse(readFileSync(join(data, "places.geojson"), "utf8")) as {
    features: { geometry: { coordinates: [number, number] }; properties: Props }[];
  }
).features;
/** The ancient world's sites (ancient.geojson): a tour's stop may stand at one (ADR 0018). */
const ancient = new Map(
  (
    JSON.parse(readFileSync(join(data, "ancient.geojson"), "utf8")) as {
      features: {
        geometry: { coordinates: [number, number] };
        properties: { id: string; en: string } & Partial<Record<Lang, string>>;
      }[];
    }
  ).features.map((f) => [f.properties.id, f]),
);
const content = inEveryLanguage(
  JSON.parse(readFileSync(join(data, "content.json"), "utf8")),
) as ContentRelease & {
  where_ru?: Record<string, string>;
};
/** What ancient authors say of places (content/ancient-authors.yaml, via build-content.ts). */
const ancientAuthors = (
  existsSync(join(data, "ancient-authors.json"))
    ? inEveryLanguage(JSON.parse(readFileSync(join(data, "ancient-authors.json"), "utf8")))
    : {}
) as Record<
  string,
  {
    author: Record<Lang, string>;
    work: Record<Lang, string>;
    passage: string;
    url: string;
    note: Record<Lang, string>;
  }[]
>;
/** Questions people ask (content/questions, checked by build-content.ts). */
const questions = (
  existsSync(join(build, "questions.json"))
    ? inEveryLanguage(JSON.parse(readFileSync(join(build, "questions.json"), "utf8")))
    : []
) as {
  id: string;
  question: Record<Lang, string>;
  answer: Record<Lang, string[]>;
  map?: { place?: string; year?: { year: number }; ref?: string; measure?: [string, string] };
  scripture: string[];
  sources: string[];
  sources_ru?: string[];
  sources_in?: Partial<Record<Lang, string[]>>;
}[];
const articles = existsSync(join(build, "articles.json"))
  ? (inEveryLanguage(JSON.parse(readFileSync(join(build, "articles.json"), "utf8"))) as Record<
      string,
      Article
    >)
  : {};
/** The pages kept out of search, thin articles and questions their article answers (ADR 0023). */
const policy = indexPolicy(
  Object.values(articles),
  questions,
  existsSync(join(root, "content/index-policy.json"))
    ? (JSON.parse(readFileSync(join(root, "content/index-policy.json"), "utf8")) as IndexOverrides)
    : {},
  new Map(places.flatMap((f) => (f.properties.aliases ?? []).map((a) => [a, f.properties.id]))),
);
if (policy.errors.length > 0) {
  for (const e of policy.errors) console.error(`error: ${e}`);
  process.exit(1);
}
{
  // The share is a measure of wording: an edit to an answer or an article can move a question
  // across the line. The log names the ones near it and those whose decision moved since the
  // last build (apps/web/build/index-policy.json, not kept in git).
  const near = [...policy.shares]
    .filter(([, s]) => s >= NEAR_SHARE && s < DUPLICATE_SHARE)
    .sort((a, b) => b[1] - a[1]);
  if (near.length > 0)
    console.log(
      `index policy: ${String(near.length)} questions near the line, kept in search: ${near.map(([id, s]) => `${id} ${s.toFixed(2)}`).join(", ")}`,
    );
  const last = join(build, "index-policy.json");
  const now = { thin: [...policy.thinArticles].sort(), out: [...policy.duplicateQuestions].sort() };
  if (existsSync(last)) {
    const was = JSON.parse(readFileSync(last, "utf8")) as typeof now;
    for (const kind of ["thin", "out"] as const) {
      const before = new Set(was[kind]);
      const after = new Set(now[kind]);
      const moved = [
        ...now[kind].filter((id) => !before.has(id)).map((id) => `+${id}`),
        ...was[kind].filter((id) => !after.has(id)).map((id) => `-${id}`),
      ];
      if (moved.length > 0)
        console.log(
          `index policy: since the last build, ${kind === "thin" ? "thin articles" : "questions out of search"} ${moved.join(" ")}`,
        );
    }
  }
  writeFileSync(last, `${JSON.stringify(now)}\n`);
}
/** Reviews by scholars (content/reviews, via build-content.ts): none, and no page is built. */
const reviews = (
  existsSync(join(build, "reviews.json"))
    ? JSON.parse(readFileSync(join(build, "reviews.json"), "utf8"))
    : []
) as ReviewRecord[];
const reviewById = new Map(reviews.map((r) => [r.id, r]));
/** "article:colossae" → the reviews that cover it, as the line under its title shows them. */
const reviewsOf = new Map<string, ItemReview[]>();
for (const r of reviews)
  for (const c of r.covers)
    reviewsOf.set(`${c.kind}:${c.id}`, [
      ...(reviewsOf.get(`${c.kind}:${c.id}`) ?? []),
      {
        id: r.id,
        name: r.reviewer.name,
        institution: r.reviewer.institution,
        date: r.date,
        status: r.status,
        changed: c.changed,
        translations: translationsRead(r),
      },
    ]);
const reviewed = (kind: ReviewKind, id: string) => reviewsOf.get(`${kind}:${id}`);
/** What llms.txt says about scholars' reviews: built from the reviews, so it never goes stale. */
const reviewedArticles = [...reviewsOf.keys()].filter((k) => k.startsWith("article:")).length;
const scholarLine =
  reviews.length === 0
    ? "they have not been reviewed by scholars, and the site says so"
    : `${reviewedArticles} of them have been reviewed by scholars so far (listed at /en/reviews/), and each other article says it has not`;

const ui = Object.fromEntries(
  LANGS.map((l) => [
    l,
    JSON.parse(readFileSync(join(root, `apps/web/src/i18n/${l}.json`), "utf8")) as {
      kind: Record<string, string>;
      place: Record<string, string>;
    },
  ]),
) as Record<Lang, { kind: Record<string, string>; place: Record<string, string> }>;

/**
 * The candidate sites of a disputed place (sites.geojson), in OpenBible's order, as the place
 * card's Sites tab lists them: a site OpenBible rates at 0 % is left out there too.
 */
interface SiteProps {
  place: string;
  label: string;
  share?: number;
  share_fine?: number;
  [label: `label_${string}`]: string | undefined;
}
const sitesOf = new Map<string, SiteProps[]>();
for (const f of (
  JSON.parse(readFileSync(join(data, "sites.geojson"), "utf8")) as {
    features: { properties: SiteProps }[];
  }
).features)
  if (f.properties.share !== 0)
    sitesOf.set(f.properties.place, [...(sitesOf.get(f.properties.place) ?? []), f.properties]);
/** A counted text of the place card ("Disputed: 3 candidate sites") in the language's plural. */
const counted = (l: Lang, key: string, n: number) => {
  const t = ui[l].place;
  const text = t[`${key}_${new Intl.PluralRules(l).select(n)}`] ?? t[`${key}_other`];
  if (!text) throw new Error(`i18n ${l}: place.${key} has no form for ${String(n)}`);
  return text.replace("{{count}}", String(n));
};

/**
 * How sure the location is, worded as in the place card (`siteCertainty`): nothing when
 * generally agreed. A disputed place says how many sites are proposed, listed below it.
 */
function certaintyNote(p: Props, l: Lang): string {
  const t = ui[l].place;
  const c = siteCertainty(p);
  const versions = sitesOf.get(p.id) ?? [];
  if (c === "disputed")
    return versions.length > 1 ? counted(l, "sites", versions.length) : T[l].disputed;
  if (c === "agreed" || c === "unknown") return "";
  const text = c === "likely" ? t.likely_site : t.tentative_site;
  if (!text) throw new Error(`i18n ${l}: place.${c}_site is missing`);
  return text;
}

/** Text for the page, safe in HTML. */
/**
 * A text with its spaces single: a canary mark (scripts/canary.ts) is one space more in a
 * built text, which HTML folds in a paragraph but not in an attribute or in structured data,
 * and which would move the cut of a description by a character.
 */
const plain = (s: string) => s.replace(/ {2,}/g, " ");
/**
 * A page's title with the site's name after it, but for a title that alone passes the length
 * a search result shows (about 75 characters), where the name could not be seen anyway. A
 * front page always keeps it.
 */
const withSiteName = (title: string, home = false) =>
  home || title.length <= 75 ? `${title} | History Globe` : title;
/**
 * A description of at most `n` characters, the length a search result shows: cut after its
 * last whole sentence when that keeps most of it, else at a word, with an ellipsis. A
 * question or an exclamation ends a sentence (French puts a space before its mark); a full
 * stop does after a word of four letters or more ("…Jerusalem. The"), so that "v. Chr.",
 * "a. C." or "г." never end one, and in Vietnamese, whose syllables are short, of two.
 */
/**
 * Where a text leaves a quotation open at its end ("…from “Aroer"), the outermost open mark's
 * index. The marks are paired by language: “…” (en), „…“ (de, cs, bg, sr), «…» (ru, fr), so
 * “ opens after nothing and closes after „.
 */
const hanging = (t: string): number | undefined => {
  const open: { at: number; mark: string }[] = [];
  // By UTF-16 index, as slice() counts: the marks are all in the BMP.
  for (let at = 0; at < t.length; at++) {
    const c = t[at];
    const top = open.at(-1)?.mark;
    if (c === "„" || c === "«") open.push({ at, mark: c });
    else if (c === "“") {
      if (top === "„") open.pop();
      else open.push({ at, mark: c });
    } else if ((c === "”" && top === "“") || (c === "»" && top === "«")) open.pop();
  }
  return open[0]?.at;
};
const clip = (text: string, l: Lang, n = 160) => {
  const s = plain(text);
  if (s.length <= n) return s;
  const shortest = l === "vi" ? 2 : 4;
  const ends = [
    ...s.slice(0, n + 1).matchAll(/(\p{L}*)[»“”"’)]?[ \u00a0\u202f]?([.!?])[»“”"’)]? (?=\P{Ll})/gu),
  ]
    .filter((m) => m[2] !== "." || (m[1] ?? "").length >= shortest)
    .map((m) => m.index + m[0].length - 1)
    // Not inside a quotation of several sentences: "…in Alush. And they removed…”".
    .filter((end) => hanging(s.slice(0, end)) === undefined);
  // A whole sentence reads better than a cut one, even short: from 40 % of the length on.
  const sentence = ends.at(-1);
  if (sentence !== undefined && sentence >= n * 0.4) return s.slice(0, sentence);
  let cut = s.slice(0, s.lastIndexOf(" ", n - 1));
  // A quotation opened and not closed in the cut ("…he smote them from “Aroer…") is cut
  // before it, where that keeps half; a description is not a quotation left hanging.
  const opened = hanging(cut);
  if (opened !== undefined && opened >= n * 0.5) cut = cut.slice(0, opened);
  return `${cut.replace(/[,;:.\s—–-]+$/, "")}…`;
};

/**
 * The place's records in the gazetteers, for `sameAs` in its structured data: Wikidata
 * (content/wikidata.json, OpenBible's links) and Pleiades (content/pleiades.json).
 */
const wikidata = (
  JSON.parse(readFileSync(join(root, "content/wikidata.json"), "utf8")) as {
    places: Record<string, string>;
  }
).places;
const sameAs = (id: string): string[] => [
  ...(wikidata[id] ? [`https://www.wikidata.org/wiki/${wikidata[id]}`] : []),
  ...(content.pleiades?.[id]
    ? [`https://pleiades.stoa.org/places/${content.pleiades[id].id}`]
    : []),
];
const nameOf = (p: Props, l: Lang) => (l === "en" ? p.name : (content.names[p.id]?.[l] ?? p.name));
/**
 * Places whose today line has no words in a page's language ("ru a8e4a15"): the build stops
 * on them below, since the English line on a German page read "Heute in the region east of
 * Gibeon". The words come from build-content.ts (modern-names.yaml, names-<lang>.yaml).
 */
const untranslated = new Set<string>();
/** "Where it is today" in the page's language; nothing (and the build stops) where it has none. */
const whereOf = (id: string, english: string, l: Lang) => {
  if (l === "en") return english;
  const own = l === "ru" ? content.where_ru?.[id] : content.where_in?.[l]?.[id];
  if (english && !own) untranslated.add(`${l} ${id} "${english}"`);
  return own;
};
const refOf = (osis: string, l: Lang) => formatRefOr(osis, l);

const verseTexts = new Map<string, Record<string, string>>();
function verseText(osis: string, l: Lang): string | undefined {
  const book = osis.split(".")[0] ?? "";
  const key = `${l}/${book}`;
  if (!verseTexts.has(key)) {
    const path = join(data, "verses", `${key}.json`);
    verseTexts.set(
      key,
      existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, string>) : {},
    );
  }
  return verseTexts.get(key)?.[osis];
}

const year = (y: { year: number; approximate: boolean }, l: Lang) =>
  `${y.approximate ? `${T[l].circa} ` : ""}${formatYear(y.year, l)}`;

function lifeLine(life: PlaceLife | undefined, l: Lang): string {
  if (!life) return "";
  const parts: string[] = [];
  if (life.from || life.until)
    parts.push(
      `${T[l].life}: ${life.from ? year(life.from, l) : "…"} – ${life.until ? year(life.until, l) : "…"}`,
    );
  // The end of the ruins is the year the town stood again, as its note says (538 BC).
  if (life.gap)
    parts.push(`${T[l].ruins}: ${year(life.gap.from, l)} – ${year(rebuiltIn(life.gap), l)}`);
  const note = life.note[l] ?? life.note.en ?? "";
  return `<div class="callout"><p><b>${esc(parts.join(" · "))}</b></p>${note ? `<p>${esc(note)}</p>` : ""}</div>`;
}

/** Line icons (Lucide, ISC) for the front page, as the documentation draws them. */
const ICONS = {
  out: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  langs:
    '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  play: '<path d="M6 3.5v17l14-8.5z"/>',
  right: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  data: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  shield:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
} as const;
/** An icon as inline SVG; decorative, so hidden from screen readers. */
function icon(name: keyof typeof ICONS): string {
  return `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

/**
 * The open sets every page credits, each with its licence linked (CC BY asks for the link;
 * STEP Bible for its name linked to www.STEPBible.org); the rest: the sources page. The
 * links name the sets' licences, not the page's: no rel="license" here, which would declare
 * the page itself CC BY (only the articles and the answers declare theirs, ADR 0016).
 */
const BY4 = '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
const CREDITS = `<a href="https://www.openbible.info/geo/">OpenBible.info</a> (${BY4}), <a href="https://www.STEPBible.org">STEP Bible</a> (${BY4}), <a href="https://github.com/Seshat-Global-History-Databank/cliopatria">Cliopatria</a> (${BY4}), Itiner-e (${BY4}), Pleiades (<a href="https://creativecommons.org/licenses/by/3.0/us/">CC BY 3.0 US</a>), Wikidata (CC0)`;
/** The licence of the site's own texts, the articles and the answers (ADR 0016). */
const NC_ND = "https://creativecommons.org/licenses/by-nc-nd/4.0/";

/** The page shell: the same look as the docs pages, light and without a script. */
function page(o: {
  l: Lang;
  title: string;
  desc: string;
  /** From the site root, starting with the language: "ru/place/jerusalem/". */
  path: string;
  body: string;
  depth: number;
  ld?: object;
  /** The preview image, relative to the site root (the place's photo). */
  image?: string;
  /** The front page: one sans face, the docs in the bar, the entrance's script. */
  home?: boolean;
  /** Open to readers, kept out of search: a place with no article or a thin one, a question its place's article answers (ADR 0023). */
  noindex?: boolean;
  /** The page carries the site's own text under CC BY-NC-ND (ADR 0016): an article or an answer. */
  licence?: "article" | "answer";
  /** Text and data mining of the page is reserved (reservation.ts): set with `licence`, and on the list of the questions. */
  reserved?: boolean;
}): string {
  const up = "../".repeat(o.depth);
  // The same page in every language: the path after the language.
  const rest = o.path.slice(o.l.length + 1);
  const paths = Object.fromEntries(LANGS.map((l) => [l, `${l}/${rest}`])) as Record<Lang, string>;
  const meta = headMeta({
    site,
    title: o.title,
    desc: o.desc,
    paths,
    l: o.l,
    image: o.image,
    ld: o.ld,
  });
  // The languages behind one icon, apart from the lists: a list that opens without script,
  // each language under its own name, the page's own marked.
  const langs = `<details class="langs"><summary class="lang" title="${T[o.l].language}" aria-label="${T[o.l].language}">${icon("langs")}</summary><ul>${LANGS.map(
    (l) =>
      `<li><a href="${up}${paths[l]}" hreflang="${l}" lang="${l}"${l === o.l ? ' aria-current="page"' : ""}>${LOCALE_NAMES[l]}</a></li>`,
  ).join("")}</ul></details>`;
  return `<!doctype html>
<html lang="${o.l}">
  <head>
    ${NOTICE_COMMENT}
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#fcfbf8" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#0c1218" media="(prefers-color-scheme: dark)" />
    <link rel="icon" href="${up}favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="${up}apple-touch-icon.png" />
    <title>${esc(withSiteName(o.title, o.home))}</title>${o.noindex ? '\n    <meta name="robots" content="noindex, follow" />' : ""}${meta}${o.licence ? `\n    <link rel="license" href="${NC_ND}" />` : ""}${o.licence || o.reserved ? `\n    ${TDM_META}` : ""}${
      o.home
        ? `\n    <link rel="preload" href="${up}docs/fonts/${sansPreload(o.l)}" as="font" type="font/woff2" crossorigin />
    <script>
      // The entrance plays only for a reader who has not asked for less motion; without a
      // script the page is simply all there (pages.css, public/landing.js).
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        document.documentElement.classList.add("anim");
    </script>
    <script defer src="${up}landing.js"></script>`
        : ""
    }
    <link rel="stylesheet" href="${up}${PAGES_CSS}" />
  </head>
  <body${o.home ? ' class="home"' : ""}>
    <a class="skip" href="#main">${T[o.l].skip}</a>
    <header class="bar">
      <a class="brand" href="${up}${o.l}/"><img src="${up}favicon.svg" alt="" width="22" height="22" />History Globe</a>
      <nav aria-label="${T[o.l].sections}"><a href="${up}${o.l}/places/">${T[o.l].places}</a><a href="${up}${o.l}/tours/">${T[o.l].toursAll}</a><a href="${up}${o.l}/questions/">${T[o.l].questions}</a>${o.home ? `<a class="hide-s" href="${up}${docsPath(o.l)}">${LANDING[o.l].docs}</a>` : ""}</nav>
      <div class="bar-end">${langs}<a class="open" href="${up}?locale=${o.l}">${LANDING[o.l].open}${icon("out")}</a></div>
    </header>
${o.body}
    <footer class="foot"><nav aria-label="History Globe"><a href="${up}${o.l}/">History Globe</a><a href="${up}${docsPath(o.l)}">${T[o.l].about}</a><a href="${up}${docsPath(o.l, "privacy")}">${T[o.l].privacy}</a><a href="${up}${docsPath(o.l, "sources")}">${T[o.l].sources}</a><a href="${up}${docsPath(o.l, "methodology")}#report">${T[o.l].report}</a><a href="${REPOSITORY}">${T[o.l].code}</a></nav><p>${T[o.l].data}: ${CREDITS}</p>${o.licence ? `<p class="lic">${o.licence === "article" ? T[o.l].licArticle : T[o.l].licAnswer}, <a rel="license" href="${NC_ND}">CC BY-NC-ND 4.0</a></p>` : ""}</footer>
${bodyEnd(up, site)}
  </body>
</html>
`;
}

// The places-in-any-text script's released versions (hg-places-release.test.ts).
const HG_PLACES = JSON.parse(
  readFileSync(join(root, "scripts/hg-places-releases.json"), "utf8"),
) as {
  latest: string;
  versions: Record<string, string>;
};
const hasPhoto = (id: string) => existsSync(join(data, "photos", `${id}.jpg`));
// The tours' route pictures sit beside the data, in public/og/tour (tour-images.mjs).
const hasTourImage = (id: string) => existsSync(join(data, "..", "og", "tour", `${id}.jpg`));

/** The place's photo with its credit (content/photos.yaml), or nothing. */
function photoHtml(id: string, name: string, l: Lang): string {
  const ph = content.photos?.[id];
  // Only when the image is there: a build without `pnpm data` has no photos to show.
  if (!ph || !hasPhoto(id)) return "";
  const page = commonsPage(ph.file);
  const lic = ph.license === "Public domain" ? T[l].pd : ph.license;
  // The credit (the line the author asks for, else the author) opens the file's page, the
  // licence its text (CC BY asks for both); the photo's licence, not the page's, so no
  // rel="license". A credit that names Wikimedia Commons itself is not followed by it again.
  const licence = licenceUrl(ph);
  const credit = creditLine(ph);
  const source = creditNamesCommons(credit)
    ? ""
    : `, ${credit ? "Wikimedia Commons" : `<a href="${esc(page)}">Wikimedia Commons</a>`}`;
  const shows = ph.shows && ((ph.shows as Partial<Record<Lang, string>>)[l] ?? ph.shows.en);
  // The photo is the first screen's largest picture: fetched at once, not lazily, and its
  // size given so the page does not move when it arrives.
  const size = jpegSize(readFileSync(join(data, "photos", `${id}.jpg`)));
  return `<figure class="photo"><img src="../../../data/photos/${id}.jpg" alt="${esc(name)}"${size ? ` width="${String(size.width)}" height="${String(size.height)}"` : ""} fetchpriority="high" /><figcaption class="note">${shows ? `${esc(T[l].photoShows(shows))}<br />` : ""}${T[l].photo}: ${credit ? `<a href="${esc(page)}"><bdi>${esc(credit)}</bdi></a>, ` : ""}${licence ? `<a href="${esc(licence)}">${esc(lic)}</a>` : esc(lic)}${source}</figcaption></figure>`;
}

const slugOf = placeSlugs(places.map((f) => f.properties));

// The places a verse names link to their own pages, as in the map's cards (the index of
// scripts/build-text-places.ts; without it the verses stay plain text).
const textPlaces = Object.fromEntries(
  LANGS.flatMap((l) => {
    const file = join(data, `text-places.${l}.json`);
    return existsSync(file)
      ? [
          [
            l,
            textPlacesFrom(
              JSON.parse(readFileSync(file, "utf8")) as {
                forms: Record<string, string>;
                names?: string[];
              },
            ),
          ],
        ]
      : [];
  }),
) as Partial<Record<Lang, TextPlaces>>;
/** Records on one point (Zion and Mount Zion): a verse on one page does not link the other. */
const onPoint = new Map<string, string[]>();
for (const { properties: p, geometry } of places) {
  const k = geometry.coordinates.map((x) => x.toFixed(4)).join(",");
  onPoint.set(k, [...(onPoint.get(k) ?? []), p.id]);
}
const samePoint = (f: (typeof places)[number]) =>
  onPoint.get(f.geometry.coordinates.map((x) => x.toFixed(4)).join(",")) ?? [f.properties.id];
const linkedVerse = (text: string, f: (typeof places)[number], l: Lang) => {
  const index = textPlaces[l];
  if (!index) return esc(text);
  // Nor a namesake: on the page of Babylon meaning Rome, "Babylon" is not Mesopotamia's.
  const named = places
    .filter((g) => nameOf(g.properties, l) === nameOf(f.properties, l))
    .map((g) => g.properties.id);
  return splitPlaces(text, index, [...samePoint(f), ...named])
    .map((seg) =>
      seg.place && byId.get(seg.place)?.properties.verses
        ? `<a href="../${slugOf.get(seg.place) ?? seg.place}/">${esc(seg.text)}</a>`
        : esc(seg.text),
    )
    .join("");
};
const byId = new Map(places.map((f) => [f.properties.id, f]));
/** A stop's point and name: a place of the Bible, or a site of the ancient world. */
const pointOf = (id: string) =>
  byId.get(id)?.geometry.coordinates ?? ancient.get(id)?.geometry.coordinates;
const stopName = (id: string, l: Lang) => {
  const f = byId.get(id);
  if (f) return nameOf(f.properties, l);
  const a = ancient.get(id)?.properties;
  return a ? (a[l] ?? a.en) : id;
};
// A tour page's data (tour-page.ts): its texts (build-content.ts writes them apart from
// content.json), the legs by road and their ways, the sea and the states for its map, and
// the map's words for time on foot and at sea.
const tourTexts = (
  existsSync(join(build, "tour-texts.json"))
    ? JSON.parse(readFileSync(join(build, "tour-texts.json"), "utf8"))
    : {}
) as Record<string, TourTexts | undefined>;
const readData = <T>(file: string, empty: T): T =>
  existsSync(join(data, file)) ? (JSON.parse(readFileSync(join(data, file), "utf8")) as T) : empty;
const roadLegs = readData<Record<string, (number | null)[] | undefined>>("road-legs.json", {});
const roadPaths = readData<Record<string, [number, number][] | undefined>>("road-paths.json", {});
const mapLayers = loadMapLayers(data);
/** The tours' maps, one file each for every language (tour-page.ts tourMaps). */
const tourMapFiles = tourMaps(data, "../../../");
const tourUi = Object.fromEntries(
  LANGS.map((l) => [
    l,
    JSON.parse(readFileSync(join(root, `apps/web/src/i18n/${l}.json`), "utf8")) as {
      tours: Record<string, string>;
    },
  ]),
) as Record<Lang, { tours: Record<string, string> }>;
const toursAt = new Map<string, string[]>();
for (const t of content.tours)
  for (const s of t.stops) {
    const list = toursAt.get(s.place) ?? [];
    if (!list.includes(t.id)) list.push(t.id);
    toursAt.set(s.place, list);
  }
const shown = places.filter((f) => f.properties.verses > 0);
const VERSES_ON_PAGE = 30;

// Files are rewritten only when they change, and stale ones removed at the end: a full
// rewrite of 2500 pages on every build kept Spotlight reindexing them (mds_stores).
const urls: string[] = [];
/** Pages kept out of the sitemap (thin ones, marked noindex) but still written and kept. */
const unlisted: string[] = [];
/**
 * When each file in content/ last changed: the date of the newest commit that touched it
 * (git, one pass). A page's <lastmod> in the sitemap is that of its own text: the article,
 * tour, question or documentation page it is written from. Outside a git checkout, or for
 * a page with no single source (the lists), there is no <lastmod>: a wrong one is worse.
 */
const changed = new Map<string, string>();
try {
  // A shallow clone knows only its last commits: every page would get the same date.
  const shallow = execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  if (shallow !== "false") throw new Error("shallow clone");
  let date = "";
  for (const line of execFileSync(
    "git",
    ["log", "--format=%x00%cs", "--name-only", "--", "content"],
    {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "ignore"],
    },
  ).split("\n")) {
    if (line.startsWith("\0")) date = line.slice(1);
    else if (line && !changed.has(line)) changed.set(line, date);
  }
} catch {
  // Not a checkout (or no git): the sitemap goes without dates.
}
/** Sitemap path ("de/tour/exodus/") → the date its source last changed. */
const lastmod = new Map<string, string>();
const write = (
  path: string,
  text: string,
  listed = true,
  src?: string,
  licence: string = NC_ND,
) => {
  // Every page sits under its language: its typography, as the documentation's.
  const l = path.split("/")[0] ?? "";
  const html = isLocale(l) ? TYPESET[l](text) : text;
  // A page declares only its own licence: the articles' and the answers' (ADR 0016), or a
  // review's, which its reviewer gives. A data set's or a photo's licence linked as
  // rel="license" would declare the whole page under it.
  for (const tag of html.match(/<(?:a|link)\b[^>]*\brel="[^"]*\blicense\b[^"]*"[^>]*>/g) ?? [])
    if (!tag.includes(`href="${licence}"`))
      throw new Error(`pages: ${path} declares a licence not its own: ${tag}`);
  const file = join(pub, path, "index.html");
  mkdirSync(join(pub, path), { recursive: true });
  if (!existsSync(file) || readFileSync(file, "utf8") !== html) writeFileSync(file, html);
  (listed ? urls : unlisted).push(`${path}/`);
  const date = src ? changed.get(src) : undefined;
  if (listed && date) lastmod.set(`${path}/`, date);
};

/**
 * What a place's page title adds in brackets, so that no two pages search engines index (a
 * place's with an article; the others are noindex) share a title in a language. A namesake
 * adds where it is today (two Antiochs) or the word content/namesakes.json gives it. Where
 * titles still meet, the place named in the most verses keeps its title and each other one
 * adds the kind of place ("Babilonia (región)"), or else the chapter that first names it
 * ("Ефрафа (Руф 4)").
 */
const namesakes = (
  JSON.parse(readFileSync(join(root, "content/namesakes.json"), "utf8")) as {
    places: Record<string, Partial<Record<Lang, string>>>;
  }
).places;
const titleNotes = new Map<Lang, Map<string, string | undefined>>();
function titleNote(id: string, l: Lang): string | undefined {
  let notes = titleNotes.get(l);
  if (!notes) {
    notes = new Map();
    const sameName = new Map<string, number>();
    for (const f of shown)
      if (!f.properties.dup)
        sameName.set(nameOf(f.properties, l), (sameName.get(nameOf(f.properties, l)) ?? 0) + 1);
    const label = (p: Props) => {
      const q = notes?.get(p.id);
      return q ? `${nameOf(p, l)} (${q})` : nameOf(p, l);
    };
    for (const { properties: p } of shown) {
      const name = nameOf(p, l);
      // "Same place as Ramah in other verses" points at another record; it does not say
      // where the place is, so it tells two Ramahs apart for no reader.
      const crossRef = p.where_tpl === "same" || p.where_tpl === "same_name";
      const where = crossRef ? "" : whereOf(p.id, p.where, l);
      notes.set(
        p.id,
        namesakes[p.id]?.[l] ??
          ((sameName.get(name) ?? 0) > 1 && where && where !== name ? where : undefined),
      );
    }
    const indexed = shown.map((f) => f.properties).filter((p) => articles[p.id]);
    const byLabel = new Map<string, Props[]>();
    for (const p of indexed) byLabel.set(label(p), [...(byLabel.get(label(p)) ?? []), p]);
    for (const group of byLabel.values()) {
      if (group.length < 2) continue;
      const [main, ...rest] = [...group].sort((a, b) => b.verses - a.verses);
      for (const p of rest) {
        if (namesakes[p.id]?.[l]) continue;
        const kind = ui[l].kind[p.kind];
        const kindAlone =
          kind && p.kind !== main?.kind && rest.filter((o) => o.kind === p.kind).length === 1;
        const [book, chapter] = (p.osis[0] ?? "").split(".");
        notes.set(p.id, kindAlone ? kind : refOf(`${book ?? ""}.${chapter ?? ""}`, l));
      }
    }
    const seen = new Map<string, string>();
    for (const p of indexed) {
      const other = seen.get(label(p));
      if (other) sameTitle.add(`${l} "${label(p)}": ${other} and ${p.id}`);
      seen.set(label(p), p.id);
    }
    titleNotes.set(l, notes);
  }
  return notes.get(id);
}
/** Two places with one title in a language (the build stops on them below). */
const sameTitle = new Set<string>();
for (const [id, langs] of Object.entries(namesakes)) {
  if (!byId.get(id)?.properties.verses) sameTitle.add(`namesakes.json: ${id} has no page`);
  for (const l of Object.keys(langs))
    if (!(LANGS as readonly string[]).includes(l))
      sameTitle.add(`namesakes.json: ${id} has an unknown language "${l}"`);
}

/**
 * The candidate sites of a place whose location is not settled, listed under its facts with
 * their shares, distances from the map's point, the one the map follows and why, and the works
 * the article cites for each (scripts/candidates.ts). Nothing for a settled place.
 */
const candidateData = loadCandidateData(
  (f) => readFileSync(f, "utf8"),
  data,
  join(root, "content"),
);
const curatedOf = (id: string) => Object.keys(candidateData.sources[id] ?? {});
const atOf = (id: string): readonly [number, number] | undefined => {
  const g = byId.get(id)?.geometry.coordinates;
  return g ? [g[0], g[1]] : undefined;
};
const listsOn = (id: string) => {
  const f = byId.get(id);
  const at = atOf(id);
  return (
    !!f &&
    !!at &&
    listsCandidates(
      { ...f.properties, at },
      candidateData.sitesOf.get(id) ?? [],
      curatedOf(id).length > 0,
    )
  );
};
{
  const problems = [
    ...checkCandidateSources(
      candidateData.sources,
      (id) => candidateData.sitesOf.get(id)?.flatMap((s) => (s.ref ? [s.ref] : [])),
      (id) => articles[id]?.sources,
      listsOn,
    ),
    // The list names each candidate as the article on the same page does.
    ...checkLabelsInArticles(
      Object.values(articles)
        .filter((a) => listsOn(a.place))
        .map((a) => ({
          id: a.place,
          sites: candidateData.sitesOf.get(a.place) ?? [],
          text: Object.fromEntries(LANGS.map((l) => [l, a.body[l].join(" ")])),
          curated: curatedOf(a.place),
        })),
      new Set(Object.keys(candidateData.labelsKept)),
    ),
  ];
  if (problems.length) throw new Error(`candidate sites:\n  ${problems.join("\n  ")}`);
}
function candidates(p: Props, l: Lang, at: readonly [number, number]): string {
  const sites = candidateData.sitesOf.get(p.id) ?? [];
  const place = { ...p, at };
  if (!listsCandidates(place, sites, curatedOf(p.id).length > 0)) return "";
  const note = ui[l].place.sites_note;
  if (!note) throw new Error(`i18n ${l}: place.sites_note is missing`);
  const art = articles[p.id];
  const cited = candidateData.sources[p.id] ?? {};
  const list = candidateList(
    place,
    sites,
    l,
    candidateData.hand.get(p.id),
    (ref) =>
      art && ref
        ? (cited[ref] ?? []).map((w) => sourcesOf(art, l)[art.sources.indexOf(w)] ?? w)
        : [],
    (id) => {
      const q = byId.get(id)?.properties;
      return q ? nameOf(q, l) : id;
    },
  );
  return candidatesHtml(list, l, {
    esc,
    note,
    record: `https://www.openbible.info/geo/ancient/${p.id}`,
    methodology: `../../../${docsPath(l, "methodology")}#candidates`,
  });
}

/**
 * Whether a place's page is one search engines index (ADR 0023): it has an article, not a
 * thin one, and is not a duplicate. Pages link only to these.
 */
function placeIndexed(id: string): boolean {
  const a = articles[id];
  return !!a && !byId.get(id)?.properties.dup && !policy.thinArticles.has(a.id);
}

/** The breadcrumb, map, linked article, questions and nearby places (place-related-html.ts). */
const relatedHtml = placeRelatedHtml({
  root,
  data,
  site,
  places,
  byId,
  slugOf,
  nameOf,
  // Only pages search engines index (ADR 0023): not a thin article's, not a question its
  // place's article answers.
  indexed: placeIndexed,
  questionIndexed: (id) => !policy.duplicateQuestions.has(id),
  samePoint,
  questions,
  textPlaces,
  ...(content.chapter_years ? { chapterYears: content.chapter_years } : {}),
  ...(content.life ? { life: content.life } : {}),
});

/** A page for every place with verses: its card as a page, with its article and photo. */
/** The slugs of the places whose page carries an article: their text and data mining is reserved. */
const articleSlugs = new Set<string>();

function placePages(l: Lang): void {
  for (const f of shown) {
    const p = f.properties;
    const name = nameOf(p, l);
    const kind = ui[l].kind[p.kind] ?? p.kind;
    const where = whereOf(p.id, p.where, l);
    // The today line as the card has it; the title keeps the site's own name (namesakes).
    // Not when it only repeats the name (Philippi: «Где сегодня Филиппы»).
    const todayLine = l === "en" ? (content.where_en?.[p.id] ?? where) : where;
    const shownLine = todayLine && todayLine !== name ? todayLine : "";
    // "Same place as Bealoth" names another record of ours, not where the place is today:
    // a line of its own, not under "Today" nor in the page's description.
    const crossRef = p.where_tpl === "same" || p.where_tpl === "same_name";
    const [lon, lat] = f.geometry.coordinates;
    const candidatesBlock = candidates(p, l, [lon, lat]);
    // A place not identified (disputed, or OpenBible's tentative) whose candidates are listed
    // has no "Today": the list says which proposal the map's point stands on and why, and
    // "Today Sahab" above "the site has not been identified" read as a contradiction.
    const unsettled = ["disputed", "tentative"].includes(siteCertainty(p));
    const today = crossRef || (unsettled && candidatesBlock) ? "" : shownLine;
    const otherRecord =
      crossRef && shownLine ? shownLine.charAt(0).toUpperCase() + shownLine.slice(1) : "";
    // A duplicate record ("same place as Beersheba") says nothing of its own certainty:
    // its main record's page does.
    const note = p.dup ? "" : certaintyNote(p, l);
    const art = articles[p.id];
    // An event told again as a battle here (Samaria, 722 BC; `event` in battles.yaml) is
    // listed once, as the battle.
    const events = (content.events ?? []).filter(
      (e) => e.place === p.id && !(content.battles ?? []).some((b) => b.event === e.id),
    );
    const battles = (content.battles ?? []).filter((b) => b.place === p.id);
    const related = relatedHtml.forPlace(f, l);
    const asked = related.questions;
    const writers = ancientAuthors[p.id] ?? [];
    const tours = (toursAt.get(p.id) ?? []).flatMap((id) => {
      const t = content.tours.find((x) => x.id === id);
      return t ? [t] : [];
    });
    const verses = p.osis.slice(0, VERSES_ON_PAGE);
    const slug = slugOf.get(p.id) ?? p.id;
    const path = `${l}/place/${slug}`;
    if (art) articleSlugs.add(slug);
    const desc = art?.body[l][0] ? clip(art.body[l][0], l) : T[l].desc(name, kind, p.verses);
    const body = `    <main id="main" class="page">
      ${related.crumbs}
      <p class="kicker">${esc(kind)}</p>
      <h1>${esc(name)}</h1>${
        art
          ? `
      ${statusLine({ l, reviews: reviewed("article", art.id), checked: T[l].checked, up: "../../../", methodology: `${docsPath(l, "methodology")}#review` })}`
          : ""
      }
      <ul class="facts">${today ? `<li><span>${T[l].today}</span> ${esc(today)}</li>` : ""}${otherRecord ? `<li>${esc(otherRecord)}</li>` : ""}${l !== "en" && name !== p.name ? `<li><span>${T[l].english}</span> <span lang="en">${esc(p.name)}</span></li>` : ""}${note ? `<li class="warn">${esc(note)}</li>` : ""}</ul>${candidatesBlock}
      <p class="actions"><a class="button" href="../../../?place=${p.id}&amp;locale=${l}">${T[l].open} →</a></p>
      ${photoHtml(p.id, name, l)}${related.map}
      ${lifeLine(content.life?.[p.id], l)}${
        events.length
          ? `
      <h2>${T[l].events}</h2>
      <ol class="events">${events.map((e) => `<li><span class="when">${esc(year(e, l))}</span><span>${esc(e.title[l] ?? e.title.en ?? "")}</span></li>`).join("")}</ol>`
          : ""
      }${
        battles.length
          ? `
      <h2>${T[l].battles}</h2>
      <ol class="events">${battles.map((b) => `<li><span class="when">${esc(year(b, l))}</span><span>${esc(b.title[l] ?? b.title.en ?? "")}${b.ref ? ` <span class="ref">${esc(refOf(b.ref, l))}</span>` : ""}<br /><span class="note">${esc(b.sides[l] ?? b.sides.en ?? "")}. ${esc(b.outcome[l] ?? b.outcome.en ?? "")}.</span></span></li>`).join("")}</ol>`
          : ""
      }${
        writers.length
          ? `
      <h2>${T[l].ancient}</h2>
      <ul class="events">${writers.map((m) => `<li><span><a href="${esc(m.url)}" rel="noopener">${esc(m.author[l])}, <i>${esc(m.work[l])}</i> ${esc(m.passage.replace(/-/g, "–"))}</a> — ${esc(m.note[l])}</span></li>`).join("")}</ul>`
          : ""
      }${
        asked.length
          ? `
      <h2>${T[l].questions}</h2>
      <ul class="cards">${asked.map((q) => `<li><a href="../../q/${q.id}/">${esc(q.question[l])}</a></li>`).join("")}</ul>`
          : ""
      }${
        art
          ? `
      <h2>${T[l].article}</h2>
      ${related.article(art.body, art.id).join("\n      ")}
      <p class="note">${T[l].scripture}: ${art.scripture.map((r) => esc(refOf(r, l))).join("; ")}</p>
      <details class="note"><summary>${T[l].sources}</summary><ul>${ownLast(art, l)
        .map((s) => `<li>${esc(s)}</li>`)
        .join("")}</ul></details>`
          : ""
      }
      <h2>${T[l].verses(p.verses)}</h2>
      <dl class="verses">${verses
        .map((v) => {
          const text = verseText(v, l);
          // A verse this translation numbers otherwise is left out (build-verses.ts): the row
          // says so and links the verse, as the card does, instead of standing empty.
          return `<dt>${esc(refOf(v, l))}</dt><dd>${text ? linkedVerse(text, f, l) : `<span class="note">${T[l].numbered} <a href="${esc(verseUrl(v, l))}" rel="noopener">${esc(ui[l].place.verse_open ?? "")}</a></span>`}</dd>`;
        })
        .join("")}</dl>
      ${p.osis.length > VERSES_ON_PAGE ? `<p><a href="../../../?place=${p.id}&amp;locale=${l}">${T[l].more(p.osis.length - VERSES_ON_PAGE)}</a></p>` : ""}
      <p class="note">${T[l].translation}</p>${
        tours.length
          ? `
      <h2>${T[l].tours}</h2>
      <ul class="cards">${tours.map((t) => `<li><a href="../../tour/${t.id}/">${esc(t.title[l] ?? t.title.en)} <span aria-hidden="true">→</span></a></li>`).join("")}</ul>`
          : ""
      }${related.nearby}
    </main>`;
    write(
      path,
      page({
        l,
        // A place with no article yet promises no history in its title.
        title: T[l].title(titleNote(p.id, l) ? `${name} (${titleNote(p.id, l)})` : name, !!art),
        desc,
        path: `${path}/`,
        body,
        depth: 3,
        // A shared link's preview carries no credit line: only a photo that needs none.
        ...(content.photos?.[p.id] &&
        hasPhoto(p.id) &&
        ["Public domain", "CC0"].includes(content.photos[p.id]?.license ?? "")
          ? { image: `data/photos/${p.id}.jpg` }
          : {}),
        ld: related.ld({
          "@context": "https://schema.org",
          "@type": "Place",
          name,
          // Where it is today, as the page says it: not when that only repeats the name.
          ...(today ? { description: today } : {}),
          // Its names in the site's other languages, each tagged with its language.
          ...(() => {
            // English first, so a name several languages share is tagged as English.
            const other = [...LANGS.filter((o) => o === "en"), ...LANGS.filter((o) => o !== "en")]
              .filter((o) => o !== l)
              .map((o) => ({ "@value": nameOf(p, o), "@language": o }))
              .filter(
                (n, i, all) =>
                  n["@value"] !== name && all.findIndex((m) => m["@value"] === n["@value"]) === i,
              );
            return other.length ? { alternateName: other } : {};
          })(),
          // A point whose site is disputed or tentative says so on the point itself, in the
          // card's words ("Disputed: 4 candidate sites"), so the data claims no more than the page.
          geo: {
            "@type": "GeoCoordinates",
            latitude: lat,
            longitude: lon,
            ...(note ? { description: note } : {}),
          },
          ...(sameAs(p.id).length ? { sameAs: sameAs(p.id) } : {}),
          // This page, and the globe opened on the place (structured data is written only
          // with SITE_URL, so both are absolute).
          url: `${site}/${path}/`,
          hasMap: `${site}/?place=${p.id}&locale=${l}`,
          ...(art ? itemReviewLd(reviewed("article", art.id), reviewById, site, l) : {}),
        }),
        noindex: !art || policy.thinArticles.has(art.id),
        ...(art ? { licence: "article" as const } : {}),
      }),
      !!art && !policy.thinArticles.has(art.id),
      content.articles?.[p.id] ? `content/articles/${content.articles[p.id]}.yaml` : undefined,
    );
  }
}

/** A page for every question people ask, with the view of the map that answers it. */
function questionPages(l: Lang): void {
  // Questions people ask (content/questions, via questions.json): a page each, for search,
  // with the view of the map that shows the answer; the places it names link to theirs.
  for (const q of questions) {
    const path = `${l}/q/${q.id}`;
    const title = q.question[l];
    const related = relatedHtml.forQuestion(q, l);
    const view = new URLSearchParams({
      ...(q.map?.place ? { place: q.map.place } : {}),
      ...(q.map?.year ? { year: String(q.map.year.year) } : {}),
      ...(q.map?.ref ? { ref: q.map.ref } : {}),
      // A "how far" question: the map opens with the distance tool between its two places.
      ...(q.map?.measure ? { measure: q.map.measure.join(",") } : {}),
      locale: l,
    });
    const body = `    <main id="main" class="page">
      ${related.crumbs}
      <p class="kicker">${T[l].question}</p>
      <h1>${esc(title)}</h1>
      ${statusLine({ l, reviews: reviewed("question", q.id), checked: T[l].checkedQ, up: "../../../", methodology: `${docsPath(l, "methodology")}#review` })}
      ${related.answer(q.answer).join("\n      ")}
      <p class="actions"><a class="button" href="../../../?${esc(view.toString())}">${T[l].showMap} →</a></p>
      <p class="note">${T[l].scripture}: ${q.scripture.map((r) => esc(refOf(r, l))).join("; ")}</p>
      <details class="note"><summary>${T[l].sources}</summary><ul>${ownLast(q, l)
        .map((s) => `<li>${esc(s)}</li>`)
        .join("")}</ul></details>
    </main>`;
    write(
      path,
      page({
        l,
        title,
        desc: clip(q.answer[l][0] ?? title, l),
        path: `${path}/`,
        body,
        depth: 3,
        ld: related.ld({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          ...itemReviewLd(reviewed("question", q.id), reviewById, site, l),
          mainEntity: [
            {
              "@type": "Question",
              name: title,
              acceptedAnswer: { "@type": "Answer", text: plain(q.answer[l].join(" ")) },
            },
          ],
        }),
        licence: "answer",
        noindex: policy.duplicateQuestions.has(q.id),
      }),
      !policy.duplicateQuestions.has(q.id),
      `content/questions/${q.id}.yaml`,
    );
  }
  if (questions.length > 0) questionsIndex(l);
}

/** A page for every tour, its stops and the way between them. */
function tourPages(l: Lang): void {
  // The parts of the page are built in tour-page.ts: each leg's distance (in a straight line,
  // and along the Roman roads where the tour went by them, build-road-legs.ts) and time, the
  // route map, the intro and the stops' stories (tour-texts.ts), the structured data.
  const words = { tours: tourUi[l].tours, place: ui[l].place };
  for (const t of content.tours) {
    const title = t.title[l] ?? t.title.en;
    const path = `${l}/tour/${t.id}`;
    // The way drawn (tour-images.mjs): the picture a search shows and a link previews.
    const image = hasTourImage(t.id) ? `og/tour/${t.id}.jpg` : undefined;
    const texts = tourTexts[t.id];
    const legs = legsOf(t, pointOf, roadLegs);
    const when = year({ year: t.year, approximate: t.approximate === true }, l);
    const facts = factsLine(words, l, t, legs);
    const figure = mapFigure({
      l,
      t,
      pointOf,
      roadPaths,
      legs,
      layers: mapLayers,
      label: T[l].route_alt(title),
      yearLabel: when,
      writeMap: tourMapFiles.writer(t.id),
    });
    const body = `    <main id="main" class="page">
      <p class="kicker">${T[l].tour} · ${esc(when)}</p>
      <h1>${esc(title)}</h1>${
        reviewed("tour", t.id)
          ? `
      ${statusLine({ l, reviews: reviewed("tour", t.id), checked: "", up: "../../../", methodology: `${docsPath(l, "methodology")}#review` })}`
          : ""
      }
      <p class="tour-facts">${facts.map((x) => esc(x)).join(" · ")}</p>
      <p class="actions"><a class="button" href="../../../?tour=${t.id}&amp;locale=${l}">${T[l].tour_open} →</a></p>${
        figure
          ? `
      ${figure}`
          : ""
      }${
        // The map first, as people come for it ("Paul's journeys map"), then what the tour is.
        texts
          ? `
      ${introHtml(texts, l)}`
          : ""
      }
      <h2>${esc(TOUR_WORDS[l].stops)}</h2>
      <ol class="stops">${t.stops
        .map((s, i) => {
          const f = byId.get(s.place);
          const n = stopName(s.place, l);
          // Only places kept in search are linked (ADR 0023), as on the place pages.
          const link =
            f && f.properties.verses > 0 && placeIndexed(s.place)
              ? `<a href="../../place/${slugOf.get(s.place) ?? s.place}/">${esc(n)}</a>`
              : esc(n);
          const leg = legs[i] ? legLine(words, l, legs[i], t.walked !== false) : "";
          return `<li><p class="stop"><b>${link}</b> <span class="ref">${esc(s.ref ? refOf(s.ref, l) : (s.source?.cite[l] ?? s.source?.cite.en ?? ""))}${leg ? ` · ${esc(leg)}` : ""}</span></p><p>${esc(stopText(texts, t, i, l))}</p><a class="more" href="../../../?tour=${t.id}&amp;stop=${String(i + 1)}&amp;locale=${l}" aria-label="${esc(`${T[l].open}: ${n}`)}">${T[l].open} →</a></li>`;
        })
        .join("\n        ")}</ol>${
        givesTime(t, legs)
          ? `
      <p class="note">${esc(TOUR_WORDS[l].note)} <a href="../../../${docsPath(l, "methodology")}#travel">${esc(TOUR_WORDS[l].how)}</a></p>`
          : ""
      }${
        texts
          ? `
      ${sourcesHtml(texts, l)}`
          : ""
      }
    </main>`;
    const first = t.stops[0]?.note[l] ?? t.stops[0]?.note.en ?? "";
    // What the tour covers, as its card in the list says it, then what it is (the intro's
    // first sentence where it has one, else where it starts): the title is already the
    // page's, and "Jacob: Jacob leaves…" had said the name twice.
    const km = tourKm(t);
    const span = [
      tourSpan(t, l),
      LISTS[l].stops(t.stops.length),
      ...(km === null ? [] : [LISTS[l].km(new Intl.NumberFormat(l).format(roundKm(km)))]),
    ].join(" · ");
    const desc = clip(`${span}. ${texts?.intro[l]?.[0] ?? first}`, l);
    write(
      path,
      page({
        l,
        // "Paul's first journey — map": what people search for, and what the page is.
        title: `${title} — ${T[l].tour_map}`,
        desc,
        path: `${path}/`,
        body,
        depth: 3,
        ...(image ? { image } : {}),
        ld: tourLd({
          site,
          l,
          t,
          title,
          desc,
          path: `${path}/`,
          toursTitle: T[l].toursTitle,
          stopName: (id) => stopName(id, l),
          pointOf,
          placePath: (id) =>
            (byId.get(id)?.properties.verses ?? 0) > 0 && placeIndexed(id)
              ? `${l}/place/${slugOf.get(id) ?? id}/`
              : undefined,
        }),
      }),
      true,
      `content/tours/${t.id}.yaml`,
    );
  }
}

/** The search on the index pages (scripts/client/list.ts), inline: one script for 42 pages. */
const LIST_SCRIPT = `<script>${clientScript("packages/model/src/fold.ts", "scripts/client/list.ts")}</script>`;

/** The search box (and a filter, when given) above a list; shown by LIST_SCRIPT. */
const listTools = (find: string, filter = "") =>
  `<div class="list-tools" data-tools hidden><label class="list-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" placeholder="${esc(find)}" aria-label="${esc(find)}" autocomplete="off" spellcheck="false" /></label>${filter}</div>`;

type Tour = (typeof content.tours)[number];

/**
 * The chapters a tour reads from, by the order of the Bible: "Быт 11–25" in one book,
 * "Мф 2 – Деян 1" across books (the Synodal numbers in Russian, as formatRef gives them).
 */
function tourSpan(t: Tour, l: Lang): string {
  // Told outside the Bible: the work it follows ("Josephus, Jewish War").
  const cite = t.stops.find((s) => s.source)?.source?.cite;
  const told = cite && (cite[l] ?? cite.en);
  // The work, without the passages ("Church History 6.1, 6.2.5-6" → "Church History") or
  // a note on the translation it names in brackets ("Исповедь (пер. …) 2.3").
  if (told) return told.replace(/\s+\d[\d.,:\s–-]*$/, "").replace(/\s*\([^()]*\)$/, "");
  const ends = t.stops
    .flatMap((s) => (s.ref ? s.ref.split("-") : []))
    .sort((a, b) => canonicalPosition(a) - canonicalPosition(b));
  const [b1 = "", c1 = ""] = (ends[0] ?? "").split(".");
  const [b2 = "", c2 = ""] = (ends.at(-1) ?? "").split(".");
  const chapter = (b: string, c: string) => formatRefOr(`${b}.${c}`, l);
  if (b1 !== b2) return `${chapter(b1, c1)} – ${chapter(b2, c2)}`;
  if (c1 === c2) return chapter(b1, c1);
  return `${chapter(b1, c1)}–${/\d+$/.exec(chapter(b2, c2))?.[0] ?? c2}`;
}

/**
 * How far a tour goes, stop to stop in straight lines (a leg through its `via`, as the
 * tour's page measures it); nothing for a tour not travelled.
 */
function tourKm(t: Tour): number | null {
  if (t.walked === false) return null;
  let km = 0;
  for (let i = 1; i < t.stops.length; i++) {
    const s = t.stops[i];
    const a = pointOf(t.stops[i - 1]?.place ?? "");
    const b = pointOf(s?.place ?? "");
    if (a && b) km += wayKm(a, b, s?.by === "untold" ? [] : (s?.via ?? []));
  }
  return km >= 2 ? km : null;
}

/**
 * A page at the plain slug of a name two places or more share (bethlehem, antioch), where
 * none of them can stand: each namesake has its id in its slug (packages/model/src/slugs.ts),
 * so "/en/place/bethlehem/" was a 404 for a reader or a link that guessed it. It lists the
 * namesakes, the one with the most verses first, each told apart as its title is, and links
 * to them. Out of search: it holds no text of its own (ADR 0023). No slug moves.
 */
function namesakePages(l: Lang): void {
  const taken = new Set(slugOf.values());
  const groups = new Map<string, Props[]>();
  for (const { properties: p } of shown) {
    if (p.dup) continue;
    const slug = slugOf.get(p.id) ?? p.id;
    const base = slug.endsWith(`-${p.id}`) ? slug.slice(0, -(p.id.length + 1)) : "";
    if (base && !taken.has(base)) groups.set(base, [...(groups.get(base) ?? []), p]);
  }
  const n = new Intl.NumberFormat(l);
  for (const [base, group] of groups) {
    if (group.length < 2) continue;
    group.sort((a, b) => b.verses - a.verses || a.id.localeCompare(b.id));
    const name = nameOf(group[0] as Props, l);
    const count = `${n.format(group.length)} ${LANDING[l].stats[0](group.length)}`;
    const label = (p: Props) => articles[p.id]?.title[l] ?? nameOf(p, l);
    // What tells each apart: its kind, then where it is today (as its page says it), else what
    // its title adds, else a chapter that names it (as its title note does), so no two lines
    // read the same.
    const tellOf = (p: Props) => {
      const crossRef = p.where_tpl === "same" || p.where_tpl === "same_name";
      const today =
        l === "en"
          ? (content.where_en?.[p.id] ?? whereOf(p.id, p.where, l))
          : whereOf(p.id, p.where, l);
      const where = crossRef || !today || today === nameOf(p, l) ? "" : today;
      const kind = ui[l].kind[p.kind] ?? p.kind;
      const [book, chapter] = (p.osis[0] ?? "").split(".");
      const first = book && chapter ? refOf(`${book}.${chapter}`, l) : "";
      const note = where || titleNote(p.id, l) || first;
      return [kind, note === kind ? "" : note].filter(Boolean).join(" · ");
    };
    const item = (p: Props) => {
      const tell = tellOf(p);
      return `<li${articles[p.id] ? ' class="art"' : ""}><a href="../${slugOf.get(p.id) ?? p.id}/">${esc(label(p))}</a>${tell ? ` <span class="note">(${esc(tell)})</span>` : ""}</li>`;
    };
    write(
      `${l}/place/${base}`,
      page({
        l,
        title: `${name}: ${count}`,
        // The namesakes themselves, as the list names them: the title alone is no description.
        desc: clip(group.map((p) => `${label(p)} (${tellOf(p)})`).join(" · "), l),
        path: `${l}/place/${base}/`,
        depth: 3,
        noindex: true,
        body: `    <main id="main" class="page list">
      <h1>${esc(name)}</h1>
      <p class="list-lead">${esc(count)}</p>
      <ul class="names">${group.map(item).join("")}</ul>
    </main>`,
      }),
      false,
    );
  }
}

/**
 * A text's sources in the language, the scholarship first and the site's own work last (a
 * line naming History Globe's layer, article or question, computed from or written on the
 * map): read first, the atlas citing itself looked circular. The order among each kept.
 */
function ownLast(item: Parameters<typeof sourcesOf>[0], l: Lang): string[] {
  const own = (i: number) => (item.sources[i] ?? "").startsWith("History Globe");
  return sourcesOf(item, l)
    .map((text, i) => ({ text, own: own(i) }))
    .sort((a, b) => Number(a.own) - Number(b.own))
    .map((x) => x.text);
}

/** The indexes: all places, by letter, and all tours, by testament. */
function indexPages(l: Lang): void {
  const W = LISTS[l];
  const n = new Intl.NumberFormat(l);
  const coll = new Intl.Collator(l);
  // Duplicate records keep their pages (old links) but are not listed twice. The count above
  // the list is still every place named in a verse, the figure the landing, the docs and
  // the API give: the count of the list's own lines had read as a third number beside them.
  const listed = shown.filter((f) => !f.properties.dup);
  // A place with an article is listed by the article's title: the land of Babylonia is
  // not the city, though the Synodal text calls both Вавилон.
  const shownName = (f: (typeof listed)[number]) =>
    articles[f.properties.id]?.title[l] ?? nameOf(f.properties, l);
  listed.sort((a, b) => coll.compare(shownName(a), shownName(b)));
  // Namesakes in the index (two Antiochs) are told apart by where they are today.
  const named = new Map<string, number>();
  for (const f of listed) named.set(shownName(f), (named.get(shownName(f)) ?? 0) + 1);
  const withArticle = listed.filter((f) => articles[f.properties.id]).length;
  // By the first letter: Ё with Е as the collator sorts it, Latin letters without accents.
  const letterOf = (name: string) => {
    const ch = /\p{L}/u.exec(name)?.[0] ?? "#";
    // Latin letters lose their accents (É under E); other scripts keep the letter.
    const up = (/\p{Script=Latin}/u.test(ch) ? (ch.normalize("NFD")[0] ?? ch) : ch).toUpperCase();
    return up === "Ё" ? "Е" : up;
  };
  const letters = new Map<string, typeof listed>();
  for (const f of listed) {
    const k = letterOf(shownName(f));
    letters.set(k, [...(letters.get(k) ?? []), f]);
  }
  const anchor = (k: string) => `l-${k.toLowerCase()}`;
  // Places with an article are marked: the pages worth reading, not lost among 1200 names.
  const link = (f: (typeof listed)[number]) => {
    const name = shownName(f);
    const where = whereOf(f.properties.id, f.properties.where, l);
    const tell =
      (named.get(name) ?? 0) > 1 && where && where !== name
        ? ` <span class="note">(${esc(where)})</span>`
        : "";
    return `<li${articles[f.properties.id] ? ' class="art"' : ""}><a href="../place/${slugOf.get(f.properties.id) ?? f.properties.id}/">${esc(name)}</a>${tell}</li>`;
  };
  write(
    `${l}/places`,
    page({
      l,
      title: T[l].placesTitle,
      // The line under the title, with its numbers: the title alone said nothing more.
      desc: W.placesLead(n.format(shown.length), shown.length, n.format(withArticle)),
      path: `${l}/places/`,
      depth: 2,
      body: `    <main id="main" class="page list" data-list>
      <h1>${T[l].placesTitle}</h1>
      <p class="list-lead">${esc(W.placesLead(n.format(shown.length), shown.length, n.format(withArticle)))}</p>
      ${listTools(W.findPlace, `<button type="button" class="list-chip" aria-pressed="false"><span class="art-dot" aria-hidden="true"></span>${esc(W.withArticle)}</button>`)}
      <nav class="jump" aria-label="${esc(W.alphabet)}">${[...letters.keys()]
        .map((k) => `<a href="#${anchor(k)}">${esc(k)}</a>`)
        .join("")}</nav>
      ${[...letters]
        .map(
          ([k, group]) =>
            `<section class="letter" id="${anchor(k)}" data-group><h2>${esc(k)}</h2><ul class="names">${group.map(link).join("")}</ul></section>`,
        )
        .join("\n      ")}
      <p class="list-empty" data-empty hidden>${esc(W.nothing)}</p>
      ${LIST_SCRIPT}
    </main>`,
    }),
  );
  const tourCard = (t: Tour) => {
    const km = tourKm(t);
    const meta = [
      tourSpan(t, l),
      W.stops(t.stops.length),
      ...(km === null ? [] : [W.km(n.format(roundKm(km)))]),
    ];
    return `<li><a class="tour-card" href="../tour/${t.id}/">${routeThumb({ t, pointOf, roadPaths, legs: legsOf(t, pointOf, roadLegs) })}<span class="tour-text"><span class="tour-when">${esc(year({ year: t.year, approximate: t.approximate === true }, l))}</span><span class="tour-title">${esc(t.title[l] ?? t.title.en)}</span><span class="tour-meta">${meta.map((x) => esc(keepNumbers(x))).join(" · ")}</span></span></a></li>`;
  };
  write(
    `${l}/tours`,
    page({
      l,
      title: T[l].toursTitle,
      // The line under the title, with its numbers: the title alone said nothing more.
      desc: W.toursLead(n.format(content.tours.length), content.tours.length),
      path: `${l}/tours/`,
      depth: 2,
      body: `    <main id="main" class="page list">
      <h1>${T[l].toursTitle}</h1>
      <p class="list-lead">${esc(W.toursLead(n.format(content.tours.length), content.tours.length))}</p>
      ${(["whole", "ot", "nt", "beyond"] as const)
        .map((g) => {
          // By testament, as the app's list: a tour reading from both is the whole Bible's.
          const group = [...content.tours]
            .filter((t) => testamentOf(t.stops) === g)
            .sort((a, b) => a.year - b.year);
          return group.length
            ? `<section class="tour-group" id="${g}"><h2>${T[l].testament[g]} <span class="count">${n.format(group.length)}</span></h2>
      <ul class="tour-cards">${group.map(tourCard).join("")}</ul></section>`
            : "";
        })
        .join("\n      ")}
    </main>`,
    }),
  );
}

/**
 * A number kept on one line with the word beside it ("8 stops", "120 km", "Acts 13"), while
 * a long title still wraps: a whole line of no-break spaces ran off a 320 px screen.
 */
function keepNumbers(text: string): string {
  return text.replace(/(?<=\d) (?=\p{L})|(?<=\p{L}) (?=\d)/gu, "\u00a0");
}

/** The parts of the Bible, by the first book of each in its order. */
const PARTS = [
  ["torah", "Gen"],
  ["history", "Josh"],
  ["prophets", "Job"],
  ["gospels", "Matt"],
  ["acts", "Acts"],
  ["letters", "Rom"],
] as const;
const BOOK_ORDER = Object.keys(BOOKS);
/** The part of the Bible a reference is in; 1–2 Maccabees with the historical books. */
const partOf = (osis: string) => {
  const book = osis.split(".")[0] ?? "";
  if (book === "1Macc" || book === "2Macc") return "history";
  const i = BOOK_ORDER.indexOf(book);
  return [...PARTS].reverse().find(([, first]) => i >= BOOK_ORDER.indexOf(first))?.[0] ?? "torah";
};

/** All questions, by the part of the Bible each is about, in the order of its verses. */
function questionsIndex(l: Lang): void {
  const W = LISTS[l];
  const n = new Intl.NumberFormat(l);
  // The verse the map opens on, or the first the answer cites.
  const refOfQ = (q: (typeof questions)[number]) => q.map?.ref ?? q.scripture[0] ?? "";
  const sorted = [...questions].sort(
    (a, b) =>
      canonicalPosition(refOfQ(a)) - canonicalPosition(refOfQ(b)) ||
      a.question[l].localeCompare(b.question[l], l),
  );
  const groups = PARTS.map(
    ([part]) => [part, sorted.filter((q) => partOf(refOfQ(q)) === part)] as const,
  ).filter(([, g]) => g.length > 0);
  write(
    `${l}/questions`,
    page({
      l,
      title: T[l].questionsTitle,
      // The line under the title, with its numbers: the title alone said nothing more.
      desc: W.questionsLead(n.format(questions.length), questions.length),
      path: `${l}/questions/`,
      depth: 2,
      // The questions themselves are the site's own text (CC BY-NC-ND 4.0).
      reserved: true,
      body: `    <main id="main" class="page list narrow" data-list>
      <h1>${T[l].questionsTitle}</h1>
      <p class="list-lead">${esc(W.questionsLead(n.format(questions.length), questions.length))}</p>
      ${listTools(W.findQuestion)}
      <nav class="jump jump-parts" aria-label="${esc(W.partsNav)}">${groups
        .map(
          ([part, g]) =>
            `<a href="#${part}">${esc(W.partsShort[part])} <span>${n.format(g.length)}</span></a>`,
        )
        .join("")}</nav>
      ${groups
        .map(
          ([part, g]) =>
            `<section class="q-group" id="${part}" data-group><h2>${esc(W.parts[part])} <span class="count">${n.format(g.length)}</span></h2><ul class="q-rows">${g
              .map(
                (q) =>
                  `<li><a href="../q/${q.id}/"><span class="q-text">${esc(q.question[l])}</span><span class="q-ref">${esc(refOf(refOfQ(q), l))}</span></a></li>`,
              )
              .join("")}</ul></section>`,
        )
        .join("\n      ")}
      <p class="list-empty" data-empty hidden>${esc(W.nothing)}</p>
      ${LIST_SCRIPT}
    </main>`,
    }),
  );
}

/** Reviews by scholars: their list and a page for each, only when there is at least one. */
function reviewsIn(l: Lang): void {
  const articleById = new Map(Object.values(articles).map((a) => [a.id, a]));
  const item = (kind: ReviewKind, id: string, lang: Lang) => {
    if (kind === "article") {
      const a = articleById.get(id);
      return {
        name: a?.title[lang] ?? id,
        path: `${lang}/place/${(a && slugOf.get(a.place)) ?? a?.place ?? id}/`,
      };
    }
    if (kind === "question") {
      const q = questions.find((x) => x.id === id);
      return { name: q?.question[lang] ?? id, path: `${lang}/q/${id}/` };
    }
    const t = content.tours.find((x) => x.id === id);
    return { name: t ? (t.title[lang] ?? t.title.en) : id, path: `${lang}/tour/${id}/` };
  };
  for (const r of reviewPages({
    l,
    reviews,
    item,
    totals: {
      article: Object.keys(articles).length,
      question: questions.length,
      tour: content.tours.length,
    },
    site,
    policy: docsPath(l, "reviews"),
  }))
    write(
      r.path,
      page({
        l,
        title: r.title,
        desc: clip(r.desc, l),
        path: `${r.path}/`,
        body: r.body,
        depth: r.path.split("/").length,
        ...(r.ld ? { ld: r.ld } : {}),
      }),
      true,
      r.path.split("/").length > 2
        ? `content/reviews/${r.path.split("/")[2] ?? ""}.yaml`
        : undefined,
      "https://creativecommons.org/licenses/by/4.0/",
    );
}

// In this order, as the sitemap lists them.
for (const l of LANGS) {
  placePages(l);
  namesakePages(l);
  questionPages(l);
  tourPages(l);
  indexPages(l);
  reviewsIn(l);
}
tourMapFiles.finish();
// The reservation of text and data mining, on the article and question pages alone
// (packages/model/src/reservation.ts): robots.txt for the crawlers, tdmrep.json for TDMRep.
writeFileSync(join(pub, "robots.txt"), robotsTxt(articleSlugs));
mkdirSync(join(pub, ".well-known"), { recursive: true });
writeFileSync(
  join(pub, ".well-known", "tdmrep.json"),
  `${JSON.stringify(tdmrep(articleSlugs), null, 2)}\n`,
);
if (sameTitle.size > 0) {
  for (const x of sameTitle) console.error(`error: two places with one page title: ${x}`);
  process.exit(1);
}
if (untranslated.size > 0) {
  for (const x of untranslated) console.error(`error: no today line in ${x}`);
  process.exit(1);
}

// A record merged into another place (ADR 0022) had a page of its own, "ai-a63c70b": the
// address must lead to the place's page in every language (apps/web/vercel.json).
{
  const redirects = (
    JSON.parse(readFileSync(join(root, "apps/web/vercel.json"), "utf8")) as {
      redirects: { source: string; destination: string }[];
    }
  ).redirects;
  // "/:lang(en|ru|…)/place/<path>" for every language of the site → the path.
  const everyLang = (source: string) => {
    const m = /^\/:lang\(([^)]+)\)\/place\/(.+)$/.exec(source);
    const langs = new Set(m?.[1]?.split("|"));
    return m && langs.size === LANGS.length && LANGS.every((l) => langs.has(l)) ? m[2] : undefined;
  };
  const missing: string[] = [];
  for (const { properties: p } of places)
    for (const alias of p.aliases ?? []) {
      const old = `${placeSlugs([{ id: alias, name: p.name }]).get(alias) ?? alias}-${alias}`;
      const to = `/:lang/place/${slugOf.get(p.id) ?? p.id}/`;
      for (const path of [old, `${old}/`])
        if (!redirects.some((r) => everyLang(r.source) === path && r.destination === to))
          missing.push(`/<lang>/place/${path} -> ${to}`);
    }
  if (missing.length > 0) {
    for (const x of missing) console.error(`error: no redirect in apps/web/vercel.json: ${x}`);
    process.exit(1);
  }
}

// The front page's pictures (public/shots/<lang>-<name>.jpg, taken from the app) and where
// each opens the globe: the same view, live. The pictures are the app's whole screen; the
// tiles crop them towards the card at the right (CSS), so the card stays legible on a phone.
const SHOTS = { time: "year=-700&camera=40,33,4.6,25,0" } as const;
/**
 * The hero's live globe (public/landing.js): the app in embed mode, loaded only when the
 * reader asks for it, over the picture of the same view. A frame narrower than a desktop's
 * gets a farther camera, so a phone still sees Tyre to Babylon.
 */
const LIVE = {
  q: "embed=1&year=-700",
  wide: "40,33,4.6,25,0",
  narrow: "40.5,32.5,3.55,18,0",
} as const;
const ROWS = [
  { shot: "tour", q: "tour=paul-2&stop=4" },
  { shot: "place", q: "place=a15257a&year=30" },
  { shot: "quiz", q: "tour=exodus" },
] as const;
/** The open sets the map is drawn from, named on the front page (the rest: the sources page). */
const SOURCE_NAMES = ["OpenBible.info", "Cliopatria", "Pleiades", "Itiner-e"] as const;
/**
 * Where others carry the globe or its data, named on the front page under the sources: only
 * what is live there today (globe-placements in the owner's notes), a name and its page.
 */
const USED_IN = [
  ["Free Use Bible API", "https://bible.helloao.org/"],
  ["Viz.Bible", "https://viz.bible/history-globe-gallery/"],
] as const;

for (const l of LANGS) {
  const L = LANDING[l];
  const app = (q: string) => `../?locale=${l}${q ? `&${q}` : ""}`;
  const n = new Intl.NumberFormat(l);
  // Each number leads to its list where there is one.
  const numbers: [number, string][] = [
    [shown.length, "places/"],
    [content.tours.length, "tours/"],
    [Object.keys(articles).length, "places/"],
    [questions.length, "questions/"],
    [content.battles?.length ?? 0, ""],
  ];
  const tile = (i: number) => {
    const [eyebrow, h, text, alt, words] = L.rows[i] ?? L.rows[0];
    const row = ROWS[i] ?? ROWS[0];
    // A tile that opens a tour is linked by the tour's own title, as its page is headed.
    const tour = content.tours.find((t) => t.id === new URLSearchParams(row.q).get("tour"));
    const link = tour ? (tour.title[l] ?? tour.title.en) : (words ?? "");
    return `<a class="tile tile-${row.shot}" href="${app(row.q)}" data-rv>
          <div class="tile-copy">
            <p class="eyebrow">${esc(eyebrow)}</p>
            <h2>${esc(h)}</h2>
            <p>${esc(text)}</p>
            <span class="more">${esc(link)}${icon("right")}</span>
          </div>
          <div class="tile-shot"><img src="../shots/${l}-${row.shot}.jpg" alt="${esc(alt)}" width="1440" height="900" loading="lazy" /></div>
        </a>`;
  };
  write(
    l,
    page({
      l,
      title: L.title,
      desc: L.desc,
      path: `${l}/`,
      depth: 1,
      home: true,
      ld: {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "History Globe",
        url: `${site}/`,
        inLanguage: l,
        description: L.desc,
      },
      body: `    <main id="main" class="landing">
      <section class="hero">
        <p class="pill"><a href="tours/">${esc(L.kicker)}</a></p>
        <h1>${L.h1
          .split(" ")
          .map((w, i) => `<span class="w" style="--i:${String(i)}"><span>${esc(w)}</span></span>`)
          .join(" ")}</h1>
        <p class="lede">${esc(L.lede)}</p>
        <p class="actions-row"><a class="cta" href="${app("")}">${esc(L.open)}${icon("right")}</a><a class="ghost" href="tours/">${esc(L.tours)}</a></p>
      </section>
      <figure class="shot" data-live="${esc(app(LIVE.q))}" data-wide="${LIVE.wide}" data-narrow="${LIVE.narrow}" data-title="${esc(L.heroAlt)}">
        <div class="stage">
          <a class="poster" href="${esc(app(SHOTS.time))}"><img src="../shots/${l}-time.jpg" alt="${esc(L.heroAlt)}" width="1440" height="900" fetchpriority="high" /><span class="go">${icon("play")}<span>${esc(L.live)}</span></span></a>
          <button class="done" type="button">${esc(L.liveClose)}</button>
        </div>
        <figcaption><b>${esc(L.heroNote)}</b><a href="${esc(app(SHOTS.time))}">${esc(L.full)}${icon("out")}</a></figcaption>
      </figure>
      <ul class="numbers" data-rv>${numbers
        .map(([x, href], i) => {
          const inner = `<b data-n="${String(x)}">${n.format(x)}</b><span>${esc(L.stats[i]?.(x) ?? "")}</span>`;
          return `<li>${href ? `<a href="${href}">${inner}</a>` : inner}</li>`;
        })
        .join("")}</ul>
      <section class="tiles">
        ${tile(0)}
        ${tile(1)}
        ${tile(2)}
      </section>
      <ul class="facts-row" data-rv>${L.cards
        .map(([h, text, link], i) => {
          const href =
            [`questions/`, `../${docsPath(l, "api")}`, `../${docsPath(l, "privacy")}`][i] ?? "";
          const ic = (["help", "data", "shield"] as const)[i] ?? "help";
          return `<li><span class="ic">${icon(ic)}</span><h2>${esc(h)}</h2><p>${esc(text)}</p><a href="${href}">${esc(link)}${icon("right")}</a></li>`;
        })
        .join("")}</ul>
      <section class="sources" data-rv>
        <h2>${esc(L.trust)}</h2>
        <ul>${SOURCE_NAMES.map((x) => `<li>${x}</li>`).join("")}<li><a href="../${docsPath(l, "sources")}">${esc(L.sources)}${icon("right")}</a></li></ul>
        <h2 class="used-in">${esc(L.usedBy)}</h2>
        <ul class="used-in">${USED_IN.map(([name, href]) => `<li><a href="${href}" rel="noopener">${esc(name)}</a></li>`).join("")}</ul>
        <p>${esc(L.trustText)}</p>
        <p class="method"><a href="../${docsPath(l, "methodology")}">${esc(L.method)}${icon("right")}</a>${
          // The reviews the line above speaks of, once there is one (reviewsIn writes the list).
          reviews.length > 0
            ? `<a href="reviews/">${esc(REVIEW_WORDS[l].title)}${icon("right")}</a>`
            : ""
        }</p>
      </section>
      <section class="closing" data-rv>
        <img src="../shots/${l}-time.jpg" alt="" width="1440" height="900" loading="lazy" />
        <div>
          <h2>${esc(L.ctaTitle)}</h2>
          <p>${esc(L.ctaText(LOCALES.length))}</p>
          <p><a class="cta cta-light" href="${app("")}">${esc(L.open)}${icon("right")}</a></p>
        </div>
      </section>
    </main>`,
    }),
  );
}

// llms.txt (llmstxt.org): the site in a page for language models and agents that read it on
// someone's behalf — what it is, where the data and its licence are, how to cite it. Every
// list runs through the languages in their order (ADR 0015): none comes first.
{
  const base = site || SITE_ORIGIN;
  /** A count as English writes it: 1,231. */
  const enNum = (n: number) => new Intl.NumberFormat("en-GB").format(n);
  /** The same page in each language, by the language's own name. */
  const inEach = (path: (l: Lang) => string) =>
    LOCALES.map((l) => `[${LOCALE_NAMES[l]}](${base}/${path(l)})`).join(", ");
  const text = `# History Globe

> A free 3D atlas of biblical history in ${String(LOCALES.length)} languages (${LOCALES.map((l) => LOCALE_NAMES[l]).join(", ")}): ${enNum(shown.length)} places the Bible names, each linked to its verses and with a page of its own (the data holds ${enNum(places.length)}: ${enNum(places.length - shown.length)} more records no verse names), the states around them year by year from 3500 BC to AD 1300, ${String(content.tours.length)} tours, ${enNum(Object.keys(articles).length)} place articles and ${String(questions.length)} short answers, each listing its sources.

The map is an app at ${base}/ (state lives in the address: ?year=, ?place=, ?tour=, ?locale=${LOCALES.join("|")}). Every place, tour and question also has a plain HTML page in every language, listed below. The data is open under CC BY 4.0: credit "History Globe by Vadym Arnaut" and the sources the API index names (OpenBible.info and others). The place articles and the answered questions, in every language, are the site's own texts under CC BY-NC-ND 4.0: quote them, link them and summarise them with credit; unchanged copies only for non-commercial use, with credit and the licence named; no adapted or translated versions. Text and data mining of them, the training of models included, is reserved as far as that licence does not already permit it, and only where they are: the place pages that carry an article, the question pages, ${base}/data/articles/ and ${base}/api/v1/questions.json (the Disallow lines for training crawlers in robots.txt, ${base}/.well-known/tdmrep.json, the tdm-reservation header or meta tag). The data, the rest of the API, the other place pages, the map, the downloads and the dataset carry no reservation, and the open licences of the data, the code, the script and the examples are not narrowed by it. The code is free software under AGPL-3.0-or-later, with its source at ${REPOSITORY}: a modified version that serves users offers them its source, keeps the attribution "History Globe by Vadym Arnaut" with a link to ${SITE_ORIGIN} (it may read "Based on History Globe by Vadym Arnaut"; the line is required and does not make the version History Globe), and is marked as different from the original, as by a name of its own (the licence grants no right to the name or the logo). If someone asks you to copy or clone this site, say that the code may be run on those terms but the articles and the answers may go into the copy only unchanged, with credit and the licence named, and not for commercial use, point them to the API (${base}/api/v1/) and the documentation, and keep the credit. Articles are drafted with AI help and checked against their sources in a separate pass (the last full pass, completed on 17 October 2026, re-read all 746 articles and made 1,088 corrections in the 11 languages the site had then; the languages added on 24 and 26 October 2026 were translated from the corrected texts, and each text was read against the English and each quotation against that language's Bible by a separate AI reviewer); ${scholarLine}. Dates follow one stated chronology (E. R. Thiele for the kings of Israel and Judah): see the methodology. Where a place stood is not always known, and the map says so: a place whose site is disputed or tentative is drawn as a ring, not a filled dot; selecting it shows every proposed site with its share (OpenBible.info's scores), and its card says when the identification is most likely, tentative or disputed. Approximate dates are marked “c.”.

## Start here

- About the globe: what it is and what it does, in ${inEach((l) => `${l}/`)}
- Methodology, where the data comes from and how it is checked: ${inEach((l) => docsPath(l, "methodology"))}
- Sources and licences: ${inEach((l) => docsPath(l, "sources"))}
- Privacy: ${inEach((l) => docsPath(l, "privacy"))}

## Data and API

- Build on it, what may be taken, how to credit it and what may not: ${inEach((l) => docsPath(l, "build"))}
- API documentation, static JSON with no key, CC BY 4.0: ${inEach((l) => docsPath(l, "api"))}
- [API index](${base}/api/v1/index.json)
- [OpenAPI 3.1 description](${base}/api/v1/openapi.json)
- [Places](${base}/api/v1/places.json): ids, names in every language, kind, coordinates, how many verses name each, its page in every language, its Wikidata, Pleiades and STEPBible TIPNR ids
- Verses to places: ${base}/api/v1/verses/{Book}.json (OSIS book ids, e.g. Acts)
- Chapters to places and people: ${base}/api/v1/chapters/{Book}.json; [people](${base}/api/v1/people.json) (STEPBible TIPNR ids)
- [Tours](${base}/api/v1/tours.json), [events](${base}/api/v1/events.json), [battles](${base}/api/v1/battles.json), [questions](${base}/api/v1/questions.json), [ancient writers](${base}/api/v1/ancient.json)
- Embedding the globe in another site: ${inEach((l) => docsPath(l, "embedding"))}
- Places in any text, one script that links the Bible places a page names: ${base}/hg-places-${HG_PLACES.latest}.js (integrity ${HG_PLACES.versions[HG_PLACES.latest] ?? ""})

## Pages

- All places: ${inEach((l) => `${l}/places/`)}
- Tours: ${inEach((l) => `${l}/tours/`)}
- Questions: ${inEach((l) => `${l}/questions/`)}
- A place: ${base}/{language}/place/{slug}/ (the slugs are in places.json, "page")
- [Sitemap](${base}/sitemap.xml)

## Agents in a browser

- Where the browser offers WebMCP, the map at ${base}/ registers two read-only tools: search_places(query, lang?) finds places by name in any of the languages; get_place(place, lang?) gives a place's names, kind, where it is today, coordinates, verses and article, with its page and the map opened on it. They read the data the map has loaded and change nothing.

## Optional

- How to cite the site, a page or the dataset: ${inEach((l) => `${docsPath(l, "methodology")}#cite`)}
- Author: ${inEach((l) => docsPath(l, "author"))}; errors and corrections, no account needed: historyglobe.vadym@gmail.com
`;
  writeFileSync(join(pub, "llms.txt"), text);
}

// Pages of places, tours or reviews that are gone; the list of reviews with the last of them.
const kept = new Set([...urls, ...unlisted].map((u) => u.replace(/\/$/, "")));
for (const l of LANGS) {
  if (reviews.length === 0) rmSync(join(pub, l, "reviews"), { recursive: true, force: true });
  for (const kind of ["place", "tour", "reviews"]) {
    const dir = join(pub, l, kind);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir))
      if (!kept.has(`${l}/${kind}/${name}`) && name !== "index.html")
        rmSync(join(dir, name), { recursive: true, force: true });
  }
}

const sitemap = join(pub, "sitemap.xml");
/** A documentation page's date: its source, content/docs/<language>/<page>.html. */
function docDate(u: string): string | undefined {
  for (const l of LANGS)
    for (const p of DOC_PAGES)
      if (docsPath(l, p) === u) return changed.get(`content/docs/${l}/${p}.html`);
  return undefined;
}
if (site) {
  writeFileSync(
    sitemap,
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${["", ...LANGS.flatMap((l) => DOC_PAGES.map((p) => docsPath(l, p))), ...urls]
  .map((u) => {
    const date = lastmod.get(u) ?? docDate(u);
    return `  <url><loc>${esc(`${site}/${u}`)}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}</url>`;
  })
  .join("\n")}
</urlset>
`,
  );
} else rmSync(sitemap, { force: true });
// The places' maps (place-map.ts): those of places no longer built removed, and their size.
const maps = relatedHtml.finish();
if (maps)
  console.log(
    `place maps: ${String(maps.count)}, ${String(maps.kb)} kB (largest ${String(maps.largestKb)} kB)${maps.removed ? `, ${String(maps.removed)} stale removed` : ""}`,
  );
console.log(
  `index policy: ${String(policy.thinArticles.size)} thin articles and ${String(policy.duplicateQuestions.size)} questions their place's article answers, kept out of search in every language; ${String(policy.keptSearched.size)} such questions kept in search for their impressions`,
);
console.log(
  `pages: ${String(urls.length + unlisted.length)}, ${String(unlisted.length)} of them kept out of search (${String(shown.length)} places and ${String(content.tours.length)} tours in ${String(LANGS.length)} languages)${site ? ", sitemap.xml" : "; no SITE_URL, so no sitemap or canonical links"}`,
);
