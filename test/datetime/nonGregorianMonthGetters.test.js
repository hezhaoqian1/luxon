/* global test expect describe */

import { DateTime, Info, Settings } from "../../src/luxon";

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

describe("DateTime#monthShort and DateTime#monthLong for non-Gregorian outputCalendar", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("returns the actual calendar month for islamic, hebrew, persian, coptic, ethiopic, chinese, dangi, indian", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            // Islamic: 2024-06-25 is 19 Dhu'l-Hijjah 1445 (NOT Jumada II!)
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "islamic" }),
              "Dhuʻl-H.",
              "Dhuʻl-Hijjah",
            ],
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US-u-ca-islamic" }),
              "Dhuʻl-H.",
              "Dhuʻl-Hijjah",
            ],
            // Hebrew leap year 5784: 2024-03-25 is 15 Adar II (NOT Nisan!)
            [
              DateTime.utc(2024, 3, 25, { locale: "en-US", outputCalendar: "hebrew" }),
              "Adar II",
              "Adar II",
            ],
            [DateTime.utc(2024, 3, 25, { locale: "en-US-u-ca-hebrew" }), "Adar II", "Adar II"],
            // Persian: 2024-06-25 is 5 Tir 1403 (NOT Khordad!)
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "persian" }),
              "Tir",
              "Tir",
            ],
            [
              DateTime.utc(2024, 6, 25, { locale: "fa-IR", outputCalendar: "persian" }),
              "تیر",
              "تیر",
            ],
            [DateTime.utc(2024, 6, 25, { locale: "fa-IR-u-ca-persian" }), "تیر", "تیر"],
            // Coptic & Ethiopic 13th month: 2024-09-08 is Nasie / Pagumen
            [
              DateTime.utc(2024, 9, 8, { locale: "en-US", outputCalendar: "coptic" }),
              "Nasie",
              "Nasie",
            ],
            [
              DateTime.utc(2024, 9, 8, { locale: "en-US", outputCalendar: "ethiopic" }),
              "Pagumen",
              "Pagumen",
            ],
            // Chinese & Dangi: 2024-06-25 is Fifth Month
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "chinese" }),
              "Mo5",
              "Fifth Month",
            ],
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "dangi" }),
              "Mo5",
              "Fifth Month",
            ],
            [
              DateTime.utc(2024, 6, 25, { locale: "zh-CN", outputCalendar: "chinese" }),
              "五月",
              "五月",
            ],
            // Indian: 2024-06-25 is Asadha
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "indian" }),
              "Asadha",
              "Asadha",
            ],
            // Gregorian-aligned non-Gregorian calendars
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "buddhist" }),
              "Jun",
              "June",
            ],
            [
              DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "japanese" }),
              "Jun",
              "June",
            ],
            [DateTime.utc(2024, 6, 25, { locale: "en-US", outputCalendar: "roc" }), "Jun", "June"],
            // Japanese locale preserves trailing 月 across non-Gregorian calendars
            [
              DateTime.utc(2024, 6, 25, { locale: "ja-JP", outputCalendar: "japanese" }),
              "6月",
              "6月",
            ],
            [
              DateTime.utc(2024, 6, 25, { locale: "ja-JP", outputCalendar: "islamic" }),
              "12月",
              "12月",
            ],
            [
              DateTime.utc(2024, 9, 8, { locale: "ja-JP", outputCalendar: "coptic" }),
              "13月",
              "13月",
            ],
          ];

          for (const [dt, expectedShort, expectedLong] of cases) {
            expect(dt.monthShort).toBe(expectedShort);
            expect(dt.monthLong).toBe(expectedLong);
            expect(dt.monthShort).toBe(dt.toFormat("LLL"));
            expect(dt.monthLong).toBe(dt.toFormat("LLLL"));
            expect(dt.monthShort).toBe(dt.toLocaleString({ month: "short" }));
            expect(dt.monthLong).toBe(dt.toLocaleString({ month: "long" }));
          }
        });
      });

      test("matches toFormat(LLL/LLLL) and toLocaleString across every Intl-supported calendar", () => {
        withFrozenSettings(nowTs, () => {
          const calendars = Intl.supportedValuesOf("calendar");
          const dates = [
            DateTime.utc(2024, 3, 25),
            DateTime.utc(2024, 6, 25),
            DateTime.utc(2024, 9, 8),
          ];
          for (const cal of calendars) {
            for (const locale of ["en-US", "fr-FR", "ja-JP", "zh-CN"]) {
              for (const base of dates) {
                const dt = base.reconfigure({ locale, outputCalendar: cal });
                expect(dt.monthShort).toBe(dt.toFormat("LLL"));
                expect(dt.monthLong).toBe(dt.toFormat("LLLL"));
                expect(dt.monthShort).toBe(dt.toLocaleString({ month: "short" }));
                expect(dt.monthLong).toBe(dt.toLocaleString({ month: "long" }));
              }
            }
          }
        });
      });

      test("respects DateTime zone across calendar month boundaries and returns null for invalid DateTimes", () => {
        withFrozenSettings(nowTs, () => {
          // 2024-06-20T22:00:00Z is 2024-06-20 (Khordad 31) in UTC, 2024-06-21 (Tir 1) in UTC+5:30 / Asia/Tehran
          const inUtc = DateTime.fromISO("2024-06-20T22:00:00Z", {
            zone: "utc",
            locale: "en-US",
            outputCalendar: "persian",
          });
          const inPlus530 = inUtc.setZone("UTC+5:30");
          expect(inUtc.monthLong).toBe("Khordad");
          expect(inPlus530.monthLong).toBe("Tir");
          expect(inUtc.monthLong).toBe(inUtc.toFormat("LLLL"));
          expect(inPlus530.monthLong).toBe(inPlus530.toFormat("LLLL"));

          // Invalid DateTime still returns null
          const inv = DateTime.invalid("bad").reconfigure({ outputCalendar: "islamic" });
          expect(inv.monthShort).toBe(null);
          expect(inv.monthLong).toBe(null);

          // Gregorian fast path preserved
          const greg = DateTime.utc(2024, 6, 25, { locale: "en-US" });
          expect(greg.monthShort).toBe("Jun");
          expect(greg.monthLong).toBe("June");
          const gregExplicit = DateTime.utc(2024, 6, 25, {
            locale: "fr",
            outputCalendar: "gregory",
          });
          expect(gregExplicit.monthShort).toBe("juin");
          expect(gregExplicit.monthLong).toBe("juin");
        });
      });

      test("BCP-47 -u- subtags without -ca- (fa-IR-u-nu-latn, fa-IR-u-hc-h23, ps-AF-u-nu-latn, th-TH-u-nu-thai, th-TH-u-hc-h23) return Gregorian months matching Info.months and toFormat(LLL/LLLL)", () => {
        withFrozenSettings(nowTs, () => {
          for (const tag of [
            "fa-IR-u-nu-latn",
            "fa-IR-u-hc-h23",
            "ps-AF-u-nu-latn",
            "th-TH-u-nu-thai",
            "th-TH-u-hc-h23",
          ]) {
            const dt = DateTime.utc(2024, 6, 25, { locale: tag });
            const infoShort = Info.months("short", { locale: tag });
            const infoLong = Info.months("long", { locale: tag });

            expect(dt.loc.explicitOutputCalendar).toBe(false);
            expect(dt.monthShort).toBe(infoShort[5]);
            expect(dt.monthLong).toBe(infoLong[5]);
            expect(dt.monthShort).toBe(dt.toFormat("LLL"));
            expect(dt.monthLong).toBe(dt.toFormat("LLLL"));
          }

          // Explicit Persian via -u-ca-persian, outputCalendar option, and Settings.defaultOutputCalendar still return Persian months
          const dtTag = DateTime.utc(2024, 6, 25, { locale: "fa-IR-u-ca-persian" });
          const dtTagLatn = DateTime.utc(2024, 6, 25, { locale: "fa-IR-u-ca-persian-nu-latn" });
          const dtOpt = DateTime.utc(2024, 6, 25, { locale: "fa-IR", outputCalendar: "persian" });

          for (const dt of [dtTag, dtTagLatn, dtOpt]) {
            expect(dt.loc.explicitOutputCalendar).toBe(true);
            expect(dt.monthShort).toBe("تیر");
            expect(dt.monthLong).toBe("تیر");
            expect(dt.monthShort).toBe(dt.toFormat("LLL"));
            expect(dt.monthLong).toBe(dt.toFormat("LLLL"));
          }

          Settings.defaultOutputCalendar = "persian";
          Settings.resetCaches();
          for (const dtDefault of [
            DateTime.utc(2024, 6, 25, { locale: "fa-IR" }),
            DateTime.utc(2024, 6, 25, { locale: "fa-IR-u-nu-latn" }),
          ]) {
            expect(dtDefault.loc.explicitOutputCalendar).toBe(true);
            expect(dtDefault.monthShort).toBe("تیر");
            expect(dtDefault.monthLong).toBe("تیر");
            expect(dtDefault.monthShort).toBe(dtDefault.toFormat("LLL"));
            expect(dtDefault.monthLong).toBe(dtDefault.toFormat("LLLL"));
          }
        });
      });
    });
  }
});
