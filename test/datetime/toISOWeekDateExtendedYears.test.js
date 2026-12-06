/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultWeekSettings: Settings.defaultWeekSettings,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.defaultWeekSettings = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.defaultWeekSettings = saved.defaultWeekSettings;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("DateTime#toISOWeekDate signed 6-digit extended year formatting", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("formats negative and >9999 weekYears with ISO 8601 signed 6-digit years matching toISODate", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            [DateTime.utc(0, 1, 1), "-000001-W52-6"],
            [DateTime.utc(0, 1, 2), "-000001-W52-7"],
            [DateTime.utc(-1, 12, 31), "-000001-W52-5"],
            [DateTime.utc(-10, 1, 1), "-000010-W01-1"],
            [DateTime.utc(-100, 6, 15), "-000100-W24-5"],
            [DateTime.utc(-118040, 5, 25), "-118040-W21-3"],
            [DateTime.utc(10000, 1, 3), "+010000-W01-1"],
            [DateTime.utc(10000, 6, 1), "+010000-W22-4"],
            [DateTime.utc(118040, 5, 25), "+118040-W21-5"],
          ];

          for (const [dt, expected] of cases) {
            expect(dt.isValid).toBe(true);
            expect(dt.toISOWeekDate()).toBe(expected);
          }
        });
      });

      test("keeps 0000..9999 weekYears in 4-digit format including year-boundary rollovers", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            [DateTime.utc(0, 1, 3), "0000-W01-1"],
            [DateTime.utc(1, 1, 1), "0001-W01-1"],
            [DateTime.utc(1982, 5, 25), "1982-W21-2"],
            [DateTime.utc(2020, 12, 31), "2020-W53-4"],
            [DateTime.utc(9999, 12, 31), "9999-W52-5"],
            [DateTime.utc(10000, 1, 1), "9999-W52-6"],
            [DateTime.utc(10000, 1, 2), "9999-W52-7"],
          ];

          for (const [dt, expected] of cases) {
            expect(dt.isValid).toBe(true);
            expect(dt.toISOWeekDate()).toBe(expected);
          }
        });
      });

      test("remains isolated from locale, calendar, numberingSystem, weekSettings, and returns null for invalid DateTimes", () => {
        withFrozenSettings(nowTs, () => {
          Settings.defaultOutputCalendar = "hebrew";
          Settings.defaultNumberingSystem = "arab";
          Settings.defaultLocale = "ar-EG-u-ca-islamic-nu-arab";
          Settings.defaultWeekSettings = { firstDay: 7, minimalDays: 1, weekend: [5, 6] };
          Settings.resetCaches();

          expect(DateTime.utc(0, 1, 1).toISOWeekDate()).toBe("-000001-W52-6");
          expect(DateTime.utc(10000, 6, 1).toISOWeekDate()).toBe("+010000-W22-4");
          expect(DateTime.utc(1982, 5, 25).toISOWeekDate()).toBe("1982-W21-2");
          expect(DateTime.invalid("because").toISOWeekDate()).toBe(null);
        });
      });
    });
  }
});
