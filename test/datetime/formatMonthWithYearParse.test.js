/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";
import { TokenParser } from "../../src/impl/tokenParser";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.defaultOutputCalendar = null;
    Settings.defaultNumberingSystem = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("DateTime.fromFormat accepts CLDR year-context month forms in MMM/MMMM and date macros", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips DD, DDD, and DDDD across all 12 months in fa-IR-u-ca-gregory and fa-u-ca-gregory (ezafe months)", () => {
        withFrozenSettings(nowTs, () => {
          for (const locale of ["fa-IR-u-ca-gregory", "fa-u-ca-gregory"]) {
            for (const macro of ["DD", "DDD", "DDDD"]) {
              const parser = DateTime.buildFormatParser(macro, { locale });
              for (let month = 1; month <= 12; month++) {
                const orig = DateTime.utc(2024, month, 15, { locale });
                const formatted = orig.toFormat(macro);

                const parsed = DateTime.fromFormat(formatted, macro, { locale, zone: "utc" });
                expect(parsed.isValid).toBe(true);
                expect(parsed.toISODate()).toBe(orig.toISODate());

                const fromParser = DateTime.fromFormatParser(formatted, parser, {
                  locale,
                  zone: "utc",
                });
                expect(fromParser.isValid).toBe(true);
                expect(fromParser.toISODate()).toBe(orig.toISODate());

                const explained = DateTime.fromFormatExplain(formatted, macro, { locale });
                expect(explained.result).toMatchObject({ year: 2024, month, day: 15 });
              }
            }
          }
        });
      });

      test("parses both ezafe and non-ezafe Persian Gregorian months in explicit MMMM formats with DST zones", () => {
        withFrozenSettings(nowTs, () => {
          const locale = "fa-IR-u-ca-gregory";
          for (const [iso, zone] of [
            ["2019-02-16T23:30:00-02:00", "America/Sao_Paulo"],
            ["2019-02-16T23:30:00-03:00", "America/Sao_Paulo"],
            ["2024-01-15T14:30:00+11:00", "Australia/Lord_Howe"],
            ["2024-05-15T14:30:00+10:30", "Australia/Lord_Howe"],
            ["2024-07-15T14:30:00+12:45", "Pacific/Chatham"],
          ]) {
            const orig = DateTime.fromISO(iso, { zone, locale });
            const ddd = orig.toFormat("DDD");
            const timeZonePart = orig.toFormat("HH:mm:ss ZZ z");
            const combined = `${ddd} ${timeZonePart}`;

            const parsedCombined = DateTime.fromFormat(combined, "DDD HH:mm:ss ZZ z", {
              locale,
              setZone: true,
            });
            expect(parsedCombined.isValid).toBe(true);
            expect(parsedCombined.ts).toBe(orig.ts);
            expect(parsedCombined.zoneName).toBe(zone);

            const parsedExplicitEzafe = DateTime.fromFormat(ddd, "d MMMM yyyy", {
              locale,
              zone,
            });
            expect(parsedExplicitEzafe.isValid).toBe(true);
            expect(parsedExplicitEzafe.toISODate()).toBe(orig.toISODate());

            const noEzafe = orig.toFormat("d MMMM yyyy");
            const parsedNoEzafe = DateTime.fromFormat(noEzafe, "d MMMM yyyy", {
              locale,
              zone,
            });
            expect(parsedNoEzafe.isValid).toBe(true);
            expect(parsedNoEzafe.toISODate()).toBe(orig.toISODate());
          }
        });
      });

      test("round-trips DD, DDD, DDDD, ff, FF across all 12 months in locales whose yMMMd differs from MMMd (rw, dz, ii, za)", () => {
        withFrozenSettings(nowTs, () => {
          for (const locale of [
            "rw-u-ca-gregory",
            "dz-u-ca-gregory",
            "ii-u-ca-gregory",
            "za-u-ca-gregory",
          ]) {
            for (const macro of ["DD", "DDD", "DDDD", "ff", "FF"]) {
              for (let month = 1; month <= 12; month++) {
                const orig = DateTime.utc(2024, month, 15, 14, 30, 45, { locale });
                const formatted = orig.toFormat(macro);
                const parsed = DateTime.fromFormat(formatted, macro, { locale, zone: "utc" });
                expect(parsed.isValid).toBe(true);
                expect(parsed.year).toBe(2024);
                expect(parsed.month).toBe(month);
                expect(parsed.day).toBe(15);
              }
            }
          }
        });
      });

      test("keeps plain fa-IR strictly Gregorian (no Persian calendar month pollution) while accepting ezafe Gregorian forms", () => {
        withFrozenSettings(nowTs, () => {
          const plainLoc = Locale.fromOpts({ locale: "fa-IR" });
          const gregLoc = Locale.fromOpts({ locale: "fa-IR-u-ca-gregory" });
          expect(plainLoc.outputCalendar).toBe(null);
          expect(plainLoc.monthsFormatWithYear("long")).toEqual(
            gregLoc.monthsFormatWithYear("long")
          );
          expect(plainLoc.monthsFormatWithYear("short")).toEqual(
            gregLoc.monthsFormatWithYear("short")
          );

          // Both ezafe and non-ezafe Gregorian month names parse in plain fa-IR
          for (const input of ["۲۰۲۴ فوریهٔ ۱۵", "۲۰۲۴ فوریه ۱۵"]) {
            const parsed = DateTime.fromFormat(input, "yyyy MMMM dd", {
              locale: "fa-IR",
              zone: "utc",
            });
            expect(parsed.isValid).toBe(true);
            expect(parsed.toISODate()).toBe("2024-02-15");
          }

          // Persian calendar month names must NEVER pollute plain fa-IR Gregorian parsing
          for (const persianInput of ["۲۰۲۴ بهمن ۱۵", "۲۰۲۴ فروردین ۱۵", "۲۰۲۴ دی ۱۵"]) {
            const parsed = DateTime.fromFormat(persianInput, "yyyy MMMM dd", {
              locale: "fa-IR",
              zone: "utc",
            });
            expect(parsed.isValid).toBe(false);
            expect(parsed.invalidReason).toBe("unparsable");
          }

          // BCP-47 -u- subtags without -ca- (fa-IR-u-nu-latn, fa-IR-u-hc-h23) must ALSO stay
          // strictly Gregorian in monthsFormatWithYear (no Persian calendar month pollution)
          for (const [tag, validInputs, badPersianInputs] of [
            [
              "fa-IR-u-nu-latn",
              ["2024 فوریهٔ 15", "2024 فوریه 15"],
              ["2024 بهمن 15", "2024 فروردین 15", "2024 دی 15"],
            ],
            [
              "fa-IR-u-hc-h23",
              ["۲۰۲۴ فوریهٔ ۱۵", "۲۰۲۴ فوریه ۱۵"],
              ["۲۰۲۴ بهمن ۱۵", "۲۰۲۴ فروردین ۱۵", "۲۰۲۴ دی ۱۵"],
            ],
          ]) {
            const tagLoc = Locale.fromOpts({ locale: tag });
            expect(tagLoc.explicitOutputCalendar).toBe(false);
            expect(tagLoc.monthsFormatWithYear("long")).toEqual(
              gregLoc.monthsFormatWithYear("long")
            );
            expect(tagLoc.monthsFormatWithYear("short")).toEqual(
              gregLoc.monthsFormatWithYear("short")
            );

            for (const input of validInputs) {
              const parsed = DateTime.fromFormat(input, "yyyy MMMM dd", {
                locale: tag,
                zone: "utc",
              });
              expect(parsed.isValid).toBe(true);
              expect(parsed.toISODate()).toBe("2024-02-15");
            }

            for (const persianInput of badPersianInputs) {
              const parsed = DateTime.fromFormat(persianInput, "yyyy MMMM dd", {
                locale: tag,
                zone: "utc",
              });
              expect(parsed.isValid).toBe(false);
              expect(parsed.invalidReason).toBe("unparsable");
            }
          }
        });
      });

      test("probes non-Gregorian calendars with the resolved calendar so month indices stay aligned", () => {
        withFrozenSettings(nowTs, () => {
          // Persian explicit outputCalendar (BCP-47 tag, Locale option via TokenParser, and Settings.defaultOutputCalendar)
          const persianTagLoc = Locale.fromOpts({ locale: "fa-IR-u-ca-persian" });
          const persianOptLoc = Locale.fromOpts({ locale: "fa-IR", outputCalendar: "persian" });
          expect(persianTagLoc.monthsFormatWithYear("long")).toEqual(
            persianTagLoc.months("long", true)
          );
          expect(persianOptLoc.monthsFormatWithYear("long")).toEqual(
            persianOptLoc.months("long", true)
          );

          for (const [input, expectedMonth] of [
            ["1403 فروردین 01", 1],
            ["1403 دی 15", 10],
            ["1403 بهمن 26", 11],
          ]) {
            const viaTag = DateTime.fromFormat(input, "yyyy MMMM dd", {
              locale: "fa-IR-u-ca-persian",
              zone: "utc",
            });
            expect(viaTag.isValid).toBe(true);
            expect(viaTag.month).toBe(expectedMonth);

            const viaParser = new TokenParser(persianOptLoc, "yyyy MMMM dd").explainFromTokens(
              input
            );
            expect(viaParser.result).toMatchObject({ year: 1403, month: expectedMonth });
          }

          Settings.defaultOutputCalendar = "persian";
          Settings.resetCaches();
          try {
            const viaDefaultCal = DateTime.fromFormat("1403 بهمن 26", "yyyy MMMM dd", {
              locale: "fa-IR",
              zone: "utc",
            });
            expect(viaDefaultCal.isValid).toBe(true);
            expect(viaDefaultCal.month).toBe(11);
          } finally {
            Settings.defaultOutputCalendar = null;
            Settings.resetCaches();
          }

          // Indian calendar (zh-CN-u-ca-indian): primary is "1".."12", withYear is "01".."12"
          const indianLoc = Locale.fromOpts({ locale: "zh-CN-u-ca-indian" });
          expect(indianLoc.monthsFormatWithYear("long")).toEqual([
            "01",
            "02",
            "03",
            "04",
            "05",
            "06",
            "07",
            "08",
            "09",
            "10",
            "11",
            "12",
          ]);
          const indianM1 = DateTime.fromFormat("1946 01 15", "yyyy MMMM dd", {
            locale: "zh-CN-u-ca-indian",
            zone: "utc",
          });
          expect(indianM1.isValid).toBe(true);
          expect(indianM1.month).toBe(1);

          // Hebrew calendar (he-IL-u-ca-hebrew): Sivan alternates "סיוון" / "סיון" align to index 9
          const hebrewLoc = Locale.fromOpts({ locale: "he-IL-u-ca-hebrew" });
          const hebrewPrimary = hebrewLoc.months("short", true);
          const hebrewWithYear = hebrewLoc.monthsFormatWithYear("short");
          expect(hebrewWithYear.length).toBe(hebrewPrimary.length);
          const sivanIdx = hebrewPrimary.indexOf("סיוון") + 1;
          expect(sivanIdx).toBeGreaterThan(0);
          for (const sivanForm of ["סיוון", "סיון"]) {
            const parsed = DateTime.fromFormat(`5785 ${sivanForm} 15`, "yyyy MMM dd", {
              locale: "he-IL-u-ca-hebrew",
              zone: "utc",
            });
            expect(parsed.isValid).toBe(true);
            expect(parsed.month).toBe(sivanIdx);
          }

          // Islamic calendar (ko-KR-u-ca-islamic): primary is Hangul names, withYear is "1".."12"
          const islamicLoc = Locale.fromOpts({ locale: "ko-KR-u-ca-islamic" });
          expect(islamicLoc.monthsFormatWithYear("long")[0]).toBe("1");
          expect(islamicLoc.monthsFormatWithYear("long")[6]).toBe("7");
          for (const [mStr, expectedMonth] of [
            ["무하람", 1],
            ["1", 1],
            ["라잡", 7],
            ["7", 7],
          ]) {
            const parsed = DateTime.fromFormat(`1445 ${mStr} 15`, "yyyy MMMM dd", {
              locale: "ko-KR-u-ca-islamic",
              zone: "utc",
            });
            expect(parsed.isValid).toBe(true);
            expect(parsed.month).toBe(expectedMonth);
          }
        });
      });

      test("preserves Turkic case folding and rejects invalid lookups via NaN (never undefined) with or without alternates", () => {
        withFrozenSettings(nowTs, () => {
          // Real tr-TR and az-AZ (hasAlternate === false)
          for (const [input, locale, expectedMonth] of [
            ["15 NİSAN 2024", "tr-TR", 4],
            ["15 EKİM 2024", "tr-TR", 10],
            ["15 MAYIS 2024", "tr-TR", 5],
            ["15 İYUN 2024", "az-AZ", 6],
            ["15 İYUL 2024", "az-AZ", 7],
          ]) {
            const parsed = DateTime.fromFormat(input, "dd MMMM yyyy", { locale, zone: "utc" });
            expect(parsed.isValid).toBe(true);
            expect(parsed.month).toBe(expectedMonth);
          }

          for (const badInput of ["15 mayis 2024", "15 Mayİs 2024", "15 Nısan 2024"]) {
            const parsed = DateTime.fromFormat(badInput, "dd MMMM yyyy", {
              locale: "tr-TR",
              zone: "utc",
            });
            expect(parsed.isValid).toBe(false);
            expect(parsed.invalidReason).toBe("unparsable");
            expect(
              DateTime.fromFormatExplain(badInput, "dd MMMM yyyy", { locale: "tr-TR" }).rawMatches
            ).toBeNull();
          }

          // Forced hasAlternate === true on a Turkic Locale to prove full parity with oneOf
          const trLoc = Locale.fromOpts({ locale: "tr-TR" });
          const primaryMonths = trLoc.months("long", true);
          const customLoc = Object.create(trLoc);
          customLoc.monthsFormatWithYear = (len) => {
            if (len !== "long") return primaryMonths;
            const copy = primaryMonths.slice();
            copy[3] = "Nisanı"; // month 4 alternate with both dotted i and dotless ı
            copy[4] = "Mayısı"; // month 5 alternate with two dotless ı
            return copy;
          };

          const parser = new TokenParser(customLoc, "dd MMMM yyyy");
          // Dotted/dotless Turkic uppercase & lowercase on primary and alternate forms
          expect(parser.explainFromTokens("15 NİSAN 2024").result).toMatchObject({
            year: 2024,
            month: 4,
            day: 15,
          });
          expect(parser.explainFromTokens("15 NİSANI 2024").result).toMatchObject({
            year: 2024,
            month: 4,
            day: 15,
          });
          expect(parser.explainFromTokens("15 MAYISI 2024").result).toMatchObject({
            year: 2024,
            month: 5,
            day: 15,
          });

          // Wrong dotted/dotless misspellings must fail match cleanly (rawMatches === null), NEVER return undefined/month 1
          for (const bad of ["15 mayis 2024", "15 mayisi 2024", "15 Nısanı 2024"]) {
            const explained = parser.explainFromTokens(bad);
            expect(explained.rawMatches).toBeNull();
            expect(explained.result).toEqual({});
          }

          // Direct defensive check on the month handler deser: unknown string returns NaN, never undefined
          const monthHandler = parser.handlers.find((h) => h.token && h.token.val === "MMMM");
          expect(monthHandler.rejectNaN).toBe(true);
          expect(Number.isNaN(monthHandler.deser(["__not_a_month__"]))).toBe(true);
        });
      });

      test("does not regress standard locales where format-context months are identical with or without year", () => {
        withFrozenSettings(nowTs, () => {
          for (const locale of [
            "en-US",
            "fr-FR",
            "de-DE",
            "ru-RU",
            "pl-PL",
            "fi-FI",
            "vi-VN",
            "zh-TW",
            "ja-JP",
            "ar-EG",
            "th-TH-u-ca-gregory",
            "tr-TR",
            "az-AZ",
          ]) {
            for (const macro of ["D", "DD", "DDD", "DDDD"]) {
              for (let month = 1; month <= 12; month++) {
                const orig = DateTime.utc(2024, month, 15, { locale });
                const formatted = orig.toFormat(macro);
                const parsed = DateTime.fromFormat(formatted, macro, { locale, zone: "utc" });
                expect(parsed.isValid).toBe(true);
                expect(parsed.toISODate()).toBe(orig.toISODate());
              }
            }
          }
        });
      });
    });
  }
});
