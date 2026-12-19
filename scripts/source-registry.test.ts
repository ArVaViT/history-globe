// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/**
 * Every source the data build registers (pipeline/build_data.py: SOURCES and OTHER_SOURCES,
 * which become manifest.json) has its name in SOURCE_NAMES and its credit in
 * docs/ATTRIBUTIONS.md and on the sources page of every language. build-docs.ts checks the
 * same against the built manifest, but only once `pnpm data` has run: a source added to the
 * pipeline passed the gate and stopped the release instead (ORBIS, 19 December 2026). This
 * reads the registry from the pipeline's code, so the gate and CI see it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { attributionGaps } from "./repo-facts.ts";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** The keys of a top-level dict in build_data.py: the lines `    "id": …` inside it. */
function registryKeys(python: string, name: string): string[] {
  const start = python.indexOf(`\n${name} = {\n`);
  if (start < 0) throw new Error(`build_data.py: no ${name} = {`);
  const end = python.indexOf("\n}\n", start);
  const body = python.slice(start, end);
  return [...body.matchAll(/^ {4}"([a-z0-9_]+)":/gm)].map((m) => m[1] ?? "");
}

describe("the sources the pipeline registers", () => {
  const python = read("pipeline/build_data.py");
  const ids = [...registryKeys(python, "SOURCES"), ...registryKeys(python, "OTHER_SOURCES")];
  const docs = join(root, "content/docs");
  const pages = Object.fromEntries(
    readdirSync(docs, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => [d.name, readFileSync(join(docs, d.name, "sources.html"), "utf8")]),
  );

  it("are read from the pipeline's code", () => {
    // The two registries as they stood when this was written; more may come.
    expect(ids).toEqual(expect.arrayContaining(["openbible", "stepbible_tipnr", "orbis"]));
    expect(Object.keys(pages)).toHaveLength(21);
  });

  it("are named and credited everywhere a credit is due", () => {
    expect(attributionGaps(ids, {}, read("docs/ATTRIBUTIONS.md"), pages)).toEqual([]);
  });

  it("reads a dict's keys and none of a nested dict's", () => {
    const py = 'X = {\n    "a": pinned("a"),\n    "b": {\n        "c": 1,\n    },\n}\n';
    expect(registryKeys(`\n${py}`, "X")).toEqual(["a", "b"]);
  });
});
