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

describe("DateTime#toFormat era tokens (G/GG/GGGGG) on eraless calendars", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("emits empty string instead of literal 'null' for iso8601, chinese, and dangi calendars", () => {
        withFrozenSettings(nowTs, () => {
          const eralessConfigs = [
            { locale: "en-US", outputCalendar: "iso8601" },
            { locale: "en-US-u-ca-iso8601" },
            { locale: "fr-FR", outputCalendar: "iso8601" },
            { locale: "en-US", outputCalendar: "chinese" },
            { locale: "zh-CN-u-ca-chinese" },
            { locale: "en-US", outputCalendar: "dangi" },
            { locale: "ko-KR-u-ca-dangi" },
          ];

          for (const opts of eralessConfigs) {
            const dt = DateTime.utc(2024, 6, 25, opts);
            for (const tok of ["G", "GG", "GGGGG"]) {
              expect(dt.toFormat(tok)).toBe("");
            }
            expect(dt.toFormat("MM/dd G")).not.toContain("null");
            expect(dt.toFormat("MM/dd GG")).not.toContain("null");
            expect(dt.toFormat("MM/dd GGGGG")).not.toContain("null");
          }

          // Also via Settings.defaultOutputCalendar
          Settings.defaultOutputCalendar = "iso8601";
          Settings.resetCaches();
          const dtDefault = DateTime.utc(2024, 6, 25, { locale: "en-US" });
          expect(dtDefault.toFormat("G")).toBe("");
          expect(dtDefault.toFormat("GG")).toBe("");
          expect(dtDefault.toFormat("GGGGG")).toBe("");
          expect(dtDefault.toFormat("yyyy-MM-dd G")).toBe("2024-06-25 ");
        });
      });

      test("preserves era formatting for era-bearing calendars and AD/BC dates", () => {
        withFrozenSettings(nowTs, () => {
          const dtEnAd = DateTime.utc(2024, 6, 25, { locale: "en-US" });
          expect(dtEnAd.toFormat("G")).toBe("AD");
          expect(dtEnAd.toFormat("GG")).toBe("Anno Domini");
          expect(dtEnAd.toFormat("GGGGG")).toBe("A");

          const dtEnBc = DateTime.utc(-44, 3, 15, { locale: "en-US" });
          expect(dtEnBc.toFormat("G")).toBe("BC");
          expect(dtEnBc.toFormat("GG")).toBe("Before Christ");
          expect(dtEnBc.toFormat("GGGGG")).toBe("B");

          const dtDe = DateTime.utc(2024, 6, 25, { locale: "de" });
          expect(dtDe.toFormat("G")).toBe("n. Chr.");

          const eraCalendars = [
            ["gregory", "AD"],
            ["buddhist", "BE"],
            ["islamic", "AH"],
            ["hebrew", "AM"],
            ["persian", "AP"],
            ["roc", "Minguo"],
          ];
          for (const [cal, expectedShort] of eraCalendars) {
            const dt = DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: cal });
            expect(dt.toFormat("G")).toBe(expectedShort);
            expect(dt.toFormat("GG").length).toBeGreaterThan(0);
            expect(dt.toFormat("GGGGG").length).toBeGreaterThan(0);
          }

          for (const cal of ["coptic", "ethiopic", "indian"]) {
            const dt = DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: cal });
            expect(dt.toFormat("G")).toBe(dt.loc.extract(dt, { era: "short" }, "era"));
            expect(dt.toFormat("G").length).toBeGreaterThan(0);
          }

          const dtJp = DateTime.utc(2024, 6, 25, { locale: "ja-JP", outputCalendar: "japanese" });
          expect(dtJp.toFormat("G")).toBe("令和");
        });
      });
    });
  }
});
