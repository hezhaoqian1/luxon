/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";
import { InvalidUnitError } from "../../src/errors";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultLocale: Settings.defaultLocale,
    defaultZone: Settings.defaultZone,
    defaultWeekSettings: Settings.defaultWeekSettings,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultLocale = "en-US";
    Settings.defaultZone = "America/New_York";
    Settings.defaultWeekSettings = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultWeekSettings = saved.defaultWeekSettings;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("Interval#hasSame with useLocaleWeeks option", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("respects Sunday-start (en-US), Monday-start (de-DE), and Saturday-start (ar-EG) locales and half-open boundaries", () => {
        withFrozenSettings(nowTs, () => {
          // 2024-06-07 Fri, 2024-06-08 Sat, 2024-06-09 Sun, 2024-06-10 Mon
          const cases = [
            // [locale, startISO, endISO, expectedLocale, expectedISO]
            ["en-US", "2024-06-08T12:00:00Z", "2024-06-09T12:00:00Z", false, true], // Sat -> Sun
            ["en-US", "2024-06-09T12:00:00Z", "2024-06-10T12:00:00Z", true, false], // Sun -> Mon
            ["en-US", "2024-06-09T00:00:00Z", "2024-06-16T00:00:00Z", true, false], // Exact Sun..NextSun half-open
            ["en-US", "2024-06-09T00:00:00Z", "2024-06-16T00:00:00.001Z", false, false], // +1ms into next Sun
            ["en-US", "2024-06-08T23:00:00Z", "2024-06-09T00:00:00Z", true, true], // Ends at Sun 00:00 (last instant Sat)
            ["en-US", "2024-06-08T23:00:00Z", "2024-06-09T00:00:00.001Z", false, true], // Enters Sun by 1ms
            ["de-DE", "2024-06-08T12:00:00Z", "2024-06-09T12:00:00Z", true, true], // Sat -> Sun
            ["de-DE", "2024-06-09T12:00:00Z", "2024-06-10T12:00:00Z", false, false], // Sun -> Mon
            ["ar-EG", "2024-06-07T12:00:00Z", "2024-06-08T12:00:00Z", false, true], // Fri -> Sat
            ["ar-EG", "2024-06-08T12:00:00Z", "2024-06-09T12:00:00Z", true, true], // Sat -> Sun
            ["ar-EG", "2024-06-09T12:00:00Z", "2024-06-10T12:00:00Z", true, false], // Sun -> Mon
            ["ar-EG", "2024-06-08T00:00:00Z", "2024-06-15T00:00:00Z", true, false], // Exact Sat..NextSat half-open
            ["ar-EG", "2024-06-08T00:00:00Z", "2024-06-15T00:00:00.001Z", false, false], // +1ms into next Sat
          ];

          for (const [locale, startISO, endISO, expectedLocale, expectedISO] of cases) {
            const s = DateTime.fromISO(startISO, { zone: "UTC", locale });
            const e = DateTime.fromISO(endISO, { zone: "UTC", locale });
            const iv = Interval.fromDateTimes(s, e);

            for (const unit of ["week", "weeks"]) {
              expect(iv.hasSame(unit, { useLocaleWeeks: true })).toBe(expectedLocale);
              expect(iv.hasSame(unit, { useLocaleWeeks: true })).toBe(
                iv.count(unit, { useLocaleWeeks: true }) === 1
              );
              // Non-regression: omitted, false, {}, and null all use ISO Monday-start weeks
              expect(iv.hasSame(unit)).toBe(expectedISO);
              expect(iv.hasSame(unit, { useLocaleWeeks: false })).toBe(expectedISO);
              expect(iv.hasSame(unit, {})).toBe(expectedISO);
              expect(iv.hasSame(unit, null)).toBe(expectedISO);
            }
          }
        });
      });

      test("matches Interval#count across DST transition weekends in six IANA zones", () => {
        withFrozenSettings(nowTs, () => {
          // Each transition spans Saturday 23:00 -> Sunday morning across DST spring-forward or fall-back.
          const dstWeekends = [
            ["Australia/Sydney", "2024-04-06T23:00:00", "2024-04-07T03:00:00"], // fall-back
            ["Australia/Sydney", "2024-10-05T23:00:00", "2024-10-06T04:00:00"], // spring-forward
            ["Pacific/Auckland", "2024-04-06T23:00:00", "2024-04-07T03:00:00"], // fall-back
            ["Pacific/Auckland", "2024-09-28T23:00:00", "2024-09-29T04:00:00"], // spring-forward
            ["America/Santiago", "2024-04-06T23:00:00", "2024-04-07T02:00:00"], // midnight fall-back
            ["America/Santiago", "2024-09-07T23:00:00", "2024-09-08T02:00:00"], // midnight spring-forward
            ["America/New_York", "2024-03-09T23:00:00", "2024-03-10T04:00:00"], // spring-forward
            ["America/New_York", "2024-11-02T23:00:00", "2024-11-03T03:00:00"], // fall-back
            ["America/Havana", "2025-03-08T23:00:00", "2025-03-09T02:00:00"], // midnight spring-forward
            ["America/Havana", "2024-11-02T23:00:00", "2024-11-03T02:00:00"], // fall-back
            ["Europe/London", "2024-03-30T23:00:00", "2024-03-31T03:00:00"], // spring-forward
            ["Europe/London", "2024-10-26T23:00:00", "2024-10-27T03:00:00"], // fall-back
          ];

          for (const [zone, startLocal, endLocal] of dstWeekends) {
            for (const [locale, expectedLocale] of [
              ["en-US", false], // Sunday-start: Sat -> Sun crosses locale week
              ["de-DE", true], // Monday-start: Sat -> Sun stays in same locale week
              ["ar-EG", true], // Saturday-start: Sat -> Sun stays in same locale week
            ]) {
              const s = DateTime.fromISO(startLocal, { zone, locale });
              const e = DateTime.fromISO(endLocal, { zone, locale });
              const iv = Interval.fromDateTimes(s, e);
              expect(iv.hasSame("week", { useLocaleWeeks: true })).toBe(expectedLocale);
              expect(iv.hasSame("weeks", { useLocaleWeeks: true })).toBe(expectedLocale);
              expect(iv.count("weeks", { useLocaleWeeks: true }) === 1).toBe(expectedLocale);
              expect(iv.hasSame("week")).toBe(true);
            }
          }

          // Backward midnight rollover (both endpoints on Saturday, yet visits 00:00..00:00:59 Sunday):
          // America/Moncton 1995-10-28 (Sat) -> 1995-10-29 00:01 (Sun) -> 1995-10-28 23:01 (Sat)
          // America/St_Johns 2009-10-31 (Sat) -> 2009-11-01 00:01 (Sun) -> 2009-10-31 23:01 (Sat)
          for (const [zone, sIso, eIso] of [
            ["America/Moncton", "1995-10-28T23:30:00-03:00", "1995-10-28T23:45:00-04:00"],
            ["America/St_Johns", "2009-10-31T23:30:00-02:30", "2009-10-31T23:45:00-03:30"],
          ]) {
            const ivEn = Interval.fromDateTimes(
              DateTime.fromISO(sIso, { zone, locale: "en-US" }),
              DateTime.fromISO(eIso, { zone, locale: "en-US" })
            );
            expect(ivEn.hasSame("week")).toBe(true);
            expect(ivEn.hasSame("week", { useLocaleWeeks: true })).toBe(false);
            expect(ivEn.count("weeks", { useLocaleWeeks: true })).toBe(2);

            const ivDe = Interval.fromDateTimes(
              DateTime.fromISO(sIso, { zone, locale: "de-DE" }),
              DateTime.fromISO(eIso, { zone, locale: "de-DE" })
            );
            expect(ivDe.hasSame("week", { useLocaleWeeks: true })).toBe(true);
          }
        });
      });

      test("supports custom weekSettings and Settings.defaultWeekSettings", () => {
        withFrozenSettings(nowTs, () => {
          // 2024-05-14 Tue -> 2024-05-16 Thu crosses a Wednesday-start (firstDay: 3) week
          const wedStart = DateTime.utc(2024, 5, 14).reconfigure({
            locale: "en-US",
            weekSettings: { firstDay: 3, minimalDays: 4, weekend: [6, 7] },
          });
          const thuEnd = DateTime.utc(2024, 5, 16);
          const ivWed = Interval.fromDateTimes(wedStart, thuEnd);
          expect(ivWed.hasSame("week")).toBe(true);
          expect(ivWed.hasSame("week", { useLocaleWeeks: true })).toBe(false);
          expect(ivWed.count("weeks", { useLocaleWeeks: true })).toBe(2);

          // 2024-05-15 Wed -> 2024-05-22 Wed (exact Wednesday-start week)
          const ivExactWed = Interval.fromDateTimes(
            DateTime.utc(2024, 5, 15).reconfigure({
              locale: "en-US",
              weekSettings: { firstDay: 3, minimalDays: 4, weekend: [6, 7] },
            }),
            DateTime.utc(2024, 5, 22)
          );
          expect(ivExactWed.hasSame("week")).toBe(false);
          expect(ivExactWed.hasSame("week", { useLocaleWeeks: true })).toBe(true);

          // Settings.defaultWeekSettings override (Friday-start: firstDay = 5)
          Settings.defaultWeekSettings = { firstDay: 5, minimalDays: 1, weekend: [5, 6] };
          Settings.resetCaches();
          // Thu 2024-05-16 -> Fri 2024-05-17 crosses Friday-start week
          const ivFri = Interval.fromDateTimes(
            DateTime.utc(2024, 5, 16, 12),
            DateTime.utc(2024, 5, 17, 12)
          );
          expect(ivFri.hasSame("week")).toBe(true);
          expect(ivFri.hasSame("week", { useLocaleWeeks: true })).toBe(false);
          // Fri 2024-05-17 -> Thu 2024-05-23 stays inside one Friday-start week
          const ivFriSpan = Interval.fromDateTimes(
            DateTime.utc(2024, 5, 17, 12),
            DateTime.utc(2024, 5, 23, 12)
          );
          expect(ivFriSpan.hasSame("week")).toBe(false);
          expect(ivFriSpan.hasSame("week", { useLocaleWeeks: true })).toBe(true);
        });
      });

      test("uses start DateTime's locale on mixed-locale same-zone, empty, and cross-zone intervals", () => {
        withFrozenSettings(nowTs, () => {
          // 1. Same-zone mixed-locale (Sat -> Sun)
          const sameEnDe = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-08T12:00:00Z", { zone: "UTC", locale: "en-US" }),
            DateTime.fromISO("2024-06-09T12:00:00Z", { zone: "UTC", locale: "de-DE" })
          );
          const sameDeEn = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-08T12:00:00Z", { zone: "UTC", locale: "de-DE" }),
            DateTime.fromISO("2024-06-09T12:00:00Z", { zone: "UTC", locale: "en-US" })
          );
          expect(sameEnDe.hasSame("week", { useLocaleWeeks: true })).toBe(false);
          expect(sameDeEn.hasSame("week", { useLocaleWeeks: true })).toBe(true);

          // 2. Empty cross-zone interval straddling Sat/Sun local calendar dates:
          //    2024-06-09T00:30:00Z is Sun 02:30 in UTC+2, Sat 22:30 in UTC-2
          const emptyEnDe = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-09T00:30:00Z", { zone: "UTC+2", locale: "en-US" }),
            DateTime.fromISO("2024-06-09T00:30:00Z", { zone: "UTC-2", locale: "de-DE" })
          );
          const emptyDeEn = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-09T00:30:00Z", { zone: "UTC+2", locale: "de-DE" }),
            DateTime.fromISO("2024-06-09T00:30:00Z", { zone: "UTC-2", locale: "en-US" })
          );
          expect(emptyEnDe.isEmpty()).toBe(true);
          expect(emptyEnDe.hasSame("week")).toBe(true); // ISO: Sat & Sun share week
          expect(emptyEnDe.hasSame("week", { useLocaleWeeks: true })).toBe(false); // start is en-US (Sun-start)
          expect(emptyDeEn.hasSame("week", { useLocaleWeeks: true })).toBe(true); // start is de-DE (Mon-start)

          // Same-zone empty interval is always true
          const emptySame = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-09T00:30:00Z", { zone: "UTC", locale: "en-US" }),
            DateTime.fromISO("2024-06-09T00:30:00Z", { zone: "UTC", locale: "de-DE" })
          );
          expect(emptySame.hasSame("week", { useLocaleWeeks: true })).toBe(true);

          // 3. Cross-zone NON-empty mixed-locale intervals (must use this.s.loc, NOT this.e.loc!)
          //    start: 2024-06-08T22:00:00-02:00 (Sat local, 2024-06-09T00:00:00Z)
          //    end:   2024-06-09T03:00:00+02:00 (Sun local, 2024-06-09T01:00:00Z -> end-1ms is Sun 02:59:59.999)
          const crossEnDe = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-08T22:00:00-02:00", { zone: "UTC-2", locale: "en-US" }),
            DateTime.fromISO("2024-06-09T03:00:00+02:00", { zone: "UTC+2", locale: "de-DE" })
          );
          const crossDeEn = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-08T22:00:00-02:00", { zone: "UTC-2", locale: "de-DE" }),
            DateTime.fromISO("2024-06-09T03:00:00+02:00", { zone: "UTC+2", locale: "en-US" })
          );
          expect(crossEnDe.isEmpty()).toBe(false);
          expect(crossEnDe.hasSame("week")).toBe(true);
          expect(crossEnDe.hasSame("week", { useLocaleWeeks: true })).toBe(false); // start is en-US
          expect(crossDeEn.hasSame("week", { useLocaleWeeks: true })).toBe(true); // start is de-DE

          // Cross-zone non-empty Sun -> Mon (en-US true, de-DE false)
          const crossSunMonEnDe = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-09T22:00:00-02:00", { zone: "UTC-2", locale: "en-US" }),
            DateTime.fromISO("2024-06-10T03:00:00+02:00", { zone: "UTC+2", locale: "de-DE" })
          );
          const crossSunMonDeEn = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-09T22:00:00-02:00", { zone: "UTC-2", locale: "de-DE" }),
            DateTime.fromISO("2024-06-10T03:00:00+02:00", { zone: "UTC+2", locale: "en-US" })
          );
          expect(crossSunMonEnDe.hasSame("week")).toBe(false);
          expect(crossSunMonEnDe.hasSame("week", { useLocaleWeeks: true })).toBe(true); // start is en-US
          expect(crossSunMonDeEn.hasSame("week", { useLocaleWeeks: true })).toBe(false); // start is de-DE
        });
      });

      test("handles Pacific/Apia 2011-12-30 dateline skip, invalid intervals, and InvalidUnitError", () => {
        withFrozenSettings(nowTs, () => {
          // Pacific/Apia skipped Fri 2011-12-30: Thu 2011-12-29 23:59:59.999-10:00 -> Sat 2011-12-31 00:00:00+14:00
          for (const [locale, expectedAcrossJump] of [
            ["en-US", true], // Sun Dec 25..Sat Dec 31
            ["de-DE", true], // Mon Dec 26..Sun Jan 1
            ["ar-EG", false], // Sat Dec 24..Fri Dec 30 vs Sat Dec 31..Fri Jan 6
          ]) {
            const s = DateTime.fromISO("2011-12-29T23:00:00-10:00", {
              zone: "Pacific/Apia",
              locale,
            });
            const eJumpBoundary = DateTime.fromISO("2011-12-31T00:00:00+14:00", {
              zone: "Pacific/Apia",
              locale,
            });
            const eAcrossJump = DateTime.fromISO("2011-12-31T01:00:00+14:00", {
              zone: "Pacific/Apia",
              locale,
            });

            // Right up to jump boundary: last instant is Thu Dec 29 23:59:59.999 -> always same week
            const ivBefore = Interval.fromDateTimes(s, eJumpBoundary);
            expect(ivBefore.hasSame("week", { useLocaleWeeks: true })).toBe(true);

            // Crossing into Sat Dec 31: false for Saturday-start (ar-EG), true for en-US & de-DE
            const ivAcross = Interval.fromDateTimes(s, eAcrossJump);
            expect(ivAcross.hasSame("week", { useLocaleWeeks: true })).toBe(expectedAcrossJump);
            expect(ivAcross.count("weeks", { useLocaleWeeks: true }) === 1).toBe(
              expectedAcrossJump
            );
          }

          // Invalid intervals return false without throwing even under throwOnInvalid = true
          const invalidIv = Interval.invalid("because");
          for (const throwFlag of [false, true]) {
            Settings.throwOnInvalid = throwFlag;
            expect(invalidIv.hasSame("week", { useLocaleWeeks: true })).toBe(false);
            expect(invalidIv.hasSame("bogus", { useLocaleWeeks: true })).toBe(false);
          }
          Settings.throwOnInvalid = false;

          // Valid interval still throws InvalidUnitError for bad units with opts
          const validIv = Interval.fromDateTimes(
            DateTime.utc(2024, 6, 8),
            DateTime.utc(2024, 6, 9)
          );
          expect(() => validIv.hasSame("bogus", { useLocaleWeeks: true })).toThrow(
            InvalidUnitError
          );
        });
      });
    });
  }
});
