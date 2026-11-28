import type { LonLat, Tour } from "@hg/core";
import { formatRef, type Locale, placeName, roundKm, walkTime, wayKm, pick } from "@hg/model";
import { ArrowLeft, ArrowRight, X } from "./icons";
import { useTranslation } from "../i18n";
import type { PlaceProps } from "../data";
import { Panel } from "./Panel";
import { verseUrl } from "../links";
import {
  formatMetres,
  isVoyage,
  loadRoadLegs,
  PROFILE_H,
  PROFILE_W,
  profileShape,
  roadKm,
  romanLeg,
  type RoadLegs,
} from "../leg";
import type { PlacePhoto } from "@hg/model";
import { Photo } from "./Photo";
import { useEffect, useState } from "react";
import { loadVerse } from "../verses";
import { cachedJson } from "../data";
import { useScrollsMark } from "../app-hooks";

export function TourStopCard({
  tour,
  step,
  place,
  locale,
  onStep,
  onClose,
  onOpenPlace,
  stopName,
  photo,
  heights,
  profileAlong,
  compact,
}: {
  tour: Tour & { title: Readonly<Record<string, string>> };
  step: number;
  place: PlaceProps | undefined;
  locale: Locale;
  onStep: (step: number) => void;
  onClose: () => void;
  /** Leave the tour and open the full card of this stop's place. */
  onOpenPlace: (placeId: string) => void;
  /** The name of the place of any stop, for the step dots. */
  stopName: (placeId: string) => string;
  /** The stop's place photo, if it has one (hidden on a phone, where the card is short). */
  photo?: PlacePhoto | undefined;
  /** Each stop's height above sea level from the relief (null where unknown), once read. */
  heights?: readonly (number | null)[] | undefined;
  /** Reads heights along a way (the renderer's): the relief of the leg from the stop before. */
  profileAlong?: ProfileAlong | undefined;
  /** In a short frame (embedded): no row of stop dots; Back and Next do the stepping. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const scrolls = useScrollsMark();
  const roads = useRoadLegs();
  const leg = useLegProfile(tour, step, profileAlong);
  const profile = leg?.values;
  const stop = tour.stops[step];
  if (!stop) return null;
  const name = place ? placeName(place, locale) : stop.placeId;
  const last = tour.stops.length - 1;
  // How far this stop is from the one before, or, at the start, how long the route is:
  // in a straight line, the only distance the data can vouch for (a voyage through the
  // points at sea it keeps to, round a cape or an island, as the tour's page measures it).
  const prev = step > 0 ? tour.stops[step - 1] : undefined;
  const km = (n: number) => new Intl.NumberFormat(locale).format(roundKm(n));
  const fromPrev = prev ? wayKm(prev.at, stop.at, stop.via) : 0;
  const total =
    step === 0
      ? tour.stops.reduce((sum, s, i) => {
          const before = tour.stops[i - 1];
          return before ? sum + wayKm(before.at, s.at, s.via) : sum;
        }, 0)
      : 0;
  const distance =
    prev && fromPrev >= 2
      ? t("tours.distance_from", { km: km(fromPrev), from: stopName(prev.placeId) })
      : total >= 2
        ? t("tours.distance_total", { km: km(total) })
        : null;
  // Up or down from the last stop, from the relief at the two places (not the road between):
  // "going up to Jerusalem" in numbers. Only differences a walker would feel; heights to
  // 10 m, the relief's own precision.
  const m = (n: number) => formatMetres(n, locale);
  const here = heights?.[step];
  const before = step > 0 ? heights?.[step - 1] : undefined;
  // A way walked: not at sea, not untold, on a tour of ways, and not a voyage by its relief.
  const onFoot =
    !stop.sea && !stop.untold && tour.walked !== false && !(profile && isVoyage(profile));
  // A voyage climbs nothing: an island's point (Samos) stands on its hill, not its harbour.
  const climb =
    onFoot && here != null && before != null && Math.abs(here - before) >= 100
      ? t(here > before ? "tours.higher" : "tours.lower", { m: m(Math.abs(here - before)) })
      : null;
  // On foot, if the leg is a walk: known once the relief along it is read (at sea it is
  // blank), so a voyage never shows days of walking for a moment. Along the Roman roads
  // when the leg has a way by them (road-legs.json), else in a straight line.
  // The tour's own leg, or the same two places walked in another tour (a lesson's legs).
  const road = roads ? roadKm(roads, tour, step) : null;
  const walk =
    prev && fromPrev >= 2 && onFoot && profile
      ? (() => {
          const w = walkTime(road ?? fromPrev);
          const time =
            "hours" in w
              ? t("place.walk_hours", { n: w.hours })
              : t("place.walk_days", { count: w.days });
          return road
            ? t("tours.walk_road", { km: km(road), walk: time })
            : t("tours.walk", { walk: time });
        })()
      : null;
  // The dot stays with the part before it: a line never starts with one.
  // At sea no speed is guessed: the days only where the text gives them (Acts 20:6).
  const sea = stop.sailed
    ? t("tours.sailed", {
        count: stop.sailed.days,
        about: stop.sailed.about ? "≈\u00a0" : "",
        ref: formatRef(stop.sailed.ref, locale).replace(" ", "\u00a0"),
      })
    : t("tours.by_sea");
  const line = [distance, stop.sea ? sea : stop.untold ? t("tours.untold") : walk, climb]
    .filter(Boolean)
    .join("\u00a0· ");
  // Capitals of different ages (the empires) are no way walked: no relief between them.
  const shape = profile && onFoot ? profileShape(profile, PROFILE_W, PROFILE_H) : null;

  return (
    // On a phone on its side it keeps above the player in the same way, the stepping in view.
    // On a phone the card stands on the folded player under the stop, at most half the
    // screen tall, so the stop and its route stay on the map above it: the stop's text
    // scrolls between the tour's name and its verse and stepping, which stay put. On a
    // screen too short for that (a phone on its side, a page zoomed to 200 %) the whole card
    // scrolls instead, the stepping kept at its foot (hg-stop-card, styles.css), so the
    // text is never a slit.
    <Panel className="hg-stop-card w-card px-5 pt-4 pb-4 max-md:flex max-md:max-h-[48dvh] max-md:flex-col sideways:flex sideways:max-h-[calc(100dvh-var(--hg-timeline-h)-44px)] sideways:flex-col">
      <div className="flex shrink-0 items-center justify-between">
        <div className="text-[12px] text-ink-soft">
          {/* Where we are is the dots below; screen readers hear it in the live region. */}
          {pick(tour.title, locale)}
        </div>
        <button
          onClick={onClose}
          aria-label={t("tours.close")}
          className="-mr-1 rounded-full p-1.5 text-ink-soft hover:bg-paper-2"
        >
          <X className="size-4" />
        </button>
      </div>
      <div
        ref={scrolls}
        className="hg-fade-phone max-md:-mx-5 max-md:min-h-0 max-md:overflow-y-auto overscroll-contain max-md:px-5 max-md:[scrollbar-width:thin] sideways:-mx-5 sideways:min-h-0 sideways:overflow-y-auto sideways:px-5 sideways:[scrollbar-width:thin]"
      >
        {/* Read out when the stop changes, by the buttons, the dots or the arrow keys. */}
        {/* On a phone the stop's words come before the relief, which can wait for a scroll. */}
        <div aria-live="polite" aria-atomic="true" className="max-md:flex max-md:flex-col">
          <span className="sr-only">
            {t("tours.stop", { n: step + 1, total: tour.stops.length })}.{" "}
          </span>
          <h2
            tabIndex={-1}
            className="mt-1 font-serif text-[26px] leading-tight font-semibold text-ink outline-none"
          >
            {name}
          </h2>
          {line && <p className="mt-0.5 text-[12px] text-ink-soft">{line}</p>}
          {shape && prev && (
            <div className="max-md:order-last">
              <LegProfile
                shape={shape}
                locale={locale}
                from={stopName(prev.placeId)}
                to={name}
                road={leg?.road ?? false}
              />
            </div>
          )}
          {stop.note[locale] || stop.note.en ? (
            <p className="mt-2 font-serif text-[16px] leading-relaxed text-ink">
              {stop.note[locale] || stop.note.en}
            </p>
          ) : (
            // A stop without a note (a teacher's lesson): the verse that names the place.
            stop.ref && <StopVerse key={stop.ref} osis={stop.ref} locale={locale} />
          )}
        </div>
        {/* Outside the live region: the credit is not read out at every stop. */}
        {photo && (
          <Photo
            key={stop.placeId}
            photo={photo}
            placeId={stop.placeId}
            title={name}
            className="mt-3 max-md:hidden"
            aspect="aspect-[21/9]"
          />
        )}
      </div>
      <div className="mt-3 flex shrink-0 items-center gap-2">
        {/* The verse, or the ancient author who tells it (Josephus): a free translation. */}
        <a
          href={stop.ref ? verseUrl(stop.ref, locale) : stop.source?.url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full border border-line bg-white/70 px-2.5 py-0.5 font-serif text-[13px] text-ink hover:border-accent hover:text-accent"
        >
          {stop.ref ? formatRef(stop.ref, locale) : pick(stop.source?.cite, locale)}
          <span className="sr-only"> ({t("new_tab")})</span>
        </a>
        {compact ? (
          // A short frame: the stepping beside the verse, in one row.
          <span className="ml-auto flex items-center gap-1">
            <button
              disabled={step === 0}
              onClick={() => {
                onStep(step - 1);
              }}
              aria-label={t("tours.prev")}
              title={t("tours.prev")}
              className="grid size-8 place-items-center rounded-full text-ink-soft enabled:hover:bg-paper-2 disabled:opacity-40"
            >
              <ArrowLeft className="size-4" />
            </button>
            <button
              onClick={() => {
                if (step < last) onStep(step + 1);
                else onClose();
              }}
              className="flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1 text-sm text-paper hover:brightness-110"
            >
              {step < last ? t("tours.next") : t("tours.close")}
              {step < last && <ArrowRight className="size-4" />}
            </button>
          </span>
        ) : (
          <button
            onClick={() => {
              onOpenPlace(stop.placeId);
            }}
            className="ml-auto shrink-0 whitespace-nowrap text-[13px] link-accent"
          >
            {t("tours.about_place")}
          </button>
        )}
      </div>
      {/* One dot per stop: where we are, and a jump to any stop. Each dot is drawn 10 px in
          a button at least 24 by 24 px (WCAG 2.5.8); a long tour wraps to a second row. */}
      <ol
        className={`mt-2.5 flex shrink-0 flex-wrap items-center ${compact ? "hidden" : ""}`}
        aria-label={t("tours.stops_list")}
      >
        {tour.stops.map((s, i) => (
          <li key={`${s.placeId}-${String(i)}`}>
            <button
              onClick={() => {
                onStep(i);
              }}
              aria-current={i === step ? "step" : undefined}
              aria-label={`${String(i + 1)}. ${stopName(s.placeId)}`}
              title={`${String(i + 1)}. ${stopName(s.placeId)}`}
              className="hg-tap-own group flex h-6 min-w-6 items-center justify-center px-0.5"
            >
              <span
                aria-hidden
                className={`block rounded-full transition-all ${i === step ? "h-2.5 w-6 bg-accent" : i < step ? "size-2.5 bg-accent/55 group-hover:bg-accent" : "size-2.5 bg-paper-2 ring-1 ring-line group-hover:bg-accent/40"}`}
              />
            </button>
          </li>
        ))}
      </ol>
      <div
        className={`hg-stop-steps mt-1.5 flex shrink-0 justify-between ${compact ? "hidden" : ""}`}
      >
        <button
          disabled={step === 0}
          onClick={() => {
            onStep(step - 1);
          }}
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-ink-soft enabled:hover:bg-paper-2 disabled:opacity-40"
        >
          <ArrowLeft className="size-4" /> {t("tours.prev")}
        </button>
        <button
          onClick={() => {
            if (step < last) onStep(step + 1);
            else onClose();
          }}
          className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-sm text-paper hover:brightness-110"
        >
          {step < last ? t("tours.next") : t("tours.close")}{" "}
          {step < last && <ArrowRight className="size-4" />}
        </button>
      </div>
    </Panel>
  );
}

