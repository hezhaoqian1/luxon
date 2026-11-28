/* global test expect describe */
import { Duration, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const WORK_MATRIX = {
  days: { hours: 8, minutes: 480, seconds: 28800, milliseconds: 28800000 },
  hours: { minutes: 60, seconds: 3600, milliseconds: 3600000 },
  minutes: { seconds: 60, milliseconds: 60000 },
  seconds: { milliseconds: 1000 },
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

describe("Invalid Duration#reconfigure preservation (Batch C1)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("returns the invalid Duration unchanged across reconfigure options under both throwOnInvalid modes", () => {
        withFrozenNow(nowTs, () => {
          Settings.throwOnInvalid = false;
          const inv = Duration.invalid("bad", "bad details");

          for (const throwMode of [false, true]) {
            Settings.throwOnInvalid = throwMode;
            for (const opts of [
              { locale: "fr" },
              { numberingSystem: "arab" },
              { conversionAccuracy: "longterm" },
              { matrix: WORK_MATRIX },
              {},
              undefined,
            ]) {
              let res;
              expect(() => {
                res = opts === undefined ? inv.reconfigure() : inv.reconfigure(opts);
              }).not.toThrow();
              expect(res).toBe(inv);
              expect(res.isValid).toBe(false);
              expect(res.invalidReason).toBe("bad");
              expect(res.invalidExplanation).toBe("bad details");
            }

            // Valid Duration#reconfigure remains unaffected in both modes
            const valid = Duration.fromObject({ hours: 2 }).reconfigure({ locale: "fr" });
            expect(valid.isValid).toBe(true);
            expect(valid.locale).toBe("fr");
            expect(valid.hours).toBe(2);
          }
        });
      });
    });
  }
});
