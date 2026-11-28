/* global test expect describe */
import { Duration, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const ORDERED_UNITS = [
  "years",
  "quarters",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
];

function buildWorkMatrix() {
  const ms = {
    milliseconds: 1,
    seconds: 1000,
    minutes: 60000,
    hours: 3600000,
    days: 8 * 3600000,
    weeks: 5 * 8 * 3600000,
    months: 4 * 5 * 8 * 3600000,
    quarters: 3 * 4 * 5 * 8 * 3600000,
    years: 12 * 4 * 5 * 8 * 3600000,
  };
  const m = {};
  for (let i = 0; i < ORDERED_UNITS.length - 1; i++) {
    const hi = ORDERED_UNITS[i];
    m[hi] = {};
    for (let j = i + 1; j < ORDERED_UNITS.length; j++) {
      const lo = ORDERED_UNITS[j];
      m[hi][lo] = ms[hi] / ms[lo];
    }
  }
  return m;
}

const WORK_MATRIX = buildWorkMatrix();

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

describe("Duration#reconfigure conversionAccuracy matrix sync (A1)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("reconfigure({ conversionAccuracy }) updates matrix across casual/longterm/custom while locale-only keeps custom matrix", () => {
        withFrozenNow(nowTs, () => {
          const casualToLong = Duration.fromObject({ years: 1 }).reconfigure({
            conversionAccuracy: "longterm",
          });
          expect(casualToLong.conversionAccuracy).toBe("longterm");
          expect(casualToLong.as("days")).toBeCloseTo(365.2425, 9);

          const longToCasual = Duration.fromObject(
            { years: 1 },
            { conversionAccuracy: "longterm" }
          ).reconfigure({ conversionAccuracy: "casual" });
          expect(longToCasual.conversionAccuracy).toBe("casual");
          expect(longToCasual.as("days")).toBe(365);

          const customToLong = Duration.fromObject(
            { days: 1 },
            { matrix: WORK_MATRIX }
          ).reconfigure({ conversionAccuracy: "longterm" });
          expect(customToLong.as("hours")).toBe(24);

          const customToCasual = Duration.fromObject(
            { days: 1 },
            { matrix: WORK_MATRIX }
          ).reconfigure({ conversionAccuracy: "casual" });
          expect(customToCasual.as("hours")).toBe(24);

          const customLocaleOnly = Duration.fromObject(
            { days: 1 },
            { matrix: WORK_MATRIX }
          ).reconfigure({ locale: "fr" });
          expect(customLocaleOnly.locale).toBe("fr");
          expect(customLocaleOnly.as("hours")).toBe(8);

          const explicitMatrixWins = Duration.fromObject({ days: 1 }).reconfigure({
            conversionAccuracy: "longterm",
            matrix: WORK_MATRIX,
          });
          expect(explicitMatrixWins.conversionAccuracy).toBe("longterm");
          expect(explicitMatrixWins.as("hours")).toBe(8);
        });
      });
    });
  }
});
