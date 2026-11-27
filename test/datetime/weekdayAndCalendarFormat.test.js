/* global test expect describe */

import { DateTime, Info, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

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

function intlMonthPart(locale, calendar, date, monthStyle, withDay) {
  const opts = withDay
    ? { month: monthStyle, day: "numeric", timeZone: "UTC" }
    : { month: monthStyle, timeZone: "UTC" };
  const parts = new Intl.DateTimeFormat(`${locale}-u-ca-${calendar}`, opts).formatToParts(date);
  return parts.find((p) => p.type === "month")?.value;
}

describe("Weekday token parsing (EEE/EEEE vs ccc/cccc) and non-Gregorian L/LL vs M/MM formatting", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("parses format weekdays with EEE/EEEE and standalone weekdays with ccc/cccc (de, cy, fi)", () => {
        withFrozenNow(nowTs, () => {
          // 1. German (de): format short has trailing dot ("Mo.".."So."), standalone has no dot ("Mo".."So")
          const monday = DateTime.utc(2024, 5, 13, 12, 0);
          expect(Info.weekdaysFormat("short", { locale: "de" })[1]).not.toBe(
            Info.weekdays("short", { locale: "de" })[1]
          );
          for (let i = 0; i < 7; i++) {
            const dt = monday.plus({ days: i }).setLocale("de");
            const fmtStr = dt.toFormat("yyyy-MM-dd EEE");
            const stdStr = dt.toFormat("yyyy-MM-dd ccc");

            const parsedFmt = DateTime.fromFormat(fmtStr, "yyyy-MM-dd EEE", {
              locale: "de",
              zone: "utc",
            });
            const parsedStd = DateTime.fromFormat(stdStr, "yyyy-MM-dd ccc", {
              locale: "de",
              zone: "utc",
            });
            expect(parsedFmt.isValid).toBe(true);
            expect(parsedFmt.weekday).toBe(dt.weekday);
            expect(parsedFmt.day).toBe(dt.day);

            expect(parsedStd.isValid).toBe(true);
            expect(parsedStd.weekday).toBe(dt.weekday);
            expect(parsedStd.day).toBe(dt.day);
          }

          // 2. Welsh (cy): Friday format short ("Gwen") differs from standalone short ("Gwe")
          const friday = DateTime.utc(2024, 5, 17, 12, 0).setLocale("cy");
          expect(friday.toFormat("EEE")).not.toBe(friday.toFormat("ccc"));
          const cyFmt = DateTime.fromFormat(friday.toFormat("yyyy-MM-dd EEE"), "yyyy-MM-dd EEE", {
            locale: "cy",
            zone: "utc",
          });
          const cyStd = DateTime.fromFormat(friday.toFormat("yyyy-MM-dd ccc"), "yyyy-MM-dd ccc", {
            locale: "cy",
            zone: "utc",
          });
          expect(cyFmt.isValid).toBe(true);
          expect(cyFmt.weekday).toBe(5);
          expect(cyStd.isValid).toBe(true);
          expect(cyStd.weekday).toBe(5);

          // 3. Finnish (fi): format long uses essive case ("maanantaina"), standalone uses nominative ("maanantai")
          const fiLongFmt = Info.weekdaysFormat("long", { locale: "fi" });
          const fiLongStd = Info.weekdays("long", { locale: "fi" });
          expect(fiLongFmt[0]).not.toBe(fiLongStd[0]);

          for (let i = 0; i < 7; i++) {
            const dt = monday.plus({ days: i }).setLocale("fi");
            // EEEE parses format form (e.g. "maanantaina")
            const parsedEEEE = DateTime.fromFormat(
              `${dt.toFormat("yyyy-MM-dd")} ${fiLongFmt[i]}`,
              "yyyy-MM-dd EEEE",
              { locale: "fi", zone: "utc" }
            );
            expect(parsedEEEE.isValid).toBe(true);
            expect(parsedEEEE.weekday).toBe(dt.weekday);

            // cccc round-trips standalone form (e.g. "maanantai")
            const parsedCCCC = DateTime.fromFormat(
              dt.toFormat("yyyy-MM-dd cccc"),
              "yyyy-MM-dd cccc",
              { locale: "fi", zone: "utc" }
            );
            expect(parsedCCCC.isValid).toBe(true);
            expect(parsedCCCC.weekday).toBe(dt.weekday);

            // DDDD macro token uses format weekday ("maanantaina ...") -> expands to EEEE and round-trips
            const formattedDDDD = dt.toFormat("DDDD");
            const parsedDDDD = DateTime.fromFormat(formattedDDDD, "DDDD", {
              locale: "fi",
              zone: "utc",
            });
            expect(parsedDDDD.isValid).toBe(true);
            expect(parsedDDDD.year).toBe(dt.year);
            expect(parsedDDDD.month).toBe(dt.month);
            expect(parsedDDDD.day).toBe(dt.day);
            expect(parsedDDDD.weekday).toBe(dt.weekday);
          }

          // 4. Narrow weekday tokens EEEEE and ccccc remain unsupported for parsing per Luxon docs
          expect(DateTime.fromFormat("T", "EEEEE").isValid).toBe(false);
          expect(DateTime.fromFormat("T", "ccccc").isValid).toBe(false);
        });
      });

      test("formats non-Gregorian standalone L/LL without day context and format M/MM with day context", () => {
        withFrozenNow(nowTs, () => {
          const base = DateTime.utc(2024, 5, 14, 12, 0);
          const jsDate = base.toJSDate();

          // Pairs where ICU standalone vs format numeric/2-digit month demonstrably differ
          const distinctCases = [
            { locale: "en-US", calendar: "hebrew", check2DigitDiff: true },
            { locale: "zh-CN", calendar: "chinese", check2DigitDiff: true },
            { locale: "ru", calendar: "hebrew", check2DigitDiff: false },
            { locale: "ru", calendar: "persian", check2DigitDiff: false },
            { locale: "ru", calendar: "buddhist", check2DigitDiff: false },
            { locale: "ar-SA", calendar: "chinese", check2DigitDiff: false },
            { locale: "he", calendar: "chinese", check2DigitDiff: false },
            { locale: "fa", calendar: "chinese", check2DigitDiff: false },
            { locale: "th", calendar: "chinese", check2DigitDiff: false },
          ];

          for (const { locale, calendar, check2DigitDiff } of distinctCases) {
            const dt = base.reconfigure({ locale, outputCalendar: calendar });
            const expectedL = intlMonthPart(locale, calendar, jsDate, "numeric", false);
            const expectedM = intlMonthPart(locale, calendar, jsDate, "numeric", true);
            const expectedLL = intlMonthPart(locale, calendar, jsDate, "2-digit", false);
            const expectedMM = intlMonthPart(locale, calendar, jsDate, "2-digit", true);

            // Guard against vacuous assertions
            expect(expectedL).not.toBe(expectedM);
            if (check2DigitDiff) {
              expect(expectedLL).not.toBe(expectedMM);
            }

            expect(dt.toFormat("L")).toBe(expectedL);
            expect(dt.toFormat("M")).toBe(expectedM);
            expect(dt.toFormat("LL")).toBe(expectedLL);
            expect(dt.toFormat("MM")).toBe(expectedMM);
          }

          // Native calendar-locale pairs (ar-SA/islamic-civil, he/hebrew, fa/persian, th/buddhist)
          // also match Intl standalone (L/LL) and format (M/MM) cleanly
          const nativePairs = [
            ["ar-SA", "islamic-civil"],
            ["he", "hebrew"],
            ["fa", "persian"],
            ["th", "buddhist"],
          ];
          for (const [locale, calendar] of nativePairs) {
            const dt = base.reconfigure({ locale, outputCalendar: calendar });
            expect(dt.toFormat("L")).toBe(
              intlMonthPart(locale, calendar, jsDate, "numeric", false)
            );
            expect(dt.toFormat("LL")).toBe(
              intlMonthPart(locale, calendar, jsDate, "2-digit", false)
            );
            expect(dt.toFormat("M")).toBe(intlMonthPart(locale, calendar, jsDate, "numeric", true));
            expect(dt.toFormat("MM")).toBe(
              intlMonthPart(locale, calendar, jsDate, "2-digit", true)
            );
          }

          // Gregorian calendar remains unaffected
          expect(base.setLocale("en-US").toFormat("L LL M MM")).toBe("5 05 5 05");
        });
      });
    });
  }
});
