/**
 * Contract between the offline construction compiler (construction-plan.ts,
 * construction-bake.ts) and the scene (construction-sites.ts).
 * docs/SPEC-CHANTIERS-ANIMES-2026-12-23.md §4.
 *
 * Everything is in the building's own frame: metres of the recipe, origin at
 * the body's position, before its rotation. Times are seconds of the nominal
 * works (`ConstructionSiteData.seconds`); the scene scales the server's dates
 * onto them, so one asset serves any duration.
 */
import type { Yard } from './construction-yard';

export const CONSTRUCTION_VERSION = 1;
/** Fixed sampling step of the builders' tracks, nominal seconds. */
export const TRACK_STEP = 0.05;
/** A piece that is there from the start (birth) or stays for good (death). */
export const NEVER = 1e6;
/** Seconds a piece takes from the builder's hands to its place. */
export const PIECE_FLIGHT = 0.45;

/** `Away`: nobody is there. `Paint` and `Cheer` are the rebel's (construction-stonemason.ts). */
export const Gesture = { Idle: 0, Lay: 1, Hammer: 2, Walk: 3, Climb: 4, Away: 5, Paint: 6, Cheer: 7 } as const;
export type Gesture = (typeof Gesture)[keyof typeof Gesture];

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Dates and movement of one piece; its vertices are contiguous in the merged mesh. */
export interface PieceTiming {
  /** Number of vertices, in the mesh's own order. */
  count: number;
  birth: number;
  death: number;
  /** Where it comes from (or leaves to), relative to its place, then the hop's height. */
  from: readonly [number, number, number, number];
  /** Flight duration factors, on arrival and on removal. */
  slow: number;
  cut: number;
}
/** `metadata.construction` of each baked mesh. `stock` meshes are centred on
 * their own origin, base at y = 0: the scene places them in the village. */
export interface ConstructionMeshData {
  role: 'building' | 'scaffold' | 'stone-stock' | 'wood-stock' | 'paint';
  /** 9 numbers a piece: count, birth, death, from x, y, z, hop, slow, cut. */
  pieces: number[];
  /** Role `paint`: a picture brushed onto a wall. */
  paint?: PaintTiming;
}
/** A coat of black from the first edge of the picture to the last, then the colours on the way back:
 * when each begins and the seconds it takes. */
export interface PaintTiming {
  black: number;
  blackSeconds: number;
  colours: number;
  coloursSeconds: number;
}
/** Strokes of the brush in one coat, up and down in turn: the painter's arm and the paint go together. */
export const PAINT_STROKES = 10;
export const PIECE_STRIDE = 9;

/** One builder's track: millimetre deltas from sample to sample, run-length gestures. */
export interface EncodedTrack {
  x: number[];
  y: number[];
  z: number[];
  /** What the builder looks at: the piece in hand, or the way ahead. */
  tx: number[];
  ty: number[];
  tz: number[];
  /** gesture, samples, gesture, samples… */
  gestures: number[];
  /** Seconds from one sample to the next, when it is not `TRACK_STEP`. */
  step?: number;
}
/** `metadata.constructionSite` of the baked root. */
export interface ConstructionSiteData {
  version: typeof CONSTRUCTION_VERSION;
  seconds: number;
  /** Ground taken by the building, its scaffold and its ladders: no stock, no carrier. */
  apron: Rect;
  /** Where a carrier hands its load over: outside the apron, near a ladder. */
  gates: Array<{ x: number; z: number }>;
  phases: Array<{ label: string; at: number }>;
  /** When carriers switch from stone to timber; negative without stonework. */
  woodFrom: number;
  /** Builder 0 works on -x, builder 1 on +x. */
  builders: [EncodedTrack, EncodedTrack];
  /** The builders of the other crews, two by two, when the works have more than one. */
  crews?: EncodedTrack[];
  /** Stocks and carriers of works that have ground of their own: the village has no say. */
  yard?: Yard;
  /** Paints what nobody asked for, once the works are over; `Away` the rest of the time. */
  rebel?: EncodedTrack;
  /** When carriers and mason stop, if it is before the end. */
  rest?: number;
}

export interface BuilderTrack {
  samples: number;
  /** Seconds from one sample to the next. */
  step?: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  tx: Float32Array;
  ty: Float32Array;
  tz: Float32Array;
  gesture: Uint8Array;
}
export interface BuilderPoint {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  gesture: Gesture;
}

const AXES = ['x', 'y', 'z', 'tx', 'ty', 'tz'] as const;

/** Keeps one sample out of `every`: long works are read just as smoothly from fewer. */
export function encodeTrack(track: BuilderTrack, every = 1): EncodedTrack {
  const kept = <T extends Float32Array | Uint8Array>(values: T) => values.filter((_, i) => i % every === 0);
  const deltas = (values: Float32Array) => {
    let previous = 0;
    return Array.from(kept(values), (value) => {
      const mm = Math.round(value * 1000),
        delta = mm - previous;
      previous = mm;
      return delta;
    });
  };
  const gestures: number[] = [];
  for (const gesture of kept(track.gesture))
    if (gestures.length && gestures[gestures.length - 2] === gesture) gestures[gestures.length - 1]!++;
    else gestures.push(gesture, 1);
  return {
    x: deltas(track.x),
    y: deltas(track.y),
    z: deltas(track.z),
    tx: deltas(track.tx),
    ty: deltas(track.ty),
    tz: deltas(track.tz),
    gestures,
    ...(every > 1 && { step: every * TRACK_STEP }),
  };
}

export function decodeTrack(encoded: EncodedTrack): BuilderTrack {
  const samples = encoded.x.length;
  const values = (deltas: readonly number[]) => {
    if (deltas.length !== samples) throw new Error('Invalid construction track');
    const out = new Float32Array(samples);
    let mm = 0;
    for (let i = 0; i < samples; i++) out[i] = (mm += deltas[i]!) / 1000;
    return out;
  };
  const gesture = new Uint8Array(samples);
  let at = 0;
  for (let i = 0; i < encoded.gestures.length; i += 2) {
    gesture.fill(encoded.gestures[i]!, at, at + encoded.gestures[i + 1]!);
    at += encoded.gestures[i + 1]!;
  }
  if (samples < 2 || at !== samples) throw new Error('Invalid construction track');
  return {
    samples,
    step: encoded.step ?? TRACK_STEP,
    x: values(encoded.x),
    y: values(encoded.y),
    z: values(encoded.z),
    tx: values(encoded.tx),
    ty: values(encoded.ty),
    tz: values(encoded.tz),
    gesture,
  };
}

/** O(1), allocates nothing: read once per builder and per frame. */
export function sampleTrack(track: BuilderTrack, seconds: number, out: BuilderPoint): BuilderPoint {
  const at = Math.max(0, Math.min(track.samples - 1.001, seconds / (track.step ?? TRACK_STEP))),
    i = Math.floor(at),
    f = at - i;
  for (const axis of AXES) {
    const values = track[axis];
    out[axis] = values[i]! + (values[i + 1]! - values[i]!) * f;
  }
  out.gesture = track.gesture[Math.round(at)] as Gesture;
  return out;
}

/** Nominal seconds of the works at `now`, from the server's dates. Clamped: the
 * client shows the end of the works but never completes them. Without dates,
 * the start. */
export function nominalSeconds(
  now: number,
  startedAt: number | null,
  completesAt: number | null,
  seconds: number,
): number {
  if (startedAt === null || completesAt === null || !(completesAt > startedAt)) return 0;
  return Math.max(0, Math.min(1, (now - startedAt) / (completesAt - startedAt))) * seconds;
}
