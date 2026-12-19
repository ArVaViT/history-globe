// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import { LOCALES } from "../packages/model/src/locales.ts";
import { CANDIDATE_WORDS } from "./candidate-words.ts";
import {
  type Candidate,
  candidateList,
  candidatesHtml,
  checkCandidateSources,
  checkLabelsInArticles,
  distanceText,
  listsCandidates,
  mapCandidate,
  reasonOf,
} from "./candidates.ts";

// Bethsaida as the data build ships it (2026-11-27): et-Tell on the map, el-Araj 2.2 km off.
const bethsaida = {
  id: "a91b732",
  at: [35.63096, 32.91038] as const,
  disputed: false,
  confidence: 466,
};
const tell: Candidate = {
  label: "At Tell",
  label_ru: "Эт-Телль",
  at: [35.63096, 32.91038],
  share: 64,
  ref: "m1ec77e",
  map: true,
  votes: 18,
};
const araj: Candidate = {
  label: "Al Araj",
  label_ru: "Эль-Арадж",
  at: [35.619, 32.89353],
  share: 24,
  ref: "m00b3ac",
  votes: 21,
};
const mess: Candidate = { label: "El Mess’adiyye", at: [35.63077, 32.88422], share: 7, votes: 4 };
const tabgha: Candidate = { label: "Tabgha", at: [35.54897, 32.87366], share: 5, votes: 3 };

describe("listsCandidates", () => {
  it("lists a disputed or tentative place, or one with a rival of a tenth", () => {
    expect(listsCandidates(bethsaida, [tell, araj, mess, tabgha])).toBe(true);
    const settled = { ...bethsaida, confidence: 842 };
    // Capernaum: Tell Hum 100, Khirbet Minyeh 0.
    expect(
      listsCandidates(settled, [
        { ...tell, share: 100 },
        { ...araj, share: 0 },
      ]),
    ).toBe(false);
    // Cana: Kafr Kanna holds 10 against Khirbet Qana's 89.
    expect(
      listsCandidates({ ...settled, confidence: 690 }, [
        { ...tell, share: 89 },
        { ...araj, share: 10 },
      ]),
    ).toBe(true);
    expect(listsCandidates({ ...bethsaida, dup: true }, [tell, araj])).toBe(false);
    expect(listsCandidates(bethsaida, [tell])).toBe(false);
    expect(listsCandidates({ ...settled, disputed: true }, [tell, araj])).toBe(true);
    // A rival at 9.7 % (printed 10 after rounding) is not a tenth.
    expect(
      listsCandidates({ ...settled, confidence: 690 }, [
        { ...tell, share: 90 },
        { ...araj, share: 10, share_fine: 9.7 },
      ]),
    ).toBe(false);
    // An article that argues for its candidates lists them (Mizpah: Nebi Samwil 6 %).
    expect(
      listsCandidates(
        settled,
        [
          { ...tell, share: 94 },
          { ...araj, share: 6 },
        ],
        true,
      ),
    ).toBe(true);
  });
});

describe("mapCandidate", () => {
  it("takes the build's mark, else the candidate on the point", () => {
    expect(mapCandidate(bethsaida, [araj, tell])).toBe(tell);
    const unmarked: Candidate = { ...tell, map: undefined };
    expect(mapCandidate(bethsaida, [araj, unmarked])).toBe(unmarked);
  });
});

describe("reasonOf", () => {
  it("says the largest share when the map follows it", () => {
    expect(reasonOf([tell, araj], tell, undefined)).toEqual({ kind: "lead" });
  });
  it("counts a leader on the map's own point as followed", () => {
    // Ramah of the Negeb: "same place as Baalath-beer" (48 %) stands on Tel Ira, the map's point.
    const baalath: Candidate = { label: "same place as Baalath-beer", at: [34.9, 31.2], share: 48 };
    const ira: Candidate = { label: "Tel Ira", at: [34.9, 31.2], share: 28, map: true, votes: 4 };
    expect(reasonOf([baalath, ira], ira, { kind: "site" })).toEqual({ kind: "lead" });
  });
  it("says a choice by hand by its votes, clear or close, and never more", () => {
    // Ezion-geber: Tell el-Kheleifeh 38 % but 28 votes, Jezirat Faraun 58 % and 15.
    const kheleifeh: Candidate = {
      label: "Tell el-Kheleifeh",
      at: [0, 0],
      share: 38,
      map: true,
      votes: 28,
    };
    const island: Candidate = { label: "Jezirat Faraun", at: [1, 1], share: 58, votes: 15 };
    expect(reasonOf([island, kheleifeh], kheleifeh, { kind: "site" })).toEqual({
      kind: "hand",
      lead: island,
    });
    // Hukkok: Yaquq 15 votes to 12 is a close count.
    const close = { ...kheleifeh, votes: 18 };
    expect(reasonOf([island, close], close, { kind: "site" })).toEqual({
      kind: "hand_close",
      lead: island,
    });
    const fewer = { ...kheleifeh, votes: 10 };
    expect(reasonOf([island, fewer], fewer, { kind: "site" })).toEqual({ kind: "first" });
    expect(reasonOf([island, kheleifeh], kheleifeh, undefined)).toEqual({ kind: "first" });
  });
  it("compares fine shares near a threshold", () => {
    const a: Candidate = { label: "A", at: [0, 0], share: 20, share_fine: 20.2, map: true };
    const b: Candidate = { label: "B", at: [1, 1], share: 20, share_fine: 19.7 };
    expect(reasonOf([a, b], a, undefined).kind).toBe("lead");
    expect(reasonOf([a, b], b, undefined).kind).toBe("first");
  });
  it("says so when OpenBible rates none, and names the end of a same-place chain", () => {
    const a: Candidate = { label: "A", at: [0, 0], map: true };
    expect(reasonOf([a, { label: "B", at: [1, 1] }], a, undefined)).toEqual({ kind: "unrated" });
    expect(reasonOf([tell, araj], tell, { kind: "same_as", target: "aaa4c6e" })).toEqual({
      kind: "same_as",
      target: "aaa4c6e",
    });
    const list = candidateList(
      bethsaida,
      [tell, araj],
      "en",
      { kind: "same_as", target: "r" },
      undefined,
      () => "Ramah",
    );
    expect(list.why).toBe(
      "On the map: At Tell — set by hand on the point of Ramah, which OpenBible calls the same place",
    );
  });
});

