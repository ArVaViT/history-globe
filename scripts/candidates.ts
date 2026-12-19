// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * The candidate sites of a place whose location is not settled, as its static page lists
 * them (scripts/build-pages.ts): every candidate the data build ships (sites.geojson, the
 * best six of OpenBible's), with its share of OpenBible's assessment, its distance from the
 * map's point, the one the map's point stands on and why, and the works that argue for it
 * where the place's article cites them (content/candidate-sources.json). OpenBible's vote
 * count is not shown beside each: it counts assessments, not the share, and beside the share
 * read as a contradiction (Naur 8 % with 10 votes, Sahab 50 % with 6). It speaks only where
 * the map's choice rests on it (`reasonOf`).
 *
 * Which places: a disputed one; a tentative one (OpenBible's score under 600); or one where a
 * rival holds a tenth of the assessment or more (Cana: Kafr Kanna). Capernaum, Tell Hum 100
 * against Khirbet Minyeh 0, has none. A duplicate record has none: its main record's page does.
 */
import { candidateKm, shareText, siteCertainty } from "../packages/model/src/sites.ts";
import { distanceKm } from "../packages/model/src/distance.ts";
import type { SiteLocale } from "../packages/model/src/locales.ts";
import { CANDIDATE_WORDS } from "./candidate-words.ts";

/** A candidate as sites.geojson carries it. */
export interface Candidate {
  readonly label: string;
  readonly at: readonly [number, number];
  readonly share?: number | undefined;
  readonly share_fine?: number | undefined;
  readonly ref?: string | undefined;
  readonly tpl?: string | undefined;
  readonly map?: boolean | undefined;
  readonly votes?: number | undefined;
  readonly [label: `label_${string}`]: string | undefined;
}

export interface CandidatePlace {
  readonly id: string;
  readonly at: readonly [number, number];
  readonly disputed: boolean;
  readonly confidence?: number | undefined;
  readonly dup?: boolean | undefined;
}

/**
 * How the map's point was chosen (content/place-points.json), when by hand: one of OpenBible's
 * other candidates (`site`), or another record's point (`same_as`, followed to the end of its
 * chain: Bealoth → Baalath-beer → Ramah of the Negeb, so each says Ramah's point, not the next
 * record's, and no two records point at each other).
 */
export type HandChoice = { kind: "site" } | { kind: "same_as"; target: string } | undefined;

/** A rival at or above this share makes even a likely place list its candidates. */
export const RIVAL_SHARE = 10;

/**
 * For the wording "more of OpenBible's assessments name it": the votes of the map's candidate
 * must exceed the leader's by this factor (Ezion-geber's Tell el-Kheleifeh 28 to 15 does;
 * Hukkok's Yaquq 15 to 12 does not, and says the count is close).
 */
export const CLEAR_MARGIN = 1.5;

/** A candidate's share as compared: the decimal one where the build gives it. */
const shareOf = (s: Candidate | undefined) => s?.share_fine ?? s?.share ?? 0;

/**
 * Whether the place's page lists its candidates: a disputed or tentative place, one whose
 * rival holds a tenth (to the decimal near that line), or one whose article argues for its
 * candidates (`curated`: an entry in content/candidate-sources.json, so Mizpah's paragraph on
 * Nebi Samwil has its list beside it).
 */
export function listsCandidates(
  p: CandidatePlace,
  sites: readonly Candidate[],
  curated = false,
): boolean {
  if (p.dup || sites.length < 2) return false;
  if (curated) return true;
  const c = siteCertainty(p);
  if (c === "disputed" || c === "tentative") return true;
  const onMap = mapCandidate(p, sites);
  return sites.some((s) => s !== onMap && shareOf(s) >= RIVAL_SHARE);
}

/**
 * The candidate the map's point stands on: the one the data build marks (`map`), else the
 * first on the point. Undefined only for data built before the mark existed and off the point.
 */
export function mapCandidate(
  p: CandidatePlace,
  sites: readonly Candidate[],
): Candidate | undefined {
  return sites.find((s) => s.map) ?? sites.find((s) => s.at[0] === p.at[0] && s.at[1] === p.at[1]);
}

/** Why the map follows its candidate, as a key the words then say. */
export type Reason =
  | { kind: "lead" }
  | { kind: "first" }
  | { kind: "unrated" }
  | { kind: "same_as"; target: string }
  | { kind: "hand"; lead: Candidate }
  | { kind: "hand_close"; lead: Candidate };

/**
 * Why the map shows the candidate it shows. The largest share wins when it stands on the
 * map's point, as the candidate itself or as another on the same spot (Ramah of the Negeb:
 * "same place as Baalath-beer", 48 %, is Tel Ira). A choice by hand where the leader is
 * elsewhere says "more of OpenBible's assessments name it" only with a clear margin of votes
 * (CLEAR_MARGIN); with a close count it says so; votes are OpenBible's assessments of
 * sources, not sources, and no line claims more.
 */
export function reasonOf(
  sites: readonly Candidate[],
  onMap: Candidate | undefined,
  hand: HandChoice,
): Reason {
  if (hand?.kind === "same_as") return { kind: "same_as", target: hand.target };
  if (!sites.some((s) => s.share !== undefined)) return { kind: "unrated" };
  const top = Math.max(...sites.map(shareOf));
  const lead = sites.find((s) => shareOf(s) === top);
  const samePoint = (a: Candidate, b: Candidate) => distanceKm(a.at, b.at) < 0.05;
  if (onMap && lead && (lead === onMap || samePoint(lead, onMap))) return { kind: "lead" };
  if (
    hand?.kind === "site" &&
    onMap &&
    lead &&
    onMap.votes !== undefined &&
    lead.votes !== undefined
  ) {
    if (onMap.votes >= CLEAR_MARGIN * lead.votes) return { kind: "hand", lead };
    if (onMap.votes > lead.votes) return { kind: "hand_close", lead };
  }
  return { kind: "first" };
}

/** A candidate's name in the language, or the English one marked as such. */
export function labelOf(s: Candidate, l: SiteLocale): { text: string; english: boolean } {
  const own = l === "en" ? s.label : s[`label_${l}`];
  return own === undefined ? { text: s.label, english: true } : { text: own, english: false };
}

/** The distance of a candidate from the map's point, in words. */
export function distanceText(km: number, l: SiteLocale): string {
  const w = CANDIDATE_WORDS[l];
  const r = candidateKm(km);
  if (r === "same") return w.same;
  if (r === "under1") return w.under1;
  return w.km(new Intl.NumberFormat(l).format(r));
}

/** One row of the list, before it is written as HTML. */
export interface CandidateRow {
  readonly label: { text: string; english: boolean };
  /** The share without the per cent sign, or undefined where OpenBible rates none. */
  readonly share?: string | undefined;
  readonly onMap: boolean;
  /** Distance from the map's point, in words; undefined on the map's own candidate. */
  readonly distance?: string | undefined;
  /** The works the article cites for this candidate, in the language. */
  readonly sources: readonly string[];
}

export interface CandidateList {
  readonly rows: readonly CandidateRow[];
  /** "On the map: et-Tell — the largest share of OpenBible's assessment". */
  readonly why: string;
}

/**
 * The list of a place: rows in OpenBible's order with the map's candidate first, and the line
 * that says which one the map follows and why. `sources` gives the works the article cites
 * for a candidate (by its `ref`), already in the page's language; `nameOf` a place's name in
 * the language (the record a same_as choice puts the place on).
 */
export function candidateList(
  p: CandidatePlace,
  sites: readonly Candidate[],
  l: SiteLocale,
  hand: HandChoice,
  sources: (ref: string | undefined) => readonly string[] = () => [],
  nameOf: (id: string) => string = (id) => id,
): CandidateList {
  const w = CANDIDATE_WORDS[l];
  const onMap = mapCandidate(p, sites);
  // A rival OpenBible rates at 0 % is left out, as the card leaves it out
  // (apps/web/src/components/PlaceCard.tsx), unless the article argues for it.
  const listed = sites.filter(
    (s) => s !== onMap && (s.share === undefined || shareOf(s) > 0 || sources(s.ref).length > 0),
  );
  const ordered = onMap ? [onMap, ...listed] : listed;
  const fmt = new Intl.NumberFormat(l);
  const rows = ordered.map((s) => ({
    label: labelOf(s, l),
    share:
      s.share === undefined
        ? undefined
        : shareText(l, { share: s.share, share_fine: s.share_fine }),
    onMap: s === onMap,
    distance: s === onMap ? undefined : distanceText(distanceKm(p.at, s.at), l),
    sources: sources(s.ref),
  }));
  const reason = reasonOf(sites, onMap, hand);
  const votesOf = (s: Candidate | undefined) => fmt.format(s?.votes ?? 0);
  const because =
    reason.kind === "hand"
      ? w.hand(labelOf(reason.lead, l).text, votesOf(onMap), votesOf(reason.lead))
      : reason.kind === "hand_close"
        ? w.handClose(labelOf(reason.lead, l).text, votesOf(onMap), votesOf(reason.lead))
        : reason.kind === "same_as"
          ? w.sameAs(nameOf(reason.target))
          : w[reason.kind];
  const shown = onMap ? labelOf(onMap, l).text : "";
  return { rows, why: shown ? `${w.follows}: ${shown} — ${because}` : `${w.follows} — ${because}` };
}

/**
 * content/candidate-sources.json: for a place with an article, the works its article cites
 * for a candidate, by the candidate's `ref`. Each must be a candidate of the place, each work
 * one of the article's own source lines, and the place must list its candidates, so the list
 * says nothing the article does not and no entry goes unread. Returns the problems.
 */
export function checkCandidateSources(
  file: Record<string, Record<string, readonly string[]>>,
  refsOf: (place: string) => readonly string[] | undefined,
  articleSources: (place: string) => readonly string[] | undefined,
  listed: (place: string) => boolean = () => true,
): string[] {
  const problems: string[] = [];
  for (const [place, byRef] of Object.entries(file)) {
    const refs = refsOf(place);
    const cited = articleSources(place);
    if (!refs) problems.push(`${place} has no candidate sites`);
    if (!cited) problems.push(`${place} has no article`);
    if (refs && !listed(place)) problems.push(`${place} lists no candidates on its page`);
    for (const [ref, works] of Object.entries(byRef)) {
      if (refs && !refs.includes(ref))
        problems.push(`${place}: ${ref} is not one of its candidates`);
      if (works.length === 0) problems.push(`${place}: ${ref} names no work`);
      for (const work of works)
        if (cited && !cited.includes(work))
          problems.push(`${place}: "${work}" is not among its article's sources`);
    }
  }
  return problems;
}

/** Generic words of site names (ruin, mound, spring, valley, house, …), as normalised. */
const GENERIC_WORDS = new Set(
  (
    "khirbet khirbat chirbet hirbet horvat chorvat horbat tell tel tall ain ein ajn ayn aïn " +
    "wadi vadi oued uadi deir dajr dejr beit bajt bejt jebel jabal dschebel dzsebel gebel " +
    "nebi nabi umm хирбет хірбет хорват хорбат тель телль тел талль айн ейн аин ајн вади " +
    "ваді уади бейт бејт дейр дејр джебель џебел неби небі наби набі"
  )
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(" "),
);

/**
 * The names the list shows against the article on the same page: a candidate the article
 * names in English (its English label is in the English text) must be named the same way in
 * every language's text, and a candidate the article argues for (content/candidate-sources.json)
 * in English too. A word matches when a word of the text starts with its first letters (all but
 * the last two), so declined forms count (Эт-Телль, в Эт-Телле); generic words (Khirbet, Tell)
 * count only when the label has nothing else. `allowed` lists
 * "place ref lang" triples kept on purpose. Returns the problems.
 */
export function checkLabelsInArticles(
  places: readonly {
    readonly id: string;
    readonly sites: readonly Candidate[];
    readonly text: Readonly<Record<string, string>>;
    readonly curated: readonly string[];
  }[],
  allowed: ReadonlySet<string> = new Set(),
): string[] {
  const norm = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[\u2018\u2019'ʿʾ`]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ");
  // Room for a case ending: "Рима" is named by "Риме", "Tuta" by "Tutától".
  const stem = (x: string) => x.slice(0, Math.max(x.length <= 4 ? 2 : 4, x.length - 2));
  const named = (label: string, text: string) => {
    // Elided words count both ways: "d’Askar" names Askar, "Bi‘ina" names Bi'ina.
    const body = [
      ...norm(text).split(" "),
      ...norm(text.replace(/[\u2018\u2019'`]/g, " ")).split(" "),
    ];
    const all = norm(label)
      .split(" ")
      .filter((x) => x.length >= 3);
    // The proper name carries the identification; "Khirbet", "Tell", "Ain" are spelt
    // a dozen ways (Chirbet, Hirbet, Horvat; Tel, Tall; Ein, Ajn) and need not agree.
    const proper = all.filter((x) => !GENERIC_WORDS.has(x));
    const words = proper.length > 0 ? proper : all;
    return words.length > 0 && words.every((x) => body.some((w) => w.startsWith(stem(x))));
  };
  const problems: string[] = [];
  const kept = new Set<string>();
  const miss = (key: string, label: string) => {
    if (allowed.has(key)) kept.add(key);
    else problems.push(`${key}: "${label}" is not in the article`);
  };
  for (const p of places)
    for (const s of p.sites) {
      if (!s.ref || s.tpl !== "name") continue;
      const en = p.text.en ?? "";
      if (!named(s.label, en)) {
        if (p.curated.includes(s.ref)) miss(`${p.id} ${s.ref} en`, s.label);
        continue;
      }
      for (const [l, text] of Object.entries(p.text)) {
        if (l === "en") continue;
        const label = s[`label_${l}`] ?? s.label;
        if (!named(label, text)) miss(`${p.id} ${s.ref} ${l}`, label);
      }
    }
  // A kept label the article names after all is a stale entry.
  for (const key of allowed)
    if (!kept.has(key)) problems.push(`labels_kept "${key}": the article names it now; drop it`);
  return problems;
}

/** What the pages need from the built data and the content, read once. */
export interface CandidateData {
  readonly sitesOf: ReadonlyMap<string, readonly Candidate[]>;
  readonly hand: ReadonlyMap<string, HandChoice>;
  /** content/candidate-sources.json's places. */
  readonly sources: Readonly<Record<string, Record<string, readonly string[]>>>;
  /** Labels kept unlike the article on purpose, "place ref lang" → why. */
  readonly labelsKept: Readonly<Record<string, string>>;
}

/** Reads sites.geojson (`dataDir`) and the two content files (`contentDir`). */
export function loadCandidateData(
  read: (path: string) => string,
  dataDir: string,
  contentDir: string,
): CandidateData {
  const fc = JSON.parse(read(`${dataDir}/sites.geojson`)) as {
    features: {
      geometry: { coordinates: [number, number] };
      properties: Omit<Candidate, "at"> & { place: string };
    }[];
  };
  const sitesOf = new Map<string, Candidate[]>();
  for (const f of fc.features) {
    const { place, ...props } = f.properties;
    sitesOf.set(place, [...(sitesOf.get(place) ?? []), { ...props, at: f.geometry.coordinates }]);
  }
  const points = (
    JSON.parse(read(`${contentDir}/place-points.json`)) as {
      places: Record<string, { site?: string; same_as?: string }>;
    }
  ).places;
  const end = (id: string): string => {
    const seen = new Set<string>();
    let at = id;
    while (points[at]?.same_as && !seen.has(at)) {
      seen.add(at);
      at = points[at]?.same_as ?? at;
    }
    return at;
  };
  const hand = new Map<string, HandChoice>(
    Object.entries(points).flatMap(([id, o]): [string, HandChoice][] =>
      o.site
        ? [[id, { kind: "site" }]]
        : o.same_as
          ? [[id, { kind: "same_as", target: end(id) }]]
          : [],
    ),
  );
  const file = JSON.parse(read(`${contentDir}/candidate-sources.json`)) as {
    places: Record<string, Record<string, string[]>>;
    labels_kept?: Record<string, string>;
  };
  return { sitesOf, hand, sources: file.places, labelsKept: file.labels_kept ?? {} };
}

/** The list as HTML, under the place's facts. `esc` makes a text safe in HTML. */
export function candidatesHtml(
  list: CandidateList,
  l: SiteLocale,
  o: { esc: (s: string) => string; note: string; record: string; methodology: string },
): string {
  const w = CANDIDATE_WORDS[l];
  const e = o.esc;
  const items = list.rows.map((r) => {
    const name = `<span class="site"${r.label.english && l !== "en" ? ' lang="en"' : ""}>${e(r.label.text)}</span>`;
    const share = r.share === undefined ? "" : ` <span class="share">${e(r.share)}%</span>`;
    const where = r.onMap
      ? ` <span class="tag">${e(w.onMap)}</span>`
      : r.distance
        ? ` <span class="dist">· ${e(r.distance)}</span>`
        : "";
    const ref = r.sources.length ? `<span class="ref">${r.sources.map(e).join(" · ")}</span>` : "";
    return `<li${r.onMap ? ' class="on-map"' : ""}>${name}${share}${where}${ref}</li>`;
  });
  return `
      <section class="candidates" aria-labelledby="candidates">
        <h2 id="candidates">${e(w.heading)}</h2>
        <p class="why">${e(list.why)}.</p>
        <ol class="sites" role="list">${items.join("")}</ol>
        <p class="note">${e(o.note)}. <a href="${e(o.record)}" rel="noopener">${e(w.record)}</a> · <a href="${e(o.methodology)}">${e(w.how)}</a></p>
      </section>`;
}
