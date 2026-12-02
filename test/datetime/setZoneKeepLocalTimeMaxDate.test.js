/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

const MAX_DATE = 8.64e15;

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("DateTime#setZone with keepLocalTime/keepCalendarTime near +-MAX_DATE", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("succeeds near +MAX_DATE for positive-offset IANA and fixed zones whose target timestamp is in range", () => {
        withFrozenSettings(nowTs, () => {
          const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "utc" });
          const expectedObj = {
            year: 275760,
            month: 9,
            day: 13,
            hour: 0,
            minute: 0,
            second: 0,
            millisecond: 0,
          };

          for (const opt of [{ keepLocalTime: true }, { keepCalendarTime: true }]) {
            for (const [zoneName, expectedOffset] of [
              ["Pacific/Kiritimati", 840],
              ["Asia/Tokyo", 540],
              ["Asia/Kathmandu", 345],
              ["Europe/Berlin", 120],
              ["UTC+9", 540],
            ]) {
              const dt = maxUtc.setZone(zoneName, opt);
              expect(dt.isValid).toBe(true);
              expect(dt.zoneName).toBe(zoneName);
              expect(dt.offset).toBe(expectedOffset);
              expect(dt.toObject()).toEqual(expectedObj);
              expect(dt.toMillis()).toBe(MAX_DATE - expectedOffset * 60000);
            }
          }

          // Non-UTC source at +MAX_DATE (275760-09-12T20:00:00-04:00) -> Asia/Tokyo
          const maxNy = DateTime.fromMillis(MAX_DATE, { zone: "America/New_York" });
          const nyToTokyo = maxNy.setZone("Asia/Tokyo", { keepLocalTime: true });
          expect(nyToTokyo.isValid).toBe(true);
          expect(nyToTokyo.toObject()).toEqual(maxNy.toObject());
          expect(nyToTokyo.offset).toBe(540);

          // Edge-band source (MAX_DATE - 2h in UTC+2) -> Pacific/Kiritimati (+14h)
          const edgeUtc2 = DateTime.fromMillis(MAX_DATE - 2 * 3600000, { zone: "UTC+2" });
          const edgeKiri = edgeUtc2.setZone("Pacific/Kiritimati", { keepLocalTime: true });
          expect(edgeKiri.isValid).toBe(true);
          expect(edgeKiri.toObject()).toEqual(expectedObj);
          expect(edgeKiri.toMillis()).toBe(MAX_DATE - 840 * 60000);
        });
      });

      test("succeeds near -MAX_DATE for negative-offset IANA and fixed zones whose target timestamp is in range", () => {
        withFrozenSettings(nowTs, () => {
          const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "utc" });
          const expectedObj = {
            year: -271821,
            month: 4,
            day: 20,
            hour: 0,
            minute: 0,
            second: 0,
            millisecond: 0,
          };

          for (const opt of [{ keepLocalTime: true }, { keepCalendarTime: true }]) {
            for (const zoneName of [
              "America/New_York",
              "Pacific/Honolulu",
              "Pacific/Kiritimati",
              "America/St_Johns",
              "UTC-5",
            ]) {
              const dt = minUtc.setZone(zoneName, opt);
              expect(dt.isValid).toBe(true);
              expect(dt.zoneName).toBe(zoneName);
              expect(dt.offset).toBeLessThan(0);
              expect(dt.toObject()).toEqual(expectedObj);
              expect(dt.toMillis()).toBe(-MAX_DATE - dt.offset * 60000);
              expect(dt.toMillis()).toBeGreaterThan(-MAX_DATE);
            }
          }

          // Non-UTC source at -MAX_DATE (Asia/Tokyo) -> America/New_York
          const minTokyo = DateTime.fromMillis(-MAX_DATE, { zone: "Asia/Tokyo" });
          const tokyoToNy = minTokyo.setZone("America/New_York", { keepLocalTime: true });
          expect(tokyoToNy.isValid).toBe(true);
          expect(tokyoToNy.toObject()).toEqual(minTokyo.toObject());
          expect(tokyoToNy.zoneName).toBe("America/New_York");
        });
      });

      test("still returns Invalid and obeys Settings.throwOnInvalid when target timestamp exceeds +-MAX_DATE", () => {
        withFrozenSettings(nowTs, () => {
          const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "utc" });
          const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "utc" });

          for (const zoneName of ["America/New_York", "Pacific/Honolulu", "UTC-4"]) {
            const overMax = maxUtc.setZone(zoneName, { keepLocalTime: true });
            expect(overMax.isValid).toBe(false);
          }

          for (const zoneName of ["Asia/Tokyo", "Europe/Berlin", "UTC+9"]) {
            const underMin = minUtc.setZone(zoneName, { keepLocalTime: true });
            expect(underMin.isValid).toBe(false);
          }

          Settings.throwOnInvalid = true;

          // In-range boundary conversions must not throw
          expect(maxUtc.setZone("Pacific/Kiritimati", { keepLocalTime: true }).isValid).toBe(true);
          expect(maxUtc.setZone("Asia/Tokyo", { keepCalendarTime: true }).isValid).toBe(true);
          expect(minUtc.setZone("America/New_York", { keepLocalTime: true }).isValid).toBe(true);
          expect(minUtc.setZone("Pacific/Honolulu", { keepCalendarTime: true }).isValid).toBe(true);

          // Out-of-range boundary conversions must throw
          expect(() => maxUtc.setZone("America/New_York", { keepLocalTime: true })).toThrow();
          expect(() => maxUtc.setZone("UTC-4", { keepLocalTime: true })).toThrow();
          expect(() => minUtc.setZone("Asia/Tokyo", { keepLocalTime: true })).toThrow();
          expect(() => minUtc.setZone("UTC+9", { keepLocalTime: true })).toThrow();
        });
      });
    });
  }
});
