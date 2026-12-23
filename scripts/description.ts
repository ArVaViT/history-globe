// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import type { SiteLocale } from "../packages/model/src/locales.ts";

type Lang = SiteLocale;

/**
 * A text with its spaces single: a canary mark (scripts/canary.ts) is one space more in a
 * built text, which HTML folds in a paragraph but not in an attribute or in structured data,
 * and which would move the cut of a description by a character.
 */
export const plain = (s: string) => s.replace(/ {2,}/g, " ");
/** How a language sets a quotation where its marks are not the common pairs below. */
const PAIRS: Partial<Record<Lang, Record<string, string>>> = {
  da: { "»": "«", "„": "“”", "“": "”" },
  sv: { "”": "”", "»": "»" },
  fi: { "”": "”", "»": "»" },
};
/**
 * Every other language: “…” (en), „…“ (de, cs, bg, sr), „…” (pl, hu, ro), «…» (ru, fr). The
 * opening mark, then the marks that may close it: „ closes on either, and “ opens only where
 * no „ waits for it.
 */
const COMMON: Record<string, string> = { "„": "“”", "“": "”", "«": "»" };
/**
 * Where a text leaves a quotation open at its end ("…from “Aroer"), the outermost open mark's
 * index.
 */
export const hanging = (t: string, l: Lang): number | undefined => {
  const pairs = PAIRS[l] ?? COMMON;
  const open: { at: number; closes: string }[] = [];
  // By UTF-16 index, as slice() counts: the marks are all in the BMP.
  for (let at = 0; at < t.length; at++) {
    const c = t.charAt(at);
    if (open.at(-1)?.closes.includes(c)) open.pop();
    else if (pairs[c] !== undefined) open.push({ at, closes: pairs[c] });
  }
  return open[0]?.at;
};
/**
 * A description of at most `n` characters, the length a search result shows: cut after its
 * last whole sentence when that keeps most of it, else at a word, with an ellipsis. A
 * question or an exclamation ends a sentence (French puts a space before its mark); a full
 * stop does after a word of four letters or more ("…Jerusalem. The"), so that "v. Chr.",
 * "a. C." or "г." never end one, and in Vietnamese, whose syllables are short, of two.
 */
export const clip = (text: string, l: Lang, n = 160) => {
  const s = plain(text);
  if (s.length <= n) return s;
  const shortest = l === "vi" ? 2 : 4;
  const ends = [
    ...s.slice(0, n + 1).matchAll(/(\p{L}*)[»“”"’)]?[ \u00a0\u202f]?([.!?])[»“”"’)]? (?=\P{Ll})/gu),
  ]
    .filter((m) => m[2] !== "." || (m[1] ?? "").length >= shortest)
    .map((m) => m.index + m[0].length - 1)
    // Not inside a quotation of several sentences: "…in Alush. And they removed…”".
    .filter((end) => hanging(s.slice(0, end), l) === undefined);
  // A whole sentence reads better than a cut one, even short: from 40 % of the length on.
  const sentence = ends.at(-1);
  if (sentence !== undefined && sentence >= n * 0.4) return s.slice(0, sentence);
  let cut = s.slice(0, s.lastIndexOf(" ", n - 1));
  // A quotation opened and not closed in the cut ("…he smote them from “Aroer…") is cut
  // before it, where that keeps half; a description is not a quotation left hanging.
  const opened = hanging(cut, l);
  if (opened !== undefined && opened >= n * 0.5) cut = cut.slice(0, opened);
  return `${cut.replace(/[,;:.\s—–-]+$/, "")}…`;
};
