// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import type { TourFile } from "../packages/model/src/content.ts";
import { fold, shortNameRe, stemsOf, tipnrBook, tourNameErrors, unquoted } from "./tour-names.ts";

const tour = (cs: { title: string; note: string }) =>
  ({
    id: "abraham",
    title: { en: "Abraham's journey", cs: cs.title },
    people: ["Abraham@Gen.11.26-1Pe"],
    stops: [
      {
        place: "ur",
        ref: "Gen.11.31",
        note: { en: "Terah takes Abram out of Ur, by Egypt's road.", cs: cs.note },
      },
    ],
  }) as unknown as TourFile;
const forms = {
  people: {
    "Abraham@Gen.11.26-1Pe": "Abraham",
    "Terah@Gen.11.24-Luk": "Terach",
    "Saul@1Sa.9.2-Act": "Saul",
    "Egypt@Gen.10.6-1Ch": "Micrajim",
  },
  places: { ur: "Ur" },
};
const placesEn = { ur: "Ur", egypt: "Egypt" };

describe("names in a tour's texts", () => {
  it("finds a name inflected", () => {
    expect(stemsOf("Павел", "ru").some((s) => "павла".includes(s))).toBe(true);
    expect(stemsOf("Lystra", "cs").some((s) => "lystry".includes(s))).toBe(true);
    expect(stemsOf("Assos", "cs").some((s) => "assu".includes(s))).toBe(true);
    expect(stemsOf("Гора Кармель", "uk").some((s) => "на горі кармелі".includes(s))).toBe(true);
    expect(stemsOf("Эней", "ru").some((s) => "исцеляет энея".includes(s))).toBe(true);
  });

  it("does not take one name for another", () => {
    expect(stemsOf("Elias", "da").some((s) => "elija".includes(s))).toBe(false);
    expect(stemsOf("Terach", "cs").some((s) => "tarach".includes(s))).toBe(false);
  });

  it("wants the names file's form in each piece that names the person", () => {
    const bad = tour({ title: "Abrahamova cesta", note: "Tarach vyvádí Abrama z Uru." });
    expect(tourNameErrors(bad, "cs", forms, placesEn, ["Egypt"])).toEqual([
      "tours/abraham.yaml: cs stop 1 note names Terah, not as Terach",
    ]);
    const good = tour({ title: "Abrahamova cesta", note: "Terach vyvádí Abrama z Uru." });
    expect(tourNameErrors(good, "cs", forms, placesEn, ["Egypt"])).toEqual([]);
  });

  it("leaves out people of other books and people called like a state", () => {
    // Egypt the son of Ham is Egypt the state; Saul is first named in 1 Samuel, not in Genesis.
    const t = tour({ title: "Abrahamova cesta", note: "Terach vyvádí Abrama z Uru." });
    expect(tourNameErrors(t, "cs", forms, placesEn, ["Egypt"])).toEqual([]);
    expect(tourNameErrors(t, "cs", forms, placesEn)).toEqual([
      "tours/abraham.yaml: cs stop 1 note names Egypt, not as Micrajim",
    ]);
    expect(tipnrBook("1Kgs.19.8")).toBe("1Ki");
    expect(tipnrBook("Acts.13.4")).toBe("Act");
  });

  it("does not look for a name the English gives only inside a quotation", () => {
    // A verbatim quotation keeps its Bible's spelling (Gabaon in the Czech of Josh 10:12).
    const note = (en: string, cs: string) =>
      ({
        ...tour({ title: "Abrahamova cesta", note: cs }),
        stops: [{ place: "ur", ref: "Gen.11.31", note: { en, cs } }],
      }) as unknown as TourFile;
    expect(
      tourNameErrors(note('"Terah, stand still."', "„Tarachu, stůj.“"), "cs", forms, placesEn, [
        "Egypt",
      ]),
    ).toEqual([]);
    // Outside the quotation the name is still wanted.
    expect(
      tourNameErrors(note('Terah says: "Stand still."', "Říká: „Stůj.“"), "cs", forms, placesEn, [
        "Egypt",
      ]),
    ).toEqual(["tours/abraham.yaml: cs stop 1 note names Terah, not as Terach"]);
    expect(unquoted('a «b» c „d“ e “f” g "h" i')).toBe("a   c   e   g   i");
  });

  it("takes Russian ё for е", () => {
    expect(fold("Пётр", "ru")).toBe("петр");
    expect(fold("Пётр", "uk")).toBe("пётр");
    const people = { "Peter@Mat.4.18-2Pe": "Петр" };
    const t = {
      id: "peter",
      title: { en: "Peter's journeys", ru: "Путешествия Петра" },
      people: ["Peter@Mat.4.18-2Pe"],
      stops: [
        { place: "ur", ref: "Acts.2.14", note: { en: "Peter speaks.", ru: "Пётр говорит." } },
      ],
    } as unknown as TourFile;
    expect(tourNameErrors(t, "ru", { people, places: { ur: "Ур" } }, placesEn)).toEqual([]);
  });

  it("finds a short name declined, as a whole word with its capital", () => {
    const ila = shortNameRe("Ила", "ru");
    expect(ila?.test("Осия, сын Илы, восстал")).toBe(true);
    expect(shortNameRe("Ила", "sr")?.test("Осија, син Илин")).toBe(true);
    // «или» is not Ила, nor is a longer word that begins like it.
    expect(ila?.test("или так")).toBe(false);
    expect(ila?.test("Илиодор")).toBe(false);
    // A name ending in a consonant, or longer than four letters, keeps the stem rule.
    expect(shortNameRe("Ахав", "ru")).toBeNull();
    expect(shortNameRe("Силоам", "ru")).toBeNull();
  });

  it("finds a name in several words by another long word that declines", () => {
    expect(stemsOf("Водяні ворота", "uk").some((s) => "аж до водяних воріт".includes(s))).toBe(
      true,
    );
    expect(stemsOf("Гора Кармель", "uk")).not.toContain("гор");
  });

  it("does not take the god Amon of Thebes for King Amon in the empires tour", () => {
    const t = {
      id: "empires",
      title: { en: "Empires", cs: "Říše" },
      stops: [
        {
          place: "thebes",
          ref: "Nah.3.8",
          note: { en: "Thebes, the city of Amon.", cs: "Théby, město Amonovo." },
        },
      ],
    } as unknown as TourFile;
    const people = { people: { "Amon@Nam.3.8": "Amón" }, places: {} };
    expect(tourNameErrors(t, "cs", people, { thebes: "Thebes" })).toEqual([]);
    expect(tourNameErrors({ ...t, id: "other" }, "cs", people, { thebes: "Thebes" })).toEqual([
      "tours/other.yaml: cs stop 1 note names Amon, not as Amón",
    ]);
  });
});
