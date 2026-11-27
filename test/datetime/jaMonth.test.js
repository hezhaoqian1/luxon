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

describe("Japanese (ja / ja-JP) month formatting, parsing, and macro token round-trip", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips MMM, MMMM, LLL, LLLL across all 12 months without double 月", () => {
        withFrozenNow(nowTs, () => {
          for (const locale of ["ja", "ja-JP", "JA-JP"]) {
            for (const tok of ["MMM", "MMMM", "LLL", "LLLL"]) {
              for (let month = 1; month <= 12; month++) {
                const dt = DateTime.utc(2024, month, 14, 15, 30, 0).setLocale(locale);
                const formatted = dt.toFormat(`yyyy ${tok} dd`);
                expect(formatted).not.toContain("月月");

                const parsed = DateTime.fromFormat(formatted, `yyyy ${tok} dd`, {
                  locale,
                  zone: "utc",
                });
                expect(parsed.isValid).toBe(true);
                expect(parsed.year).toBe(2024);
                expect(parsed.month).toBe(month);
                expect(parsed.day).toBe(14);
              }
            }
          }
        });
      });

      test("round-trips macro tokens DD, DDD, DDDD, ff, and FF in ja and ja-JP without double 月", () => {
        withFrozenNow(nowTs, () => {
          const base = DateTime.utc(2024, 5, 14, 15, 30, 45);
          for (const locale of ["ja", "ja-JP", "JA-JP"]) {
            const dt = base.setLocale(locale);

            for (const tok of ["DD", "DDD", "DDDD"]) {
              const formatted = dt.toFormat(tok);
              expect(formatted).toContain("5月");
              expect(formatted).not.toContain("月月");

              const parsed = DateTime.fromFormat(formatted, tok, { locale, zone: "utc" });
              expect(parsed.isValid).toBe(true);
              expect(parsed.year).toBe(2024);
              expect(parsed.month).toBe(5);
              expect(parsed.day).toBe(14);
            }

            const formattedFFShort = dt.toFormat("ff");
            expect(formattedFFShort).toContain("5月");
            expect(formattedFFShort).not.toContain("月月");
            const parsedFFShort = DateTime.fromFormat(formattedFFShort, "ff", {
              locale,
              zone: "utc",
            });
            expect(parsedFFShort.isValid).toBe(true);
            expect(parsedFFShort.year).toBe(2024);
            expect(parsedFFShort.month).toBe(5);
            expect(parsedFFShort.day).toBe(14);
            expect(parsedFFShort.hour).toBe(15);
            expect(parsedFFShort.minute).toBe(30);

            const formattedFFMed = dt.toFormat("FF");
            expect(formattedFFMed).toContain("5月");
            expect(formattedFFMed).not.toContain("月月");
            const parsedFFMed = DateTime.fromFormat(formattedFFMed, "FF", {
              locale,
              zone: "utc",
            });
            expect(parsedFFMed.isValid).toBe(true);
            expect(parsedFFMed.year).toBe(2024);
            expect(parsedFFMed.month).toBe(5);
            expect(parsedFFMed.day).toBe(14);
            expect(parsedFFMed.hour).toBe(15);
            expect(parsedFFMed.minute).toBe(30);
            expect(parsedFFMed.second).toBe(45);
          }
        });
      });

      test("preserves Info.months for ja/ja-JP and zh+hanidec MMMM parsing contract", () => {
        withFrozenNow(nowTs, () => {
          const expectedJaMonths = [
            "1月",
            "2月",
            "3月",
            "4月",
            "5月",
            "6月",
            "7月",
            "8月",
            "9月",
            "10月",
            "11月",
            "12月",
          ];
          for (const locale of ["ja", "ja-JP", "JA-JP"]) {
            expect(Info.months("short", { locale })).toEqual(expectedJaMonths);
            expect(Info.months("long", { locale })).toEqual(expectedJaMonths);
            expect(Info.monthsFormat("short", { locale })).toEqual(expectedJaMonths);
          }

          // Guardrail: zh + hanidec MMMM still matches "四" (test/datetime/tokenParse.test.js:941-960)
          const zhParsed = DateTime.fromFormat(
            "〇三-四-二〇一九 一二:三四:四九 下午",
            "dd-MMMM-yyyy hh:mm:ss a",
            { locale: "zh", numberingSystem: "hanidec", zone: "utc" }
          );
          expect(zhParsed.isValid).toBe(true);
          expect(zhParsed.year).toBe(2019);
          expect(zhParsed.month).toBe(4);
          expect(zhParsed.day).toBe(3);
        });
      });
    });
  }
});