/**
 * The relief along the leg, in a straight line from the stop before: where the way climbs
 * over a ridge or goes down into a valley, which the two heights alone do not tell.
 */
function LegProfile({
  shape,
  locale,
  from,
  to,
  road,
}: {
  shape: NonNullable<ReturnType<typeof profileShape>>;
  locale: Locale;
  from: string;
  to: string;
  /** Read along the Roman road, not the straight line: the captions say which. */
  road: boolean;
}) {
  const { t } = useTranslation();
  const m = (n: number) => formatMetres(n, locale);
  const peak = shape.peak;
  const note = peak
    ? t(`tours.profile_${peak.kind}${road ? "_road" : ""}`, { m: m(peak.m) })
    : null;
  return (
    <figure className="relative mt-2">
      {peak && (
        <span
          aria-hidden
          className="absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-paper bg-accent"
          style={{
            left: `${String(peak.at * 100)}%`,
            top: `${String((peak.y / PROFILE_H) * 2.75)}rem`,
          }}
        />
      )}
      <svg
        viewBox={`0 0 ${String(PROFILE_W)} ${String(PROFILE_H)}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={[t(road ? "tours.profile_road" : "tours.profile", { from, to }), note]
          .filter(Boolean)
          .join(". ")}
        className="block h-11 w-full overflow-visible"
      >
        <path d={shape.area} className="fill-accent/10" />
        {shape.sea !== null && (
          <line
            x1="0"
            x2={PROFILE_W}
            y1={shape.sea}
            y2={shape.sea}
            className="stroke-ink-soft/40"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path
          d={shape.line}
          className="fill-none stroke-accent"
          strokeWidth="1.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {note && (
        <figcaption
          className="mt-0.5 text-[11.5px] text-ink-soft"
          // Under the point it names, as far as one line (about 20 em) allows: on a
          // phone's narrow card it moves left to stay whole.
          style={{
            paddingLeft: `max(0px, min(${String(Math.min(Math.max(peak?.at ?? 0, 0), 0.4) * 100)}%, 100% - 20em))`,
          }}
        >
          {note}
        </figcaption>
      )}
    </figure>
  );
}

/** The text of a stop's verse, in the reader's language, when the stop has no note. */
function StopVerse({ osis, locale }: { osis: string; locale: Locale }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadVerse(osis, locale).then(
      (v) => {
        if (live) setText(v ?? null);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [osis, locale]);
  return text ? (
    <blockquote className="mt-2 border-l-2 border-accent/60 pl-3 font-serif text-[15.5px] leading-relaxed text-ink">
      {text}
    </blockquote>
  ) : null;
}

type Heights = readonly (number | null)[];
type ProfileAlong = (path: readonly LonLat[], n: number) => Promise<Heights>;
/** Heights read along a leg for its profile (leg.ts draws them). */
const LEG_SAMPLES = 48;
const legs = new Map<string, Promise<{ values: Heights; road: boolean }>>();
/**
 * The relief of a leg, read once: along the Roman road when the leg is walked by one
 * (road-paths.json, scripts/build-road-legs.ts), else along the straight line, or through
 * the points a way on foot keeps to round the water (`via`).
 */
function legProfile(
  a: { placeId: string; at: LonLat },
  b: { placeId: string; at: LonLat },
  byRoad: boolean,
  along: ProfileAlong,
  via: readonly LonLat[] = [],
) {
  const key = `${a.placeId}>${b.placeId}${byRoad ? "" : "~"}${via.length > 0 ? "via" : ""}`;
  let got = legs.get(key);
  if (!got) {
    const roadPaths = cachedJson<Readonly<Record<string, LonLat[]>>>("road-paths.json");
    const read = (way: LonLat[] | null) =>
      along(way ?? [a.at, ...via, b.at], LEG_SAMPLES).then((values) => ({
        values,
        road: way !== null,
      }));
    got = byRoad
      ? roadPaths.then(
          (paths) => {
            const back = paths[`${b.placeId}>${a.placeId}`];
            return read(paths[`${a.placeId}>${b.placeId}`] ?? (back ? [...back].reverse() : null));
          },
          // The ways did not load: the straight line for now, not kept, so the next
          // reading tries the road again.
          () => {
            legs.delete(key);
            return read(null);
          },
        )
      : read(null);
    got.catch(() => legs.delete(key));
    legs.set(key, got);
  }
  return got;
}
const legKey = (tour: Tour, i: number) =>
  `${tour.id}:${String(i)}:${tour.stops[i - 1]?.placeId ?? ""}>${tour.stops[i]?.placeId ?? ""}`;
/** The relief of the leg to this stop, read here; the next leg's is read ahead. */
function useLegProfile(tour: Tour, step: number, along: ProfileAlong | undefined) {
  const [leg, setLeg] = useState<{ key: string; values: Heights; road: boolean } | null>(null);
  useEffect(() => {
    if (!along) return;
    let live = true;
    const read = (i: number) => {
      const a = tour.stops[i - 1];
      const b = tour.stops[i];
      return a && b
        ? legProfile(
            a,
            b,
            tour.walked !== false && !b.sea && romanLeg(tour, i),
            along,
            b.sea ? [] : b.via,
          )
        : null;
    };
    const key = legKey(tour, step);
    read(step)?.then(
      (p) => {
        // The same leg read again keeps its state: no new render.
        if (live) setLeg((old) => (old?.key === key ? old : { key, ...p }));
      },
      () => undefined,
    );
    read(step + 1)?.catch(() => undefined);
    return () => {
      live = false;
    };
  }, [tour, step, along]);
  return leg?.key === legKey(tour, step) ? leg : null;
}

/** The legs' lengths along the Roman roads, once loaded. */
function useRoadLegs(): RoadLegs | null {
  const [legs, setLegs] = useState<RoadLegs | null>(null);
  useEffect(() => {
    let live = true;
    void loadRoadLegs().then((v) => {
      if (live) setLegs(v);
    });
    return () => {
      live = false;
    };
  }, []);
  return legs;
}
