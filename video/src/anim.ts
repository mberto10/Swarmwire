// Timing helpers in the manner of manim: everything is a function of the frame, eased with "smooth".

export type Pt = { x: number; y: number };

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const E = sig(-5);
/** manim's `smooth` rate function. */
export const smooth = (t: number) => clamp01((sig(10 * (clamp01(t) - 0.5)) - E) / (1 - 2 * E));
/** Linear progress of `f` through [start, start + dur], clamped. */
export const lin = (f: number, start: number, dur: number) => clamp01((f - start) / Math.max(1, dur));
/** Smooth progress of `f` through [start, start + dur]. */
export const prog = (f: number, start: number, dur: number) => smooth(lin(f, start, dur));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 → 1 → 0 over a window, with fades of `d` frames. */
export const window01 = (f: number, a: number, b: number, d = 12) => Math.min(prog(f, a, d), 1 - prog(f, b - d, d));
/** A bump 0 → 1 → 0 (for manim's Indicate). */
export const bump = (f: number, start: number, dur = 30) => {
  const t = lin(f, start, dur);
  return t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t);
};
export const qbez = (a: Pt, c: Pt, b: Pt, t: number): Pt => ({
  x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
  y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
});
export const arcCtrl = (a: Pt, b: Pt, lift = 120): Pt => ({ x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - lift });
