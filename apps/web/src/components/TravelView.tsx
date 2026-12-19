// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

import { TRAVEL_COLORS, type LonLat, type Renderer } from "@hg/core";
import { ORBIS_BANDS, orbisBand, orbisDays, type OrbisGraph } from "@hg/model";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useTranslation } from "../i18n";
import { cachedJson } from "../data";
import { X } from "./icons";

/** ORBIS's network (content/orbis-graph.json), fetched the first time a reader opens the view. */
export const loadOrbis = () => cachedJson<OrbisGraph>("orbis.json");

/**
 * The days of travel from a place by the ORBIS model: the places it reaches coloured on the
 * map by band (Renderer.setTravel), and a key with what the figures are, a model's summer
 * journey around AD 200, not a record. Off the map again when it closes or the year leaves
 * the Roman centuries (App.tsx).
 */
export function TravelView({
  from,
  name,
  renderer,
  pointOf,
  onDays,
  onClose,
}: {
  from: string;
  name: string;
  renderer: Renderer;
  /** Where a place or an ancient site of the map lies; undefined for one it does not draw. */
  pointOf: (id: string) => LonLat | undefined;
  /** The days to each place reached, for the hover tip; null when the view closes. */
  onDays: (days: ReadonlyMap<string, number> | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // How many places it reaches, once worked out; "error" when the network could not be read.
  const [result, setResult] = useState<{ from: string; count: number | "error" } | null>(null);
  const box = useRef<HTMLElement>(null);
  const tell = useEffectEvent(onDays);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    let live = true;
    void loadOrbis()
      .then((graph) => {
        if (!live) return;
        const days = orbisDays(graph, from);
        const at = pointOf(from);
        const points = [...days].flatMap(([id, d]) => {
          const p = pointOf(id);
          return p ? [{ at: p, band: orbisBand(d) }] : [];
        });
        renderer.setTravel(at ? [{ at, band: 0 }, ...points] : points);
        tell(days);
        setResult({ from, count: points.length });
      })
      .catch(() => {
        if (live) setResult({ from, count: "error" });
      });
    return () => {
      live = false;
      renderer.setTravel(null);
      tell(null);
    };
  }, [from, renderer, pointOf]);
  // Opened from a card, the key takes the focus (on a phone the card has gone); Escape closes it.
  // Once per place: the parent's onClose is a new function on every render.
  const close = useEffectEvent(onClose);
  useEffect(() => {
    // The focus goes back where it was when the key closes (the card's button, or the page).
    // Kept across a re-run of this effect, when the focus is already the key's own.
    const node = box.current;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !node?.contains(active)) opener.current = active;
    const before = opener.current;
    node?.focus({ preventScroll: true });
    // Caught before the app's own Escape (which closes the card): one key, one thing closed.
    // Only from the key or the page: Escape in the search or a menu is theirs.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const at = document.activeElement;
      if (at && at !== document.body && !node?.contains(at)) return;
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", key, { capture: true });
    return () => {
      window.removeEventListener("keydown", key, { capture: true });
      // Unmounted, the key's focus has fallen to the page; another place's key keeps its own.
      const now = document.activeElement;
      if (now !== document.body && !(now && node?.contains(now))) return;
      // The card draws its buttons anew as the key closes: after that, the same button, found
      // by its name.
      const label = before?.getAttribute("aria-label");
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const back = before?.isConnected
          ? before
          : label
            ? document.querySelector<HTMLElement>(`button[aria-label="${CSS.escape(label)}"]`)
            : null;
        back?.focus({ preventScroll: true });
      });
    };
  }, [from]);
  const count = result?.from === from ? result.count : null;
  const labels = [...ORBIS_BANDS.map((b) => `≤ ${String(b)}`), `> ${String(ORBIS_BANDS.at(-1))}`];
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-label={t("travel.title", { name })}
      className="pointer-events-auto w-full rounded-2xl border border-line bg-paper/95 px-3.5 py-3 text-ink shadow-lg backdrop-blur"
    >
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 font-serif text-[15px] leading-snug">
          {t("travel.title", { name })}
        </h2>
        <button
          onClick={onClose}
          aria-label={t("close")}
          title={t("close")}
          className="-mt-1 -mr-1.5 rounded-full p-1.5 text-ink-soft hover:bg-paper-2 hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </div>
      <ol className="mt-2 flex gap-1" aria-label={t("travel.days")}>
        {labels.map((label, i) => (
          <li key={label} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span
              className="h-2.5 w-full rounded-full border border-ink/20"
              style={{ background: TRAVEL_COLORS[i] }}
              aria-hidden
            />
            <span className="text-[11px] whitespace-nowrap text-ink-soft tabular-nums">
              {label}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-1 text-center text-[11px] text-ink-soft">{t("travel.days")}</p>
      <p className="hg-travel-note mt-2 text-[11.5px] leading-snug text-ink-soft">
        {count === "error" ? t("travel.error") : count === 0 ? t("travel.none") : t("travel.note")}
      </p>
      <p className="hg-travel-note mt-1 text-[10.5px] text-ink-soft">
        <a
          href="https://purl.stanford.edu/mn425tz9757"
          target="_blank"
          rel="noopener"
          className="underline decoration-ink-soft/40 underline-offset-2 hover:text-ink"
        >
          ORBIS
        </a>{" "}
        (Meeks, Scheidel, Weiland, Arcenas 2014), CC BY 3.0
      </p>
    </section>
  );
}