describe("distanceText", () => {
  it("rounds honestly and words it in the language", () => {
    expect(distanceText(0.01, "en")).toBe("at the map's point");
    expect(distanceText(0.6, "en")).toBe("under 1\u00a0km from the map's point");
    expect(distanceText(2.21, "en")).toBe("2.2\u00a0km from the map's point");
    expect(distanceText(2.21, "ru")).toBe("2,2\u00a0км от точки на карте");
    expect(distanceText(14.6, "de")).toBe("15\u00a0km vom Kartenpunkt");
    expect(distanceText(1234, "en")).toBe("1,230\u00a0km from the map's point");
  });
});

describe("candidateList", () => {
  it("puts the map's candidate first, then the others with distances and works", () => {
    const list = candidateList(bethsaida, [araj, tell, mess, tabgha], "en", undefined, (ref) =>
      ref === "m00b3ac" ? ["R. S. Notley, 'Et-Tell Is Not Bethsaida' (2007)"] : [],
    );
    expect(list.why).toBe("On the map: At Tell — the largest share of OpenBible's assessment");
    expect(list.rows.map((r) => [r.label.text, r.share, r.onMap, r.distance])).toEqual([
      ["At Tell", "64", true, undefined],
      ["Al Araj", "24", false, "2.2\u00a0km from the map's point"],
      ["El Mess’adiyye", "7", false, "2.9\u00a0km from the map's point"],
      ["Tabgha", "5", false, "8.7\u00a0km from the map's point"],
    ]);
    // No vote count beside a share: 21 votes beside 24 % read as a contradiction.
    expect(Object.keys(list.rows[1] ?? {})).not.toContain("votes");
    expect(list.rows[1]?.sources).toEqual(["R. S. Notley, 'Et-Tell Is Not Bethsaida' (2007)"]);
  });

  it("leaves out a rival rated 0 %, unless the article argues for it", () => {
    const zero: Candidate = { label: "Nowhere", at: [35.6, 32.9], share: 0, ref: "m000zero" };
    const plain = candidateList(bethsaida, [araj, tell, zero], "en", undefined);
    expect(plain.rows.map((r) => r.label.text)).toEqual(["At Tell", "Al Araj"]);
    const argued = candidateList(bethsaida, [araj, tell, zero], "en", undefined, (ref) =>
      ref === "m000zero" ? ["A Work (2020)"] : [],
    );
    expect(argued.rows.map((r) => r.label.text)).toEqual(["At Tell", "Al Araj", "Nowhere"]);
  });

  it("names the candidates in the language, and marks an English one", () => {
    const list = candidateList(bethsaida, [tell, araj, mess], "ru", undefined);
    expect(list.why).toBe("На карте: Эт-Телль — наибольшая доля в оценке OpenBible");
    expect(list.rows.map((r) => r.label)).toEqual([
      { text: "Эт-Телль", english: false },
      { text: "Эль-Арадж", english: false },
      { text: "El Mess’adiyye", english: true },
    ]);
  });

  it("prints a small positive share with its decimal, and leaves out a share never given", () => {
    const list = candidateList(
      bethsaida,
      [tell, { ...tabgha, share: 0, share_fine: 0.3 }, { label: "X", at: [35, 32] }],
      "en",
      undefined,
    );
    expect(list.rows.map((r) => r.share)).toEqual(["64", "0.3", undefined]);
  });
});

