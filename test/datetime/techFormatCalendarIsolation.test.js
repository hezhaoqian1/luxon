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
    twoDigitCutoffYear: Settings.twoDigitCutoffYear,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.defaultWeekSettings = null;
    Settings.throwOnInvalid = false;
    Settings.twoDigitCutoffYear = 60;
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
    Settings.twoDigitCutoffYear = saved.twoDigitCutoffYear;
    Settings.resetCaches();
  }
}

function snapshotTechFormats(dt) {
  return {
    iso: dt.toISO(),
    isoDate: dt.toISODate(),
    isoTime: dt.toISOTime(),
    isoWeekDate: dt.toISOWeekDate(),
    rfc2822: dt.toRFC2822(),
    http: dt.toHTTP(),
    sql: dt.toSQL(),
    sqlZone: dt.toSQL({ includeZone: true }),
    sqlDate: dt.toSQLDate(),
    sqlTime: dt.toSQLTime(),
    json: dt.toJSON(),
    string: dt.toString(),
  };
}

describe("toTechFormat isolation from Settings.defaultOutputCalendar and Settings.defaultNumberingSystem", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Wave 7 oracle repro: toHTTP and toRFC2822 stay RFC-compliant and round-trip under buddhist, hebrew, and arab settings", () => {
        withFrozenSettings(nowTs, () => {
          Settings.defaultOutputCalendar = "buddhist";
          let dt = DateTime.fromISO("2024-04-07T02:30:00+11:00", { zone: "Australia/Sydney" });

          expect(dt.toHTTP()).toBe("Sat, 06 Apr 2024 15:30:00 GMT");
          const parsedHttpBuddhist = DateTime.fromHTTP(dt.toHTTP());
          expect(parsedHttpBuddhist.isValid).toBe(true);
          expect(parsedHttpBuddhist.toMillis()).toBe(dt.toMillis());

          expect(dt.toRFC2822()).toBe("Sun, 07 Apr 2024 02:30:00 +1100");
          const parsedRfcBuddhist = DateTime.fromRFC2822(dt.toRFC2822(), { setZone: true });
          expect(parsedRfcBuddhist.isValid).toBe(true);
          expect(parsedRfcBuddhist.toMillis()).toBe(dt.toMillis());
          expect(parsedRfcBuddhist.offset).toBe(660);

          Settings.defaultOutputCalendar = "hebrew";
          expect(dt.toHTTP()).toBe("Sat, 06 Apr 2024 15:30:00 GMT");
          const parsedHttpHebrew = DateTime.fromHTTP(dt.toHTTP());
          expect(parsedHttpHebrew.isValid).toBe(true);
          expect(parsedHttpHebrew.toMillis()).toBe(dt.toMillis());
          expect(dt.toRFC2822()).toBe("Sun, 07 Apr 2024 02:30:00 +1100");

          Settings.defaultNumberingSystem = "arab";
          dt = DateTime.fromISO("2024-04-07T02:30:00+11:00", { zone: "Australia/Sydney" });
          expect(dt.toHTTP()).toBe("Sat, 06 Apr 2024 15:30:00 GMT");
          expect(dt.toRFC2822()).toBe("Sun, 07 Apr 2024 02:30:00 +1100");
          expect(DateTime.fromHTTP(dt.toHTTP()).toMillis()).toBe(dt.toMillis());
          expect(DateTime.fromRFC2822(dt.toRFC2822()).toMillis()).toBe(dt.toMillis());
        });
      });

      test("all technical formatters remain invariant across defaultOutputCalendar, defaultNumberingSystem, defaultLocale, and defaultWeekSettings matrix", () => {
        withFrozenSettings(nowTs, () => {
          const baseDt = DateTime.fromISO("2024-04-07T02:30:00+11:00", {
            zone: "Australia/Sydney",
          });
          const expected = {
            iso: "2024-04-07T02:30:00.000+11:00",
            isoDate: "2024-04-07",
            isoTime: "02:30:00.000+11:00",
            isoWeekDate: "2024-W14-7",
            rfc2822: "Sun, 07 Apr 2024 02:30:00 +1100",
            http: "Sat, 06 Apr 2024 15:30:00 GMT",
            sql: "2024-04-07 02:30:00.000 +11:00",
            sqlZone: "2024-04-07 02:30:00.000 Australia/Sydney",
            sqlDate: "2024-04-07",
            sqlTime: "02:30:00.000 +11:00",
            json: "2024-04-07T02:30:00.000+11:00",
            string: "2024-04-07T02:30:00.000+11:00",
          };
          expect(snapshotTechFormats(baseDt)).toEqual(expected);

          const settingsMatrix = [
            { defaultOutputCalendar: "buddhist" },
            { defaultOutputCalendar: "hebrew" },
            { defaultOutputCalendar: "islamic" },
            { defaultOutputCalendar: "persian" },
            { defaultOutputCalendar: "japanese" },
            { defaultOutputCalendar: "chinese" },
            { defaultOutputCalendar: "coptic" },
            { defaultOutputCalendar: "ethiopic" },
            { defaultOutputCalendar: "roc" },
            { defaultNumberingSystem: "arab" },
            { defaultNumberingSystem: "arabext" },
            { defaultNumberingSystem: "hanidec" },
            { defaultOutputCalendar: "hebrew", defaultNumberingSystem: "arab" },
            { defaultOutputCalendar: "buddhist", defaultNumberingSystem: "arabext" },
            { defaultOutputCalendar: "persian", defaultNumberingSystem: "hanidec" },
            { defaultOutputCalendar: "japanese", defaultNumberingSystem: "arab" },
            { defaultLocale: "ar-EG-u-ca-islamic-nu-arab" },
            { defaultLocale: "th-TH-u-ca-buddhist" },
            { defaultWeekSettings: { firstDay: 7, minimalDays: 1, weekend: [5, 6] } },
            {
              defaultOutputCalendar: "hebrew",
              defaultNumberingSystem: "arab",
              defaultLocale: "ar-EG-u-ca-islamic-nu-arab",
              defaultWeekSettings: { firstDay: 7, minimalDays: 1, weekend: [5, 6] },
            },
            { defaultOutputCalendar: "not_a_cal" },
            { defaultNumberingSystem: "not_a_nu" },
          ];

          for (const cfg of settingsMatrix) {
            Settings.defaultOutputCalendar = cfg.defaultOutputCalendar || null;
            Settings.defaultNumberingSystem = cfg.defaultNumberingSystem || null;
            Settings.defaultLocale = cfg.defaultLocale || "en-US";
            Settings.defaultWeekSettings = cfg.defaultWeekSettings || null;
            Settings.resetCaches();

            // Both pre-existing and newly-created DateTimes must remain isolated
            expect(snapshotTechFormats(baseDt)).toEqual(expected);

            const freshDt = DateTime.fromISO("2024-04-07T02:30:00+11:00", {
              zone: "Australia/Sydney",
            });
            expect(snapshotTechFormats(freshDt)).toEqual(expected);

            const reconfiguredDt = baseDt.reconfigure({
              locale: "ar-EG",
              outputCalendar: "hebrew",
              numberingSystem: "arab",
            });
            expect(snapshotTechFormats(reconfiguredDt)).toEqual(expected);
          }
        });
      });

      test("edge dates, week-year rollovers, offsets, and invalid DateTimes behave identically under non-Gregorian defaults", () => {
        withFrozenSettings(nowTs, () => {
          Settings.defaultOutputCalendar = "hebrew";
          Settings.defaultNumberingSystem = "arab";
          Settings.defaultLocale = "ar-EG-u-ca-islamic-nu-arab";
          Settings.defaultWeekSettings = { firstDay: 7, minimalDays: 1, weekend: [5, 6] };
          Settings.resetCaches();

          const samples = [
            {
              dt: DateTime.utc(2024, 2, 29, 0, 5, 9, 7),
              http: "Thu, 29 Feb 2024 00:05:09 GMT",
              rfc2822: "Thu, 29 Feb 2024 00:05:09 +0000",
              isoWeekDate: "2024-W09-4",
              sql: "2024-02-29 00:05:09.007 Z",
            },
            {
              dt: DateTime.fromISO("2021-01-01T14:30:00.500+05:30", { setZone: true }),
              http: "Fri, 01 Jan 2021 09:00:00 GMT",
              rfc2822: "Fri, 01 Jan 2021 14:30:00 +0530",
              isoWeekDate: "2020-W53-5",
              sql: "2021-01-01 14:30:00.500 +05:30",
            },
            {
              dt: DateTime.fromISO("2024-12-30T23:59:59.000-05:00", { setZone: true }),
              http: "Tue, 31 Dec 2024 04:59:59 GMT",
              rfc2822: "Mon, 30 Dec 2024 23:59:59 -0500",
              isoWeekDate: "2025-W01-1",
              sql: "2024-12-30 23:59:59.000 -05:00",
            },
          ];

          for (const sample of samples) {
            expect(sample.dt.toHTTP()).toBe(sample.http);
            expect(sample.dt.toRFC2822()).toBe(sample.rfc2822);
            expect(sample.dt.toISOWeekDate()).toBe(sample.isoWeekDate);
            expect(sample.dt.toSQL()).toBe(sample.sql);

            const rtHttp = DateTime.fromHTTP(sample.dt.toHTTP());
            expect(rtHttp.isValid).toBe(true);
            expect(rtHttp.toMillis()).toBe(sample.dt.startOf("second").toMillis());

            const rtRfc = DateTime.fromRFC2822(sample.dt.toRFC2822(), { setZone: true });
            expect(rtRfc.isValid).toBe(true);
            expect(rtRfc.toMillis()).toBe(sample.dt.startOf("second").toMillis());
            expect(rtRfc.offset).toBe(sample.dt.offset);

            const rtSql = DateTime.fromSQL(sample.dt.toSQL(), { setZone: true });
            expect(rtSql.isValid).toBe(true);
            expect(rtSql.toMillis()).toBe(sample.dt.toMillis());

            const rtWeek = DateTime.fromISO(sample.dt.toISOWeekDate(), { zone: sample.dt.zone });
            expect(rtWeek.isValid).toBe(true);
            expect(rtWeek.toISODate()).toBe(sample.dt.toISODate());
          }

          const invalid = DateTime.invalid("bad");
          expect(invalid.toISO()).toBe(null);
          expect(invalid.toISODate()).toBe(null);
          expect(invalid.toISOTime()).toBe(null);
          expect(invalid.toISOWeekDate()).toBe(null);
          expect(invalid.toRFC2822()).toBe(null);
          expect(invalid.toHTTP()).toBe(null);
          expect(invalid.toSQL()).toBe(null);
          expect(invalid.toSQLDate()).toBe(null);
          expect(invalid.toSQLTime()).toBe(null);
        });
      });

      test("non-regression: localized toFormat and toLocaleString still honor Settings.defaultOutputCalendar and Settings.defaultNumberingSystem", () => {
        withFrozenSettings(nowTs, () => {
          Settings.defaultOutputCalendar = "buddhist";
          Settings.defaultNumberingSystem = "arab";
          Settings.resetCaches();

          const dt = DateTime.utc(2024, 4, 6, 15, 30, 0);
          expect(dt.outputCalendar).toBe("buddhist");
          expect(dt.numberingSystem).toBe("arab");
          expect(dt.toFormat("yyyy")).toBe("٢٥٦٧");
          expect(dt.toLocaleString({ year: "numeric" })).toContain("٢٥٦٧");
          expect(dt.toHTTP()).toBe("Sat, 06 Apr 2024 15:30:00 GMT");
        });
      });
    });
  }
});
