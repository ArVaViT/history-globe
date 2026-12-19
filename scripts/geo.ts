// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see LICENSING.md

/** Plane geometry on lon/lat rings, shared by the states' build and the rulers' bands. */

export type Ring = [number, number][];

/**
 * Ray casting: whether the point lies inside the ring.
 *
 * The states' build asks this of the same large rings hundreds of thousands of times. A ring
 * asked often enough gets an index of horizontal bands: the ray from (x, y) can only cross
 * edges that span y, and every such edge is listed in the band holding y, so the answer is
 * the same as the plain loop's, edge for edge, only without the edges far above or below.
 */
export function pointInRing(p: [number, number], ring: Ring): boolean {
  const n = ring.length;
  if (n < BANDED_FROM) return crossings(p, ring, null);
  let seen = asked.get(ring);
  if (seen === undefined || !seen.fits(ring)) asked.set(ring, (seen = new Asked(ring)));
  return crossings(p, ring, seen.bands(ring));
}

/** Rings shorter than this are looped over whole: the index would not pay for itself. */
const BANDED_FROM = 64;
/** A ring is indexed on this many-th question about it. */
const INDEX_AFTER = 8;

const asked = new WeakMap<Ring, Asked>();

/** What is known of one ring: how often it was asked about, and its bands once built. */
class Asked {
  private count = 0;
  private index: Bands | null = null;
  // A ring changed in place since (a point added or dropped) is indexed again.
  private readonly n: number;
  private readonly first: [number, number] | undefined;
  private readonly last: [number, number] | undefined;
  constructor(ring: Ring) {
    this.n = ring.length;
    this.first = ring[0];
    this.last = ring[ring.length - 1];
  }
  fits(ring: Ring): boolean {
    return ring.length === this.n && ring[0] === this.first && ring[this.n - 1] === this.last;
  }
  bands(ring: Ring): Bands | null {
    if (this.index) return this.index;
    this.count++;
    return this.count < INDEX_AFTER ? null : (this.index = bandsOf(ring));
  }
}

type Bands = { y0: number; h: number; edges: Int32Array[] };

function bandsOf(ring: Ring): Bands {
  const n = ring.length;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const pt of ring) {
    y0 = Math.min(y0, pt[1]);
    y1 = Math.max(y1, pt[1]);
  }
  const count = Math.max(1, Math.min(1024, Math.ceil(n / 4)));
  const h = (y1 - y0) / count || 1;
  const lists: number[][] = Array.from({ length: count }, () => []);
  const band = (y: number) => Math.min(count - 1, Math.max(0, Math.floor((y - y0) / h)));
  for (let k = 0, m = n - 1; k < n; m = k++) {
    const yk = ring[k]?.[1] ?? 0;
    const ym = ring[m]?.[1] ?? 0;
    for (let b = band(Math.min(yk, ym)), e = band(Math.max(yk, ym)); b <= e; b++) lists[b]?.push(k);
  }
  return { y0, h, edges: lists.map((l) => Int32Array.from(l)) };
}

/** The ray's crossings with the ring's edges, all of them or those of y's band. */
function crossings([x, y]: [number, number], ring: Ring, bands: Bands | null): boolean {
  const n = ring.length;
  let inside = false;
  if (bands === null) {
    for (let k = 0, m = n - 1; k < n; m = k++) if (crosses(x, y, ring, k, m)) inside = !inside;
    return inside;
  }
  const count = bands.edges.length;
  const b = Math.min(count - 1, Math.max(0, Math.floor((y - bands.y0) / bands.h)));
  const list = bands.edges[b];
  if (!list) return false;
  for (const k of list) if (crosses(x, y, ring, k, k === 0 ? n - 1 : k - 1)) inside = !inside;
  return inside;
}

/** Whether the ray rightward from (x, y) crosses the edge from vertex m to vertex k. */
function crosses(x: number, y: number, ring: Ring, k: number, m: number): boolean {
  const a = ring[k];
  const c = ring[m];
  const xk = a?.[0] ?? 0;
  const yk = a?.[1] ?? 0;
  const xm = c?.[0] ?? 0;
  const ym = c?.[1] ?? 0;
  return yk > y !== ym > y && x < ((xm - xk) * (y - yk)) / (ym - yk) + xk;
}

/** The shoelace area of a ring, in square degrees. */
export const ringArea = (ring: Ring): number =>
  Math.abs(
    ring.reduce((a, [x0, y0], k) => {
      const [x1, y1] = ring[(k + 1) % ring.length] ?? [x0, y0];
      return a + x0 * y1 - x1 * y0;
    }, 0),
  ) / 2;