describe("candidatesHtml", () => {
  it("writes a list with the map's candidate marked and every text escaped", () => {
    const list = candidateList(
      bethsaida,
      [tell, { ...araj, label_ru: undefined }],
      "ru",
      undefined,
    );
    const html = candidatesHtml(list, "ru", {
      esc: (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"),
      note: "Доли — оценка OpenBible, не консенсус учёных",
      record: "https://www.openbible.info/geo/ancient/a91b732",
      methodology: "../../../docs/ru/methodology.html#candidates",
    });
    expect(html).toContain(
      '<li class="on-map"><span class="site">Эт-Телль</span> <span class="share">64%</span> <span class="tag">на карте</span>',
    );
    expect(html).toContain('<span class="site" lang="en">Al Araj</span>');
    expect(html).toContain('href="../../../docs/ru/methodology.html#candidates"');
  });
});

describe("checkCandidateSources", () => {
  it("refuses a candidate the place has not, and a work its article does not cite", () => {
    const refs = (p: string) => (p === "a91b732" ? ["m1ec77e", "m00b3ac"] : undefined);
    const cited = (p: string) => (p === "a91b732" ? ["Work A", "Work B"] : undefined);
    expect(checkCandidateSources({ a91b732: { m1ec77e: ["Work A"] } }, refs, cited)).toEqual([]);
    expect(
      checkCandidateSources({ a91b732: { m999: ["Work C"], m00b3ac: [] } }, refs, cited),
    ).toEqual([
      "a91b732: m999 is not one of its candidates",
      'a91b732: "Work C" is not among its article\'s sources',
      "a91b732: m00b3ac names no work",
    ]);
    expect(checkCandidateSources({ a000000: { m1: ["W"] } }, refs, cited)).toEqual([
      "a000000 has no candidate sites",
      "a000000 has no article",
    ]);
    // An entry on a page that lists no candidates is read by no one.
    expect(
      checkCandidateSources({ a91b732: { m1ec77e: ["Work A"] } }, refs, cited, () => false),
    ).toEqual(["a91b732 lists no candidates on its page"]);
  });
});

describe("CANDIDATE_WORDS", () => {
  it("has every site language, with the numbers and names it is given", () => {
    for (const l of LOCALES) {
      const w = CANDIDATE_WORDS[l];
      expect(w.km("7"), l).toContain("7");
      for (const hand of [w.hand("LEAD", "28", "15"), w.handClose("LEAD", "28", "15")])
        for (const part of ["LEAD", "28", "15"]) expect(hand, l).toContain(part);
      expect(w.sameAs("TARGET"), l).toContain("TARGET");
      expect(w.km("7"), l).toMatch(/7\u00a0/);
    }
  });
});

describe("checkLabelsInArticles", () => {
  const place = (text: Record<string, string>, curated: string[] = []) => ({
    id: "a91b732",
    sites: [
      { ...tell, tpl: "name", label: "et-Tell", label_ru: "Эт-Телль" },
      { ...araj, tpl: "name", label: "el-Araj", label_ru: "Эль-Арадж" },
      { ...tabgha, tpl: "name", ref: "mbbfbf9", label: "Tabgha", label_ru: "Табха" },
    ],
    text,
    curated,
  });
  it("wants a candidate the English article names named alike in every language, declined or not", () => {
    expect(
      checkLabelsInArticles([
        place({ en: "et-Tell and el-Araj", ru: "В Эт-Телле и в Эль-Арадже" }),
      ]),
    ).toEqual([]);
    expect(
      checkLabelsInArticles([place({ en: "et-Tell and el-Araj", ru: "Эт-Телль и Аль-Арадж" })]),
    ).toEqual(['a91b732 m00b3ac ru: "Эль-Арадж" is not in the article']);
    // Tabgha is not named in the English text: not asked for in any language.
    expect(
      checkLabelsInArticles([place({ en: "et-Tell, el-Araj", ru: "Эт-Телль, Эль-Арадж" })]),
    ).toEqual([]);
  });
  it("wants an argued candidate's English name in the English text, unless kept on purpose", () => {
    const p = place({ en: "Bethsaida", ru: "Вифсаида" }, ["m1ec77e"]);
    expect(checkLabelsInArticles([p])).toEqual([
      'a91b732 m1ec77e en: "et-Tell" is not in the article',
    ]);
    expect(checkLabelsInArticles([p], new Set(["a91b732 m1ec77e en"]))).toEqual([]);
  });
  it("reads elided and turned-comma names alike", () => {
    const p = {
      id: "a27b472",
      sites: [{ ...tell, tpl: "name", label: "Askar", label_fr: "Askar", label_it: "Bi’ina" }],
      text: { en: "Askar", fr: "le village d’Askar", it: "a el-Bi‘na (Bi‘ina)" },
      curated: [],
    };
    expect(checkLabelsInArticles([p])).toEqual([]);
  });
  it("drops a kept label the article names after all", () => {
    const p = place({ en: "et-Tell", ru: "Эт-Телль" }, ["m1ec77e"]);
    expect(checkLabelsInArticles([p], new Set(["a91b732 m1ec77e ru"]))).toEqual([
      'labels_kept "a91b732 m1ec77e ru": the article names it now; drop it',
    ]);
  });
});
