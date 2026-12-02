/* global test expect describe */

import { DateTime, Info, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const PERSIAN_DEFAULT_LOCALES = [
  "fa-IR",
  "fa-AF",
  "ps-AF",
  "ckb-IR",
  "lrc-IR",
  "mzn-IR",
  "uz-Arab-AF",
];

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

describe("Gregorian default months for non-Gregorian CLDR locales when outputCalendar is unset", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("fa-IR formats Gregorian months by default, matches Info.months and monthLong, and round-trips without +1 month shift", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.utc(2024, 6, 25, { locale: "fa-IR" });
          expect(dt.outputCalendar).toBe(null);

          const infoLong = Info.months("long", { locale: "fa-IR" });
          const infoShort = Info.months("short", { locale: "fa-IR" });
          expect(infoLong[5]).toBe("ژوئن");

          const formatted = dt.toFormat("yyyy MMMM dd");
          expect(formatted).toBe("۲۰۲۴ ژوئن ۲۵");
          expect(dt.monthLong).toBe(infoLong[5]);
          expect(dt.monthShort).toBe(infoShort[5]);

          const parsed = DateTime.fromFormat(formatted, "yyyy MMMM dd", {
            locale: "fa-IR",
            zone: "utc",
          });
          expect(parsed.isValid).toBe(true);
          expect(parsed.toISODate()).toBe("2024-06-25");

          // Jan 31 previously formatted as Persian Bahman and failed fromFormat as Feb 31
          const jan31 = DateTime.utc(2024, 1, 31, { locale: "fa-IR" });
          const jan31Formatted = jan31.toFormat("yyyy MMMM dd");
          expect(jan31Formatted).toBe(`۲۰۲۴ ${infoLong[0]} ۳۱`);
          const jan31Parsed = DateTime.fromFormat(jan31Formatted, "yyyy MMMM dd", {
            locale: "fa-IR",
            zone: "utc",
          });
          expect(jan31Parsed.isValid).toBe(true);
          expect(jan31Parsed.toISODate()).toBe("2024-01-31");

          // Explicit numberingSystem: "latn" with unset outputCalendar still uses Gregorian months
          const dtLatn = DateTime.utc(2024, 6, 25, { locale: "fa-IR", numberingSystem: "latn" });
          const fmtLatn = dtLatn.toFormat("yyyy MMMM dd");
          expect(fmtLatn).toBe("2024 ژوئن 25");
          const parsedLatn = DateTime.fromFormat(fmtLatn, "yyyy MMMM dd", {
            locale: "fa-IR",
            numberingSystem: "latn",
            zone: "utc",
          });
          expect(parsedLatn.isValid).toBe(true);
          expect(parsedLatn.toISODate()).toBe("2024-06-25");

          // Explicit outputCalendar: "gregory" round-trips cleanly as well
          const dtGreg = DateTime.utc(2024, 6, 25, { locale: "fa-IR", outputCalendar: "gregory" });
          expect(dtGreg.toFormat("yyyy MMMM dd")).toBe("۲۰۲۴ ژوئن ۲۵");
          const parsedGreg = DateTime.fromFormat("۲۰۲۴ ژوئن ۲۵", "yyyy MMMM dd", {
            locale: "fa-IR",
            outputCalendar: "gregory",
            zone: "utc",
          });
          expect(parsedGreg.isValid).toBe(true);
          expect(parsedGreg.toISODate()).toBe("2024-06-25");
        });
      });

      test("all Persian-default CLDR locales round-trip all 12 Gregorian months across MMMM, MMM, LLLL, LLL", () => {
        withFrozenSettings(nowTs, () => {
          for (const locale of PERSIAN_DEFAULT_LOCALES) {
            const infoLong = Info.months("long", { locale });
            const infoShort = Info.months("short", { locale });
            const infoNarrow = Info.months("narrow", { locale });
            const infoFmtLong = Info.monthsFormat("long", { locale });
            const infoFmtShort = Info.monthsFormat("short", { locale });
            const infoFmtNarrow = Info.monthsFormat("narrow", { locale });

            for (let month = 1; month <= 12; month++) {
              const dt = DateTime.utc(2024, month, 25, { locale });
              expect(dt.monthLong).toBe(infoLong[month - 1]);
              expect(dt.monthShort).toBe(infoShort[month - 1]);
              expect(dt.toFormat("LLLL")).toBe(infoLong[month - 1]);
              expect(dt.toFormat("LLL")).toBe(infoShort[month - 1]);
              expect(dt.toFormat("LLLLL")).toBe(infoNarrow[month - 1]);
              expect(dt.toFormat("MMMM")).toBe(infoFmtLong[month - 1]);
              expect(dt.toFormat("MMM")).toBe(infoFmtShort[month - 1]);
              expect(dt.toFormat("MMMMM")).toBe(infoFmtNarrow[month - 1]);

              for (const tok of ["MMMM", "MMM", "LLLL", "LLL"]) {
                const formatted = dt.toFormat(`yyyy ${tok} dd`);
                const parsed = DateTime.fromFormat(formatted, `yyyy ${tok} dd`, {
                  locale,
                  zone: "utc",
                });
                expect(parsed.isValid).toBe(true);
                expect(parsed.year).toBe(2024);
                expect(parsed.month).toBe(month);
                expect(parsed.day).toBe(25);
              }
            }
          }
        });
      });

      test("explicit Persian or Islamic outputCalendar still formats full non-Gregorian calendar", () => {
        withFrozenSettings(nowTs, () => {
          const dtOpt = DateTime.utc(2024, 6, 25, { locale: "fa-IR", outputCalendar: "persian" });
          expect(dtOpt.toFormat("yyyy MMMM dd")).toBe("۱۴۰۳ تیر ۰۵");

          const dtTag = DateTime.utc(2024, 6, 25, { locale: "fa-IR-u-ca-persian" });
          expect(dtTag.toFormat("yyyy MMMM dd")).toBe("۱۴۰۳ تیر ۰۵");

          const dtIslamic = DateTime.utc(2024, 6, 25, {
            locale: "en-US",
            outputCalendar: "islamic",
          });
          expect(dtIslamic.toFormat("yyyy MMMM dd")).toBe("1445 Dhuʻl-Hijjah 19");

          const islamicMonths = Info.months("long", { locale: "en", outputCalendar: "islamic" });
          expect(islamicMonths[0]).toBe("Muharram");
          expect(islamicMonths[11]).toBe("Dhuʻl-Hijjah");
        });
      });

      test("preserves standard Gregorian and Buddhist locales (ru genitive, ja, fr, th-TH)", () => {
        withFrozenSettings(nowTs, () => {
          const dtRu = DateTime.utc(2024, 8, 25, { locale: "ru" });
          expect(dtRu.toFormat("MMMM")).toBe("августа");
          expect(dtRu.toFormat("LLLL")).toBe("август");
          expect(
            DateTime.fromFormat(dtRu.toFormat("yyyy MMMM dd"), "yyyy MMMM dd", {
              locale: "ru",
              zone: "utc",
            }).toISODate()
          ).toBe("2024-08-25");

          const dtJa = DateTime.utc(2024, 6, 25, { locale: "ja-JP" });
          expect(dtJa.toFormat("yyyy MMMM dd")).toBe("2024 6月 25");
          expect(
            DateTime.fromFormat("2024 6月 25", "yyyy MMMM dd", {
              locale: "ja-JP",
              zone: "utc",
            }).toISODate()
          ).toBe("2024-06-25");

          const dtTh = DateTime.utc(2024, 6, 25, { locale: "th-TH" });
          expect(dtTh.toFormat("yyyy MMMM dd")).toBe("2024 มิถุนายน 25");
          expect(
            DateTime.fromFormat("2024 มิถุนายน 25", "yyyy MMMM dd", {
              locale: "th-TH",
              zone: "utc",
            }).toISODate()
          ).toBe("2024-06-25");
        });
      });

      test("BCP-47 -u- subtags without -ca- (fa-IR-u-nu-latn, fa-IR-u-hc-h23, ps-AF-u-nu-latn, th-TH-u-hc-h23, th-TH-u-nu-thai) use Gregorian months matching options, Info.months, toFormat, and fromFormat", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            ["fa-IR-u-nu-latn", "fa-IR", "latn"],
            ["fa-IR-u-hc-h23", "fa-IR", null],
            ["ps-AF-u-nu-latn", "ps-AF", "latn"],
            ["th-TH-u-hc-h23", "th-TH", null],
            ["th-TH-u-nu-thai", "th-TH", "thai"],
          ];

          for (const [tag, baseLocale, explicitNu] of cases) {
            const optArgs = explicitNu
              ? { locale: baseLocale, numberingSystem: explicitNu }
              : { locale: baseLocale };
            const dtTag = DateTime.utc(2024, 6, 25, { locale: tag });
            const dtOpt = DateTime.utc(2024, 6, 25, optArgs);

            expect(dtTag.loc.explicitOutputCalendar).toBe(false);
            expect(Info.months("long", { locObj: dtTag.loc })).toEqual(
              Info.months("long", { locale: tag })
            );
            expect(Info.months("long", { locObj: dtTag.loc })).toEqual(
              Info.months("long", optArgs)
            );
            expect(Info.months("short", { locObj: dtTag.loc })).toEqual(
              Info.months("short", optArgs)
            );
            expect(Info.monthsFormat("long", { locObj: dtTag.loc })).toEqual(
              Info.monthsFormat("long", optArgs)
            );
            expect(dtTag.monthLong).toBe(dtOpt.monthLong);
            expect(dtTag.monthShort).toBe(dtOpt.monthShort);

            for (const tok of ["MMMM", "MMM", "LLLL", "LLL"]) {
              const fmt = `yyyy ${tok} dd`;
              const formatted = dtTag.toFormat(fmt);
              expect(formatted).toBe(dtOpt.toFormat(fmt));

              const parsed = DateTime.fromFormat(formatted, fmt, { locale: tag, zone: "utc" });
              expect(parsed.isValid).toBe(true);
              expect(parsed.toISODate()).toBe("2024-06-25");
            }
          }

          // Explicit -u-ca-persian with -nu-latn still uses Persian calendar months
          const dtPersianLatn = DateTime.utc(2024, 6, 25, { locale: "fa-IR-u-ca-persian-nu-latn" });
          expect(dtPersianLatn.loc.explicitOutputCalendar).toBe(true);
          expect(dtPersianLatn.toFormat("yyyy MMMM dd")).toBe("1403 تیر 05");
          expect(Info.months("long", { locObj: dtPersianLatn.loc })[0]).toBe("فروردین");
        });
      });

      test("buildFormatParser and fromFormatParser enforce explicitOutputCalendar parity across Settings.defaultOutputCalendar changes", () => {
        withFrozenSettings(nowTs, () => {
          const fmt = "yyyy MMMM dd";

          // Built with defaultOutputCalendar = null -> Gregorian months (explicitOutputCalendar = false)
          const gregParser = DateTime.buildFormatParser(fmt, { locale: "fa-IR-u-nu-latn" });
          expect(gregParser.locale.outputCalendar).toBe("persian");
          expect(gregParser.locale.explicitOutputCalendar).toBe(false);

          const parsedGreg = DateTime.fromFormatParser("2024 ژوئن 25", gregParser, {
            locale: "fa-IR-u-nu-latn",
            zone: "utc",
          });
          expect(parsedGreg.isValid).toBe(true);
          expect(parsedGreg.toISODate()).toBe("2024-06-25");

          // Flipping Settings.defaultOutputCalendar to "persian" makes explicitOutputCalendar = true
          // while locale/numberingSystem/outputCalendar strings stay identical; fromFormatParser must reject mismatch
          Settings.defaultOutputCalendar = "persian";
          Settings.resetCaches();

          expect(() =>
            DateTime.fromFormatParser("2024 ژوئن 25", gregParser, {
              locale: "fa-IR-u-nu-latn",
              zone: "utc",
            })
          ).toThrow();

          const persianParser = DateTime.buildFormatParser(fmt, { locale: "fa-IR-u-nu-latn" });
          expect(persianParser.locale.outputCalendar).toBe("persian");
          expect(persianParser.locale.explicitOutputCalendar).toBe(true);

          const parsedPersian = DateTime.fromFormatParser("1403 تیر 05", persianParser, {
            locale: "fa-IR-u-nu-latn",
            zone: "utc",
          });
          expect(parsedPersian.isValid).toBe(true);
          expect(parsedPersian.year).toBe(1403);
          expect(parsedPersian.month).toBe(4);
          expect(parsedPersian.day).toBe(5);

          // Flipping back to null must reject reusing the explicit Persian parser
          Settings.defaultOutputCalendar = null;
          Settings.resetCaches();

          expect(() =>
            DateTime.fromFormatParser("1403 تیر 05", persianParser, {
              locale: "fa-IR-u-nu-latn",
              zone: "utc",
            })
          ).toThrow();
        });
      });
    });
  }
});
