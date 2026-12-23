// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import type { SiteLocale } from "../packages/model/src/locales.ts";
import { clip, hanging } from "./description.ts";

/** One quotation closed and one left open, as each language sets them. */
const QUOTED: [SiteLocale, string, string][] = [
  ["en", "the “meadow” lay", "from “Aroer"],
  ["de", "die „Wiese“ lag", "von „Aroer"],
  ["ru", "это «луг» был", "от «Ароера"],
  ["pl", "to „łąka” była", "od „Aroeru"],
  ["hu", "a „rét” volt", "innen: „Aroer"],
  ["ro", "era „lunca” aceea", "de la „Aroer"],
  ["da", "det »eng« lå", "fra »Aroer"],
  ["sv", "det ”äng” låg", "från ”Aroer"],
  ["fi", "se ”niitty” oli", "kohdasta ”Aroer"],
];

describe("a quotation left open", () => {
  it.each(QUOTED)("%s: is seen, and a closed one is not", (l, closed, open) => {
    expect(hanging(closed, l)).toBeUndefined();
    expect(hanging(open, l)).toBe(open.search(/[„“”«»]/u));
    expect(hanging(`${closed}, ${open}`, l)).toBe(closed.length + 2 + open.search(/[„“”«»]/u));
  });
});

describe("a page's description", () => {
  const first = (q: string) =>
    `Abel ${q} byla mesto v doline reky na jug od goroda, rodnoj gorod proroka po imeni Elisej.`;
  const rest =
    " Potom o nem pisali mnogo raz, i kazhdyj raz inache, chem v pervyj raz bylo napisano.";
  it.each(QUOTED)("%s: ends on its last whole sentence after a quotation", (l, closed) => {
    expect(clip(first(closed) + rest, l)).toBe(first(closed));
  });
  it.each(QUOTED)("%s: is cut before a quotation it cannot finish", (l, _closed, open) => {
    const lead = `${"slovo ".repeat(18)}konec`;
    expect(clip(`${lead} ${open} ${"dalshe ".repeat(20)}`, l)).toBe(
      `${lead} ${open.slice(0, open.search(/[„“”«»]/u))}`.replace(/[,;:.\s]+$/u, "") + "…",
    );
  });
});
