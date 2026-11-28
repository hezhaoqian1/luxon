/* global test expect describe */
import { Duration, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldThrowOnInvalid = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

describe("Duration.fromISO grammar tightening, digit bounds, and overflow safety (B1)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("rejects empty designators and trailing 'T' while preserving documented valid extensions", () => {
        withFrozenNow(nowTs, () => {
          for (const bad of ["P", "PT", "-P", "-PT", "P1Y2MT", "P1YT", "P1DT", "", "P1Y2W3M"]) {
            const d = Duration.fromISO(bad);
            expect(d.isValid).toBe(false);
            expect(d.invalidReason).toBe("unparsable");
          }

          expect(Duration.fromISO("PT0S").toObject()).toEqual({ seconds: 0 });
          expect(Duration.fromISO("-P1D").toObject()).toEqual({ days: -1 });
          expect(Duration.fromISO("P-5Y-3M").toObject()).toEqual({ years: -5, months: -3 });
          expect(Duration.fromISO("-P-5Y-3M").toObject()).toEqual({ years: 5, months: 3 });
          expect(Duration.fromISO("PT-54M32S").toObject()).toEqual({ minutes: -54, seconds: 32 });
          expect(Duration.fromISO("P1.5Y").toObject()).toEqual({ years: 1.5 });
        });
      });

      test("returns Invalid without throwing on malformed signs like PT1.-5S and numeric overflow", () => {
        withFrozenNow(nowTs, () => {
          for (const bad of [
            "PT1.-5S",
            "PT1,-5S",
            "PT-1.-5S",
            `P${"9".repeat(309)}Y`,
            `PT${"9".repeat(309)}S`,
            `P${"1".repeat(310)}D`,
          ]) {
            let parsed;
            expect(() => {
              parsed = Duration.fromISO(bad);
            }).not.toThrow();
            expect(parsed.isValid).toBe(false);
            expect(parsed.invalidReason).toBe("unparsable");
          }

          // Under Settings.throwOnInvalid = true, malformed/overflow strings throw InvalidDurationError (not InvalidArgumentError)
          Settings.throwOnInvalid = true;
          for (const bad of ["P", "PT1.-5S", `P${"9".repeat(309)}Y`]) {
            expect(() => Duration.fromISO(bad)).toThrow(/unparsable/);
          }
        });
      });

      test("accepts 21+ digit integers and 21+ fractional digits within IEEE 754 float64 range", () => {
        withFrozenNow(nowTs, () => {
          const y1e20 = Duration.fromISO("P100000000000000000000Y");
          expect(y1e20.isValid).toBe(true);
          expect(y1e20.years).toBe(1e20);

          const frac21 = Duration.fromISO("P-0.000030000000000000004M");
          expect(frac21.isValid).toBe(true);
          expect(frac21.months).toBe(-0.000030000000000000004);

          const tiny = Duration.fromISO(`P0.${"0".repeat(323)}5D`);
          expect(tiny.isValid).toBe(true);
          expect(tiny.days).toBe(Number.MIN_VALUE);
        });
      });
    });
  }
});
