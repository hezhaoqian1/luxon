/* global test expect describe */
import { Duration, Settings } from "../../src/luxon";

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

describe("Duration#toISO pure decimal expansion and overflow safety (B2)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("roundtrips large values (>=1e20, 1e21, 1e25, 1e305/1e306, MAX_SAFE_INTEGER) without scientific notation or Infinity", () => {
        withFrozenNow(nowTs, () => {
          for (const [unit, value] of [
            ["years", 1e20],
            ["years", 1e21],
            ["years", 1e25],
            ["hours", -1e21],
            ["seconds", Number.MAX_SAFE_INTEGER],
            ["seconds", 1e305],
            ["seconds", 1e306],
            ["seconds", -1e306],
          ]) {
            const orig = Duration.fromObject({ [unit]: value });
            const iso = orig.toISO();
            expect(typeof iso).toBe("string");
            expect(iso).not.toMatch(/e/i);
            expect(iso).not.toContain("Infinity");

            const parsed = Duration.fromISO(iso);
            expect(parsed.isValid).toBe(true);
            expect(parsed.get(unit)).toBe(value);
          }
        });
      });

      test("handles tiny decimals and quarters without '-0' emission or scientific notation", () => {
        withFrozenNow(nowTs, () => {
          const qDur = Duration.fromObject({ quarters: -0.00001 });
          const qIso = qDur.toISO();
          expect(qIso).not.toMatch(/e/i);
          const qParsed = Duration.fromISO(qIso);
          expect(qParsed.isValid).toBe(true);
          expect(qParsed.months).toBeCloseTo(-0.00003, 12);

          const dSmall = Duration.fromObject({ days: 1e-7 });
          expect(dSmall.toISO()).toBe("P0.0000001D");
          expect(Duration.fromISO(dSmall.toISO()).days).toBe(1e-7);

          const tinyNeg = Duration.fromObject({ days: -1e-22 });
          const tinyNegIso = tinyNeg.toISO();
          expect(tinyNegIso).toBe("P-0.0000000000000000000001D");
          expect(tinyNegIso).not.toMatch(/e/i);
          expect(tinyNegIso).not.toMatch(/-0(?=[YMWDHS])/);
          const tinyParsed = Duration.fromISO(tinyNegIso);
          expect(tinyParsed.isValid).toBe(true);
          expect(tinyParsed.days).toBe(-1e-22);
        });
      });

      test("avoids Infinity in months + quarters * 3 and seconds + milliseconds / 1000 extreme sums and guards non-finite shifted durations", () => {
        withFrozenNow(nowTs, () => {
          // True sum > Number.MAX_VALUE: emits exact plain decimal ISO string without Infinity or e
          const qOverflow = Duration.fromObject({ quarters: 1e308 }).toISO();
          expect(qOverflow).toBe(`P3${"0".repeat(308)}M`);
          expect(qOverflow).not.toContain("Infinity");
          expect(qOverflow).not.toMatch(/e/i);

          // Spurious intermediate overflow where true sum (-1.5e308) is finite: exact roundtrip!
          const qFiniteCancel = Duration.fromObject({
            months: 1.5e308,
            quarters: -1e308,
          }).toISO();
          expect(qFiniteCancel).not.toContain("Infinity");
          expect(qFiniteCancel).not.toMatch(/e/i);
          const parsedCancel = Duration.fromISO(qFiniteCancel);
          expect(parsedCancel.isValid).toBe(true);
          expect(parsedCancel.months).toBe(-1.5e308);

          // Both MAX_VALUE for months + quarters and seconds + milliseconds never emit Infinity
          const maxMQ = Duration.fromObject({
            months: Number.MAX_VALUE,
            quarters: Number.MAX_VALUE,
          }).toISO();
          expect(maxMQ).not.toContain("Infinity");
          expect(maxMQ).not.toMatch(/e/i);

          const maxSecMs = Duration.fromObject({
            seconds: Number.MAX_VALUE,
            milliseconds: Number.MAX_VALUE,
          }).toISO();
          expect(maxSecMs).not.toContain("Infinity");
          expect(maxSecMs).not.toMatch(/e/i);

          // Already-Infinity unit produced by overflowing shiftTo must not be fed into digit multiplication
          const shiftedInf = Duration.fromObject({ years: 1e308 }).shiftTo("milliseconds");
          expect(shiftedInf.toISO()).toBe("PTInfinityS");
        });
      });
    });
  }
});
