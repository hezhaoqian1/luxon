/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";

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

// Minimal partial custom matrix omitting unused keys (e.g. "years", "months")
const PARTIAL_WORK_MATRIX = {
  days: { milliseconds: 8 * 3600000 },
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

describe("DateTime#plus/minus and Interval.after/before forward Duration conversionAccuracy and matrix", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    test(`preserves conversionAccuracy ('longterm') for fractional calendar durations (${season})`, () => {
      withFrozenNow(nowTs, () => {
        const base = DateTime.utc(2024, 1, 1, 0, 0, 0);

        // longterm 0.5 years = 0.5 * 365.2425 * 86400000 = 15778476000 ms (NOT casual 15768000000 ms)
        const halfYearLong = Duration.fromObject(
          { years: 0.5 },
          { conversionAccuracy: "longterm" }
        );
        const expectedLongYearMs = halfYearLong.as("milliseconds");
        expect(expectedLongYearMs).toBe(15778476000);
        expect(base.plus(halfYearLong).toMillis() - base.toMillis()).toBe(expectedLongYearMs);
        expect(base.toMillis() - base.minus(halfYearLong).toMillis()).toBe(expectedLongYearMs);

        // longterm 1.5 years (integer calendar year + fractional longterm year)
        const oneHalfYearLong = Duration.fromObject(
          { years: 1.5 },
          { conversionAccuracy: "longterm" }
        );
        const expectedPlusOneHalf = DateTime.utc(2025, 1, 1).toMillis() + expectedLongYearMs;
        const expectedMinusOneHalf = DateTime.utc(2023, 1, 1).toMillis() - expectedLongYearMs;
        expect(base.plus(oneHalfYearLong).toMillis()).toBe(expectedPlusOneHalf);
        expect(base.minus(oneHalfYearLong).toMillis()).toBe(expectedMinusOneHalf);

        // longterm 0.5 months = 0.5 * (146097 / 4800) * 86400000 = 1314873000 ms (NOT casual 1296000000 ms)
        const halfMonthLong = Duration.fromObject(
          { months: 0.5 },
          { conversionAccuracy: "longterm" }
        );
        const expectedLongMonthMs = halfMonthLong.as("milliseconds");
        expect(expectedLongMonthMs).toBe(1314873000);
        expect(base.plus(halfMonthLong).toMillis() - base.toMillis()).toBe(expectedLongMonthMs);
        expect(base.toMillis() - base.minus(halfMonthLong).toMillis()).toBe(expectedLongMonthMs);

        // Interval.after / Interval.before preserve longterm conversionAccuracy
        expect(Interval.after(base, halfYearLong).length("milliseconds")).toBe(expectedLongYearMs);
        expect(Interval.before(base, halfYearLong).length("milliseconds")).toBe(expectedLongYearMs);
        expect(Interval.after(base, oneHalfYearLong).end.toMillis()).toBe(expectedPlusOneHalf);
        expect(Interval.before(base, oneHalfYearLong).start.toMillis()).toBe(expectedMinusOneHalf);
        expect(Interval.after(base, halfMonthLong).length("milliseconds")).toBe(
          expectedLongMonthMs
        );
        expect(Interval.before(base, halfMonthLong).length("milliseconds")).toBe(
          expectedLongMonthMs
        );
      });
    });

    test(`preserves full and partial custom matrix across UTC and Northern/Southern DST transitions (${season})`, () => {
      withFrozenNow(nowTs, () => {
        const base = DateTime.utc(2024, 1, 1, 0, 0, 0);

        for (const mat of [WORK_MATRIX, PARTIAL_WORK_MATRIX]) {
          const halfWorkDay = Duration.fromObject({ days: 0.5 }, { matrix: mat });
          expect(() => base.plus(halfWorkDay)).not.toThrow();
          expect(() => base.minus(halfWorkDay)).not.toThrow();
          expect(base.plus(halfWorkDay).toMillis() - base.toMillis()).toBe(4 * 3600000);
          expect(base.toMillis() - base.minus(halfWorkDay).toMillis()).toBe(4 * 3600000);

          // 1.5 workdays: 1 calendar day + 4 hours (partial matrix must not fail on zero unused keys)
          const oneHalfWorkDay = Duration.fromObject({ days: 1.5 }, { matrix: mat });
          expect(base.plus(oneHalfWorkDay).toMillis()).toBe(
            DateTime.utc(2024, 1, 2, 4, 0, 0).toMillis()
          );
          expect(base.minus(oneHalfWorkDay).toMillis()).toBe(
            DateTime.utc(2023, 12, 30, 20, 0, 0).toMillis()
          );

          // Integer-only calendar duration with partial/empty custom matrix short-circuits millisToAdd=0
          const twoDays = Duration.fromObject({ days: 2 }, { matrix: mat });
          expect(base.plus(twoDays).toMillis()).toBe(DateTime.utc(2024, 1, 3, 0, 0, 0).toMillis());
          expect(base.minus(twoDays).toMillis()).toBe(
            DateTime.utc(2023, 12, 30, 0, 0, 0).toMillis()
          );

          // Northern Hemisphere DST spring-forward: America/New_York 2024-03-10 02:00 -> 03:00
          const nySpring = DateTime.fromISO("2024-03-10T00:00:00", { zone: "America/New_York" });
          const nySpringPlus = nySpring.plus(halfWorkDay);
          expect(nySpringPlus.toMillis() - nySpring.toMillis()).toBe(4 * 3600000);
          expect(nySpringPlus.hour).toBe(5);
          expect(nySpringPlus.minus(halfWorkDay).toMillis()).toBe(nySpring.toMillis());

          // Northern Hemisphere DST fall-back: America/New_York 2024-11-03 02:00 -> 01:00
          const nyFall = DateTime.fromISO("2024-11-03T00:00:00", { zone: "America/New_York" });
          const nyFallPlus = nyFall.plus(halfWorkDay);
          expect(nyFallPlus.toMillis() - nyFall.toMillis()).toBe(4 * 3600000);
          expect(nyFallPlus.hour).toBe(3);
          expect(nyFallPlus.minus(halfWorkDay).toMillis()).toBe(nyFall.toMillis());

          // Southern Hemisphere DST spring-forward: Australia/Sydney 2024-10-06 02:00 -> 03:00
          const sydSpring = DateTime.fromISO("2024-10-06T00:00:00", { zone: "Australia/Sydney" });
          const sydSpringPlus = sydSpring.plus(halfWorkDay);
          expect(sydSpringPlus.toMillis() - sydSpring.toMillis()).toBe(4 * 3600000);
          expect(sydSpringPlus.hour).toBe(5);
          expect(sydSpringPlus.minus(halfWorkDay).toMillis()).toBe(sydSpring.toMillis());

          // Southern Hemisphere DST fall-back: Australia/Sydney 2024-04-07 03:00 -> 02:00
          const sydFall = DateTime.fromISO("2024-04-07T00:00:00", { zone: "Australia/Sydney" });
          const sydFallPlus = sydFall.plus(halfWorkDay);
          expect(sydFallPlus.toMillis() - sydFall.toMillis()).toBe(4 * 3600000);
          expect(sydFallPlus.hour).toBe(3);
          expect(sydFallPlus.minus(halfWorkDay).toMillis()).toBe(sydFall.toMillis());

          // Interval.after / Interval.before preserve custom matrix on UTC and DST dates
          expect(Interval.after(base, halfWorkDay).length("milliseconds")).toBe(4 * 3600000);
          expect(Interval.before(base, halfWorkDay).length("milliseconds")).toBe(4 * 3600000);
          const ivAfterDst = Interval.after(nySpring, halfWorkDay);
          const ivBeforeDst = Interval.before(nySpringPlus, halfWorkDay);
          expect(ivAfterDst.length("milliseconds")).toBe(4 * 3600000);
          expect(ivAfterDst.end.hour).toBe(5);
          expect(ivBeforeDst.length("milliseconds")).toBe(4 * 3600000);
          expect(ivBeforeDst.start.toMillis()).toBe(nySpring.toMillis());
        }
      });
    });
  }
});
