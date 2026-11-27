/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.resetCaches();
  }
}

const BASE_MS = Date.UTC(2024, 5, 1, 0, 0, 0);
const H = 3600_000;
const span = (h1, h2, z1 = "UTC", z2 = z1) =>
  Interval.fromDateTimes(
    DateTime.fromMillis(BASE_MS + h1 * H, { zone: z1 }),
    DateTime.fromMillis(BASE_MS + h2 * H, { zone: z2 })
  );

function spansOf(list) {
  return list.map((iv) => [iv.start.toMillis(), iv.end.toMillis()]);
}

function permutations(arr) {
  if (arr.length <= 1) return [arr.slice()];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    for (const p of permutations(rest)) {
      out.push([arr[i], ...p]);
    }
  }
  return out;
}

describe("Interval set algebra, empty-interval semantics, and Invalid guards", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Interval.merge is commutative and permutation-invariant with same-start empty intervals", () => {
        withFrozenNow(nowTs, () => {
          const empty0 = span(0, 0);
          const full = span(0, 10);
          const half = span(0, 5);
          const expectedFull = [[BASE_MS, BASE_MS + 10 * H]];

          // 2-element commutativity: [0,0) + [0,10) vs [0,10) + [0,0)
          expect(spansOf(Interval.merge([empty0, full]))).toEqual(expectedFull);
          expect(spansOf(Interval.merge([full, empty0]))).toEqual(expectedFull);

          // All 6 permutations of [[0,10), [0,0), [0,5)] collapse to single [[0,10)] without mutating input
          for (const perm of permutations([full, empty0, half])) {
            const snapshot = perm.slice();
            const merged = Interval.merge(perm);
            expect(perm).toEqual(snapshot);
            expect(spansOf(merged)).toEqual(expectedFull);
          }

          // Empty interval inside or at the end of a non-empty interval is absorbed regardless of order
          const emptyMid = span(5, 5);
          const emptyEnd = span(10, 10);
          expect(spansOf(Interval.merge([full, emptyMid]))).toEqual(expectedFull);
          expect(spansOf(Interval.merge([emptyMid, full]))).toEqual(expectedFull);
          expect(spansOf(Interval.merge([full, emptyEnd]))).toEqual(expectedFull);
          expect(spansOf(Interval.merge([emptyEnd, full]))).toEqual(expectedFull);

          // Isolated empty intervals that neither overlap nor abut any non-empty span are preserved
          expect(spansOf(Interval.merge([emptyMid]))).toEqual([[BASE_MS + 5 * H, BASE_MS + 5 * H]]);
          expect(spansOf(Interval.merge([span(8, 10), emptyMid, span(0, 2)]))).toEqual([
            [BASE_MS, BASE_MS + 2 * H],
            [BASE_MS + 5 * H, BASE_MS + 5 * H],
            [BASE_MS + 8 * H, BASE_MS + 10 * H],
          ]);
        });
      });

      test("Interval.merge filters out Invalid, null, and undefined items without corrupting sort or output", () => {
        withFrozenNow(nowTs, () => {
          const inv = Interval.invalid("bad");
          const a = span(0, 6);
          const b = span(4, 10);
          const c = span(10, 12);

          expect(Interval.merge([inv])).toEqual([]);
          expect(Interval.merge([null, undefined, inv])).toEqual([]);

          const merged = Interval.merge([c, inv, a, null, b, undefined]);
          expect(merged.every((iv) => iv && iv.isValid)).toBe(true);
          expect(spansOf(merged)).toEqual([[BASE_MS, BASE_MS + 12 * H]]);
        });
      });

      test("Interval#overlaps is false for empty intervals (matching intersection() !== null) while engulfs preserves endpoint bounds", () => {
        withFrozenNow(nowTs, () => {
          const full = span(0, 10);
          const emptyStart = span(0, 0);
          const emptyInside = span(5, 5);
          const emptyEnd = span(10, 10);
          const emptyOutside = span(20, 20);
          const crossZoneEmptyInside = span(5, 5, "Pacific/Kiritimati", "Pacific/Niue");

          const emptyCases = [
            [full, emptyInside],
            [emptyInside, full],
            [emptyInside, emptyInside],
            [full, emptyStart],
            [emptyStart, full],
            [full, emptyEnd],
            [emptyEnd, full],
            [full, crossZoneEmptyInside],
            [crossZoneEmptyInside, full],
          ];
          for (const [a, b] of emptyCases) {
            expect(a.intersection(b)).toBeNull();
            expect(a.overlaps(b)).toBe(false);
          }

          // Non-empty overlap still returns true
          expect(span(0, 6).overlaps(span(4, 10))).toBe(true);
          expect(span(0, 5).overlaps(span(5, 10))).toBe(false);

          // Guardrail: engulfs preserves documented endpoint-bound contract (a.s <= b.s && a.e >= b.e)
          expect(full.engulfs(emptyInside)).toBe(true);
          expect(full.engulfs(emptyStart)).toBe(true);
          expect(full.engulfs(emptyEnd)).toBe(true);
          expect(full.engulfs(emptyOutside)).toBe(false);
        });
      });

      test("Invalid Interval and null/invalid-arg guards do not throw across isEmpty, mapEndpoints, intersection, union, and predicates", () => {
        withFrozenNow(nowTs, () => {
          const valid = span(2, 6);
          const invalid = Interval.invalid("bad");

          // isEmpty() on Invalid returns false instead of throwing TypeError
          expect(invalid.isEmpty()).toBe(false);

          // mapEndpoints() on Invalid returns Invalid without invoking callback on undefined
          const mapped = invalid.mapEndpoints((d) => d.toUTC());
          expect(Interval.isInterval(mapped)).toBe(true);
          expect(mapped.isValid).toBe(false);
          expect(mapped.invalidReason).toBe("bad");

          // valid.intersection(invalid) and valid.union(invalid) return Invalid without throwing (throwOnInvalid=false)
          const interInv = valid.intersection(invalid);
          expect(Interval.isInterval(interInv)).toBe(true);
          expect(interInv.isValid).toBe(false);

          const unionInv = valid.union(invalid);
          expect(Interval.isInterval(unionInv)).toBe(true);
          expect(unionInv.isValid).toBe(false);

          // null/undefined operands on binary ops & predicates must not crash
          expect(() => valid.intersection(null)).not.toThrow();
          const interNull = valid.intersection(null);
          expect(interNull === null || (Interval.isInterval(interNull) && !interNull.isValid)).toBe(
            true
          );

          expect(() => valid.union(null)).not.toThrow();
          const unionNull = valid.union(null);
          expect(unionNull === null || (Interval.isInterval(unionNull) && !unionNull.isValid)).toBe(
            true
          );

          expect(valid.overlaps(null)).toBe(false);
          expect(valid.overlaps(invalid)).toBe(false);
          expect(invalid.overlaps(valid)).toBe(false);
          expect(valid.abutsStart(invalid)).toBe(false);
          expect(valid.abutsEnd(invalid)).toBe(false);
          expect(valid.engulfs(invalid)).toBe(false);
          expect(valid.equals(invalid)).toBe(false);
        });
      });

      test("Interval#lastDateTime returns null for empty and invalid intervals and e - 1ms for non-empty intervals", () => {
        withFrozenNow(nowTs, () => {
          const t = DateTime.utc(2024, 6, 1, 11, 0, 0);
          const empty = Interval.fromDateTimes(t, t);
          const oneMs = Interval.fromDateTimes(t, t.plus(1));
          const invalid = Interval.invalid("bad");

          expect(empty.lastDateTime).toBeNull();
          expect(invalid.lastDateTime).toBeNull();
          expect(oneMs.lastDateTime.toMillis()).toBe(t.toMillis());
          expect(oneMs.contains(oneMs.lastDateTime)).toBe(true);
        });
      });

      test("Interval.fromISO under Settings.throwOnInvalid=true throws InvalidIntervalError (not InvalidDurationError) on malformed halves", () => {
        withFrozenNow(nowTs, () => {
          const oldThrow = Settings.throwOnInvalid;
          try {
            Settings.throwOnInvalid = true;
            for (const bad of ["2020-01-01/bad", "bad/2020-01-01"]) {
              let caught = null;
              try {
                Interval.fromISO(bad);
              } catch (err) {
                caught = err;
              }
              expect(caught).not.toBeNull();
              expect(caught.constructor.name).toBe("InvalidIntervalError");
              expect(caught.message).toMatch(/^Invalid Interval:/);
            }
          } finally {
            Settings.throwOnInvalid = oldThrow;
          }
        });
      });
    });
  }
});
