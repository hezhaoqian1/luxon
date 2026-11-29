/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function withFrozenNow(nowTs, fn) {
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldThrowOnInvalid = Settings.throwOnInvalid;
  try {
    Settings.now = () => nowTs;
    Settings.defaultZone = "system";
    Settings.defaultLocale = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

function runSouthernHemisphereSystemIanaCheck(tz, nowTs, scriptBody) {
  const script = `
import assert from "assert";
const { DateTime, Interval, Settings } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
Settings.now = () => ${nowTs};
Settings.defaultZone = "system";
Settings.defaultLocale = "en-US";
Settings.resetCaches();
${scriptBody}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    env: { ...process.env, TZ: tz },
    stdio: "pipe",
    encoding: "utf8",
  });
}

describe("DateTime#hasSame and DateTime#toRelativeCalendar across equivalent SystemZone and IANAZone DST folds", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("distinguishes fall-back fold occurrences between SystemZone and IANAZone in America/New_York without breaking zone.equals or cross-zone semantics", () => {
        withFrozenNow(nowTs, () => {
          const a = DateTime.fromISO("2020-11-01T01:30:00-04:00", {
            zone: "local",
            locale: "en-US",
          });
          const b = DateTime.fromISO("2020-11-01T01:30:00-05:00", {
            zone: "America/New_York",
            locale: "en-US",
          });
          const bSame = DateTime.fromISO("2020-11-01T01:30:00-04:00", {
            zone: "America/New_York",
            locale: "en-US",
          });

          // Only meaningful when local SystemZone is America/New_York (Jest default TZ)
          if (a.zoneName === "America/New_York") {
            for (const unit of ["hour", "minute", "second", "millisecond"]) {
              expect(a.hasSame(b, unit)).toBe(false);
              expect(b.hasSame(a, unit)).toBe(false);
              expect(a.hasSame(bSame, unit)).toBe(true);
              expect(bSame.hasSame(a, unit)).toBe(true);
            }
            for (const unit of ["day", "month", "year"]) {
              expect(a.hasSame(b, unit)).toBe(true);
              expect(b.hasSame(a, unit)).toBe(true);
            }

            expect(b.toRelativeCalendar({ base: a, unit: "hours" })).toBe("in 1 hour");
            expect(a.toRelativeCalendar({ base: b, unit: "hours" })).toBe("1 hour ago");
            expect(b.toRelativeCalendar({ base: a, unit: "minutes" })).toBe("in 60 minutes");
            expect(b.toRelativeCalendar({ base: a, unit: "seconds" })).toBe("in 3600 seconds");
            expect(Interval.fromDateTimes(a, b).hasSame("hour")).toBe(false);
            expect(Interval.fromDateTimes(a, b).hasSame("day")).toBe(true);

            // Preserve intentional SystemZone !== IANAZone identity semantics
            expect(a.equals(bSame)).toBe(false);
            expect(a.setZone("America/New_York").zone.type).toBe("iana");
          }

          // Cross-zone #584 wall-clock semantics remain intact across distinct zones
          const nyEarly = DateTime.fromISO("2020-11-01T01:30:00-04:00", {
            zone: "America/New_York",
          });
          const nyLate = DateTime.fromISO("2020-11-01T01:30:00-05:00", {
            zone: "America/New_York",
          });
          const chiEarly = DateTime.fromISO("2020-11-01T01:30:00-05:00", {
            zone: "America/Chicago",
          });
          const chiLate = DateTime.fromISO("2020-11-01T01:30:00-06:00", {
            zone: "America/Chicago",
          });
          for (const ny of [nyEarly, nyLate]) {
            for (const chi of [chiEarly, chiLate]) {
              expect(ny.hasSame(chi, "hour")).toBe(true);
              expect(chi.hasSame(ny, "hour")).toBe(true);
            }
          }

          const utcFixed = DateTime.fromISO("2020-11-01T01:30:00Z", { zone: "utc" });
          const utcIana = DateTime.fromISO("2020-11-01T01:30:00Z", { zone: "UTC" });
          expect(nyEarly.hasSame(utcFixed, "hour")).toBe(true);
          expect(utcFixed.hasSame(nyEarly, "hour")).toBe(true);
          expect(nyLate.hasSame(utcIana, "hour")).toBe(true);
          expect(utcIana.hasSame(nyLate, "hour")).toBe(true);
        });
      });

      test("preserves exact SystemZone vs IANAZone toRelativeCalendar and hasSame across Southern Hemisphere DST transitions", () => {
        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "America/Sao_Paulo",
            nowTs,
            `
            const baseLocal = DateTime.fromISO("2018-11-04T01:00:00-02:00", { zone: "local", locale: "en-US" });
            const nextIana = DateTime.fromISO("2018-11-05T00:00:00-02:00", { zone: "America/Sao_Paulo", locale: "en-US" });
            assert.strictEqual(nextIana.toRelativeCalendar({ base: baseLocal }), "tomorrow");
            assert.strictEqual(baseLocal.toRelativeCalendar({ base: nextIana }), "yesterday");
          `
          )
        ).not.toThrow();

        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "Australia/Lord_Howe",
            nowTs,
            `
            const a = DateTime.fromISO("2024-04-07T01:45:00+11:00", { zone: "local", locale: "en-US" });
            const b = DateTime.fromISO("2024-04-07T01:45:00+10:30", { zone: "Australia/Lord_Howe", locale: "en-US" });
            assert.strictEqual(a.hasSame(b, "hour"), false);
            assert.strictEqual(b.hasSame(a, "hour"), false);
            assert.strictEqual(a.hasSame(b, "day"), true);
            assert.strictEqual(b.toRelativeCalendar({ base: a, unit: "hours" }), "in 1 hour");

            const baseLocal = DateTime.fromISO("2024-04-07T01:45:00+10:30", { zone: "local", locale: "en-US" });
            const laterIana = DateTime.fromISO("2024-04-07T02:15:00+10:30", { zone: "Australia/Lord_Howe", locale: "en-US" });
            assert.strictEqual(baseLocal.toRelativeCalendar({ base: laterIana, unit: "hours" }), "1 hour ago");
          `
          )
        ).not.toThrow();

        expect(() =>
          runSouthernHemisphereSystemIanaCheck(
            "Pacific/Chatham",
            nowTs,
            `
            const baseLocal = DateTime.fromISO("2024-09-29T02:50:00+12:45", { zone: "local", locale: "en-US" });
            const laterIana = DateTime.fromISO("2024-09-29T03:15:00+12:45", { zone: "Pacific/Chatham", locale: "en-US" });
            assert.strictEqual(laterIana.toRelativeCalendar({ base: baseLocal, unit: "hours" }), "in 1 hour");
          `
          )
        ).not.toThrow();
      });
    });
  }
});
