// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { describe, expect, it } from "vitest";
import type { TourFile } from "../packages/model/src/content.ts";
import { straightLineErrors, tourTextErrors, withoutTexts } from "./tour-texts.ts";

const stop = (story?: Record<string, string>) =>
  ({ place: "a1", ref: "Acts.13.4", note: { en: "x" }, ...(story ? { story } : {}) }) as const;
const tour = (extra: object, stops: ReturnType<typeof stop>[]) =>
  ({ id: "t", stops, ...extra }) as unknown as TourFile;

describe("tour page texts", () => {
  it("passes a tour with no texts at all", () => {
    expect(tourTextErrors(tour({}, [stop()]), ["en"])).toEqual([]);
  });

  it("wants sources and a story at every stop in every language with an intro", () => {
    const t = tour({ intro: { en: ["i"] } }, [stop({ en: "s" }), stop()]);
    expect(tourTextErrors(t, ["en", "ru"])).toEqual([
      "tours/t.yaml: an intro without sources",
      "tours/t.yaml: stop 2 has no en story",
      "tours/t.yaml: no ru intro",
      "tours/t.yaml: stop 1 has no ru story",
      "tours/t.yaml: stop 2 has no ru story",
    ]);
  });

  it("refuses stories without an intro", () => {
    expect(tourTextErrors(tour({}, [stop({ en: "s" })]), ["en"])).toHaveLength(1);
  });

  it("keeps the texts out of the map's tours", () => {
    const t = tour({ intro: { en: ["i"] }, sources: ["s"] }, [stop({ en: "s" })]);
    const m = withoutTexts(t);
    expect(m).not.toHaveProperty("intro");
    expect(m).not.toHaveProperty("sources");
    expect(m.stops[0]).not.toHaveProperty("story");
    expect(t.stops[0]).toHaveProperty("story");
  });

  it("wants an intro measuring in straight lines to name the water a leg goes round", () => {
    const via = { ...stop(), via: [[34, 31]] };
    const said = (en: string, ru: string, stops: object[] = [stop(), via]) =>
      straightLineErrors(tour({ intro: { en: [en], ru: [ru] } }, stops as never), ["en", "ru"]);
    const plain = "The travel times are estimates, measured in straight lines between the places.";
    const round =
      "The travel times are estimates, measured in straight lines between the places (or, where a straight line would cross the water, along the line the map draws round it).";
    const ru = "Время в пути — оценки, измеренные по прямой между местами.";
    const ruRound =
      "Время в пути — оценки, измеренные по прямой между местами (или, где прямая пересекла бы воду, по линии, проведённой на карте в обход неё).";
    expect(said(plain, ruRound)).toEqual([
      expect.stringContaining("tours/t.yaml: the en intro measures in straight lines"),
    ]);
    expect(said(round, ru)).toHaveLength(1);
    expect(said(round, ruRound)).toEqual([]);
    // No leg round the water, or no straight line said: nothing to say.
    expect(said(plain, ru, [stop(), stop()])).toEqual([]);
    expect(said("The times are measured along a line drawn round the Dead Sea.", ruRound)).toEqual(
      [],
    );
    // A way untold has no points to go round.
    expect(said(plain, ru, [stop(), { ...stop(), by: "untold" }])).toEqual([]);
  });
});
