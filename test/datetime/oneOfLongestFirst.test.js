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

describe("oneOf longest-first regex alternation prevents prefix shadowing", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips all 12 months without prefix shadowing in vi-VN, zh-CN, and zh+hanidec", () => {
        withFrozenNow(nowTs, () => {
          const configs = [
            {
              cfg: { locale: "vi-VN" },
              formats: ["MMMMd", "MMMd", "LLLLd", "LLLd", "MMMMyy", "MMMMyyyy"],
            },
            {
              cfg: { locale: "zh-CN" },
              formats: ["MMMMd", "MMMMyy", "MMMMyyyy"],
            },
            {
              cfg: { locale: "zh", numberingSystem: "hanidec" },
              formats: ["MMMMd", "LLLLd", "MMMMyy", "MMMMyyyy"],
            },
          ];

          for (const { cfg, formats } of configs) {
            const beforeMonthsFormat = Info.monthsFormat("long", cfg).slice();
            const beforeMonthsStandalone = Info.months("long", cfg).slice();

            for (const fmt of formats) {
              for (let m = 1; m <= 12; m++) {
                const dt = DateTime.utc(2024, m, 5).reconfigure(cfg);
                const formatted = dt.toFormat(fmt);
                const parsed = DateTime.fromFormat(formatted, fmt, { ...cfg, zone: "utc" });
                expect(parsed.isValid).toBe(true);
                expect(parsed.month).toBe(m);
                if (fmt.includes("d")) {
                  expect(parsed.day).toBe(5);
                }
                if (fmt.includes("y")) {
                  expect(parsed.year).toBe(2024);
                }
              }
            }

            // Cached locale month arrays must NOT be mutated by sorting
            expect(Info.monthsFormat("long", cfg)).toEqual(beforeMonthsFormat);
            expect(Info.months("long", cfg)).toEqual(beforeMonthsStandalone);
          }
        });
      });

      test("prevents alphabetic prefix shadowing in tr-TR weekdays (Cuma/Cumartesi) and cs-CZ months (červen/červenec)", () => {
        withFrozenNow(nowTs, () => {
          const trSat = DateTime.utc(2024, 1, 6).setLocale("tr-TR");
          const trParsed = DateTime.fromFormat(trSat.toFormat("EEEEz"), "EEEEz", {
            locale: "tr-TR",
            setZone: true,
          });
          expect(trParsed.isValid).toBe(true);
          expect(trParsed.weekday).toBe(6);
          expect(trParsed.zoneName).toBe("UTC");

          const csJul = DateTime.utc(2024, 7, 15).setLocale("cs-CZ");
          const csParsed = DateTime.fromFormat(csJul.toFormat("LLLLz"), "LLLLz", {
            locale: "cs-CZ",
            setZone: true,
          });
          expect(csParsed.isValid).toBe(true);
          expect(csParsed.month).toBe(7);
          expect(csParsed.zoneName).toBe("UTC");
        });
      });

      test("preserves zh+hanidec and French optional-period parsing", () => {
        withFrozenNow(nowTs, () => {
          const zh = DateTime.fromFormat(
            "〇三-四-二〇一九 一二:三四:四九 下午",
            "dd-MMMM-yyyy hh:mm:ss a",
            { locale: "zh", numberingSystem: "hanidec", zone: "utc" }
          );
          expect(zh.isValid).toBe(true);
          expect(zh.year).toBe(2019);
          expect(zh.month).toBe(4);
          expect(zh.day).toBe(3);

          for (const frInput of ["janv. 25 1982", "janv 25 1982"]) {
            const fr = DateTime.fromFormat(frInput, "LLL dd yyyy", { locale: "fr", zone: "utc" });
            expect(fr.isValid).toBe(true);
            expect(fr.year).toBe(1982);
            expect(fr.month).toBe(1);
            expect(fr.day).toBe(25);
          }
        });
      });
    });
  }
});
