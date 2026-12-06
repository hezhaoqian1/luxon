/* global test expect describe */

import { DateTime, Duration, Settings } from "../../src/luxon";
import { InvalidDateTimeError } from "../../src/errors";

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

describe("Escaped single quotes ('') inside and outside quoted literals in format strings", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("DateTime#toFormat and DateTime.fromFormat round-trip escaped single quotes inside quoted literals", () => {
        withFrozenSettings(nowTs, () => {
          const utcDt = DateTime.utc(2024, 8, 15, 9, 30, 0);
          const cases = [
            ["h 'o''clock' a", "9 o'clock AM", { hour: 9 }],
            ["HH:mm 'o''clock'", "09:30 o'clock", { hour: 9, minute: 30 }],
            ["d 'd''août' yyyy", "15 d'août 2024", { year: 2024, day: 15 }],
            ["d 'd'''MMMM yyyy", "15 d'August 2024", { year: 2024, month: 8, day: 15 }],
            ["'It''s' HH:mm", "It's 09:30", { hour: 9, minute: 30 }],
            [
              "yyyy 'New Year''s Day' MM-dd",
              "2024 New Year's Day 08-15",
              { year: 2024, month: 8, day: 15 },
            ],
            ["'a''b''c' HH:mm", "a'b'c 09:30", { hour: 9, minute: 30 }],
            ["'a''''b' HH:mm", "a''b 09:30", { hour: 9, minute: 30 }],
            ["'trailing''' HH:mm", "trailing' 09:30", { hour: 9, minute: 30 }],
            ["'''leading' HH:mm", "'leading 09:30", { hour: 9, minute: 30 }],
            ["'''quoted''' HH:mm", "'quoted' 09:30", { hour: 9, minute: 30 }],
            ["'unclosed''", "unclosed'", null],
          ];

          for (const [fmt, expectedStr, expectedFields] of cases) {
            expect(utcDt.toFormat(fmt)).toBe(expectedStr);

            if (expectedFields) {
              const parsed = DateTime.fromFormat(expectedStr, fmt, { zone: "utc" });
              expect(parsed.isValid).toBe(true);
              for (const [k, v] of Object.entries(expectedFields)) {
                expect(parsed[k]).toBe(v);
              }

              const parser = DateTime.buildFormatParser(fmt);
              const parsedViaParser = DateTime.fromFormatParser(expectedStr, parser, {
                zone: "utc",
              });
              expect(parsedViaParser.isValid).toBe(true);
              expect(parsedViaParser.equals(parsed)).toBe(true);
            }
          }

          // Input missing the escaped apostrophe must not match
          const missingApostrophe = DateTime.fromFormat("9 oclock AM", "h 'o''clock' a", {
            zone: "utc",
          });
          expect(missingApostrophe.isValid).toBe(false);
          expect(missingApostrophe.invalidReason).toBe("unparsable");

          const explained = DateTime.fromFormatExplain("9 o'clock AM", "h 'o''clock' a");
          expect(explained.rawMatches).toBeInstanceOf(Array);
          expect(explained.matches).toEqual({ h: 9, a: 0 });
          expect(explained.result).toEqual({ hour: 9 });
          expect(DateTime.expandFormat("h 'o''clock' a")).toBe("h o'clock a");
        });
      });

      test("round-trips escaped single quotes across DST fall-back folds, non-English locales, and non-Latin digits", () => {
        withFrozenSettings(nowTs, () => {
          // Australia/Sydney fall-back fold (both +11:00 AEDT and +10:00 AEST)
          const sydFirst = DateTime.fromMillis(Date.UTC(2024, 3, 6, 15, 30, 0), {
            zone: "Australia/Sydney",
          });
          const sydSecond = DateTime.fromMillis(Date.UTC(2024, 3, 6, 16, 30, 0), {
            zone: "Australia/Sydney",
          });
          const fmt = "yyyy-MM-dd 'at' h:mm 'o''clock' a ZZ z";

          expect(sydFirst.toFormat(fmt)).toBe(
            "2024-04-07 at 2:30 o'clock AM +11:00 Australia/Sydney"
          );
          expect(sydSecond.toFormat(fmt)).toBe(
            "2024-04-07 at 2:30 o'clock AM +10:00 Australia/Sydney"
          );

          const pFirst = DateTime.fromFormat(sydFirst.toFormat(fmt), fmt, { setZone: true });
          const pSecond = DateTime.fromFormat(sydSecond.toFormat(fmt), fmt, { setZone: true });
          expect(pFirst.isValid).toBe(true);
          expect(pSecond.isValid).toBe(true);
          expect(pFirst.toMillis()).toBe(sydFirst.toMillis());
          expect(pSecond.toMillis()).toBe(sydSecond.toMillis());
          expect(pSecond.toMillis() - pFirst.toMillis()).toBe(3600000);
          expect(pFirst.offset).toBe(660);
          expect(pSecond.offset).toBe(600);

          // French locale with apostrophe inside quoted literal + localized month name
          const frDt = DateTime.utc(2024, 8, 15, 14, 5, 0).setLocale("fr-FR");
          const frFmt = "'le' d MMMM yyyy 'à l''heure' HH'h'mm";
          const frFormatted = frDt.toFormat(frFmt);
          expect(frFormatted).toBe("le 15 août 2024 à l'heure 14h05");
          const frParsed = DateTime.fromFormat(frFormatted, frFmt, {
            locale: "fr-FR",
            zone: "utc",
          });
          expect(frParsed.isValid).toBe(true);
          expect(frParsed.toMillis()).toBe(frDt.toMillis());

          // Non-Latin digits (Arabic-Indic) with escaped apostrophe literal
          const arabDt = DateTime.utc(2024, 8, 15, 9, 30, 0).reconfigure({
            locale: "en-US",
            numberingSystem: "arab",
          });
          const arabFmt = "h 'o''clock' mm";
          const arabStr = arabDt.toFormat(arabFmt);
          expect(arabStr).toBe("٩ o'clock ٣٠");
          const arabParsed = DateTime.fromFormat(arabStr, arabFmt, {
            locale: "en-US",
            numberingSystem: "arab",
            zone: "utc",
          });
          expect(arabParsed.isValid).toBe(true);
          expect(arabParsed.hour).toBe(9);
          expect(arabParsed.minute).toBe(30);
        });
      });

      test("preserves outside-quotes escaping, Duration#toFormat, and Settings.throwOnInvalid", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.utc(1982, 5, 25, 9, 23, 54);
          expect(dt.toFormat("MMM d ''yy")).toBe("May 25 '82");
          expect(dt.toFormat("dd/MM/yyyy 'at' ''hh:mm''")).toBe("25/05/1982 at '09:23'");
          expect(dt.toFormat("yyyy''MM")).toBe("1982'05");
          expect(dt.toFormat("''")).toBe("'");
          expect(dt.toFormat("''''")).toBe("''");
          expect(dt.toFormat("''yyyy-MM-dd''")).toBe("'1982-05-25'");
          expect(
            DateTime.fromFormat("'1982-05-25'", "''yyyy-MM-dd''", { zone: "utc" }).toISODate()
          ).toBe("1982-05-25");

          // Duration#toFormat shares Formatter.parseFormat
          const dur = Duration.fromObject({ hours: 3, minutes: 15, seconds: 30 });
          expect(dur.toFormat("h 'o''clock' m 'min'")).toBe("3 o'clock 15 min");
          expect(dur.toFormat("m''s''''")).toBe("195'30''");

          // Settings.throwOnInvalid = true
          Settings.throwOnInvalid = true;
          expect(() =>
            DateTime.fromFormat("9 o'clock AM", "h 'o''clock' a", { zone: "utc" })
          ).not.toThrow();
          expect(() =>
            DateTime.fromFormat("9 oclock AM", "h 'o''clock' a", { zone: "utc" })
          ).toThrow(InvalidDateTimeError);
        });
      });
    });
  }
});
