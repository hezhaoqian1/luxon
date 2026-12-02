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

describe("Gregorian eras in Locale#eras and default toFormat era tokens", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("non-Gregorian default Intl locales (th-TH, fa-IR, ps-AF) emit Gregorian eras and round-trip AD years without negation", () => {
        withFrozenNow(nowTs, () => {
          for (const locale of ["th-TH", "fa-IR", "ps-AF"]) {
            const dtAd = DateTime.utc(2024, 4, 16, 12, 0).setLocale(locale);
            const dtBc = DateTime.utc(-44, 3, 15, 12, 0).setLocale(locale);

            for (const [fmt, eraToken, len] of [
              ["yyyy G MM dd", "G", "short"],
              ["yyyy GG MM dd", "GG", "long"],
            ]) {
              const formatted = dtAd.toFormat(fmt);
              const parsed = DateTime.fromFormat(formatted, fmt, { locale, zone: "utc" });
              expect(parsed.isValid).toBe(true);
              expect(parsed.year).toBe(2024);
              expect(parsed.month).toBe(4);
              expect(parsed.day).toBe(16);

              const infoEras = Info.eras(len, { locale });
              expect(dtBc.toFormat(eraToken)).toBe(infoEras[0]);
              expect(dtAd.toFormat(eraToken)).toBe(infoEras[1]);
              expect(dtAd.loc.eras(len)).toEqual(infoEras);
            }

            const narrowEras = Info.eras("narrow", { locale });
            expect(dtBc.toFormat("GGGGG")).toBe(narrowEras[0]);
            expect(dtAd.toFormat("GGGGG")).toBe(narrowEras[1]);
          }
        });
      });

      test("parses Gregorian BCE dates and rejects non-Gregorian era strings instead of negating AD years", () => {
        withFrozenNow(nowTs, () => {
          const thBc = DateTime.fromFormat("0044 ก่อน ค.ศ. 03 15", "yyyy G MM dd", {
            locale: "th-TH",
            zone: "utc",
          });
          expect(thBc.isValid).toBe(true);
          expect(thBc.year).toBe(-44);
          expect(thBc.month).toBe(3);
          expect(thBc.day).toBe(15);

          const faBc = DateTime.fromFormat("۰۰۴۴ ق.م. ۰۳ ۱۵", "yyyy G MM dd", {
            locale: "fa-IR",
            zone: "utc",
          });
          expect(faBc.isValid).toBe(true);
          expect(faBc.year).toBe(-44);
          expect(faBc.month).toBe(3);
          expect(faBc.day).toBe(15);

          for (const [input, locale] of [
            ["2024 พ.ศ. 04 16", "th-TH"],
            ["2024 พ.ศ. 04 16", "th-TH-u-ca-buddhist"],
            ["2024 BE 04 16", "en-US-u-ca-buddhist"],
            ["۲۰۲۴ ه‍.ش. ۰۴ ۱۶", "fa-IR"],
          ]) {
            const parsed = DateTime.fromFormat(input, "yyyy G MM dd", { locale, zone: "utc" });
            expect(parsed.isValid).toBe(false);
            expect(parsed.invalidReason).toBe("unparsable");
          }
        });
      });

      test("explicit non-Gregorian outputCalendar still formats non-Gregorian eras in toFormat", () => {
        withFrozenNow(nowTs, () => {
          const baseDt = DateTime.utc(2024, 5, 15, 12, 0);
          for (const [locale, outputCalendar, expectedYear, expectedEra] of [
            ["th-TH-u-ca-buddhist", null, "2567", "พ.ศ."],
            ["th-TH", "buddhist", "2567", "พ.ศ."],
            ["en-US-u-ca-buddhist", null, "2567", "BE"],
            ["fa-IR-u-ca-persian", null, "۱۴۰۳", "ه‍.ش."],
            ["ja-JP-u-ca-japanese", null, "6", "令和"],
            ["en-US", "islamic", "1445", "AH"],
          ]) {
            const dt = outputCalendar
              ? baseDt.reconfigure({ locale, outputCalendar })
              : baseDt.setLocale(locale);
            expect(dt.toFormat("yyyy")).toBe(expectedYear);
            expect(dt.toFormat("G")).toBe(expectedEra);
          }
        });
      });

      test("preserves era formatting and parsing for Gregorian locales", () => {
        withFrozenNow(nowTs, () => {
          for (const locale of ["en-US", "fr-FR", "de-DE", "ja-JP", "zh-CN", "ar-SA", "he-IL"]) {
            const dtAd = DateTime.utc(2024, 4, 16, 12, 0).setLocale(locale);
            const formatted = dtAd.toFormat("yyyy G MM dd");
            const parsed = DateTime.fromFormat(formatted, "yyyy G MM dd", { locale, zone: "utc" });
            expect(parsed.isValid).toBe(true);
            expect(parsed.year).toBe(2024);
          }
        });
      });

      test("isolates Gregorian Locale#eras caching under Settings.defaultOutputCalendar = buddhist", () => {
        withFrozenNow(nowTs, () => {
          const oldCal = Settings.defaultOutputCalendar;
          try {
            Settings.defaultOutputCalendar = "buddhist";
            Settings.resetCaches();

            for (const locale of ["en-US", "th-TH", "fa-IR", "ja-JP"]) {
              const infoShort = Info.eras("short", { locale });
              expect(infoShort[0]).not.toBe(infoShort[1]);

              const dtBud = DateTime.utc(2024, 4, 16, 12, 0).setLocale(locale);
              const dtGreg = dtBud.reconfigure({ outputCalendar: "gregory" });
              expect(dtBud.loc.eras("short")).toEqual(infoShort);
              expect(dtGreg.loc.eras("short")).toEqual(infoShort);
              expect(dtGreg.toFormat("G")).toBe(infoShort[1]);

              const parsed = DateTime.fromFormat(`2024 ${infoShort[1]} 04 16`, "yyyy G MM dd", {
                locale,
                zone: "utc",
              });
              expect(parsed.isValid).toBe(true);
              expect(parsed.year).toBe(2024);
            }
          } finally {
            Settings.defaultOutputCalendar = oldCal;
            Settings.resetCaches();
          }
        });
      });

      test("BCP-47 -u- subtags without -ca- (e.g. fa-IR-u-nu-latn, th-TH-u-hc-h23, th-TH-u-nu-thai, ps-AF-u-nu-latn) stay Gregorian in toFormat and round-trip with fromFormat", () => {
        withFrozenNow(nowTs, () => {
          const cases = [
            ["fa-IR-u-nu-latn", "fa-IR", "latn"],
            ["fa-IR-u-hc-h23", "fa-IR", null],
            ["th-TH-u-hc-h23", "th-TH", null],
            ["th-TH-u-nu-thai", "th-TH", "thai"],
            ["ps-AF-u-nu-latn", "ps-AF", "latn"],
          ];

          for (const [tag, baseLocale, explicitNu] of cases) {
            const dtAd = DateTime.utc(2024, 4, 16, 12, 0).setLocale(tag);
            const dtBc = DateTime.utc(-44, 3, 15, 12, 0).setLocale(tag);
            const dtOpt = explicitNu
              ? DateTime.utc(2024, 4, 16, 12, 0).reconfigure({
                  locale: baseLocale,
                  numberingSystem: explicitNu,
                })
              : DateTime.utc(2024, 4, 16, 12, 0).setLocale(baseLocale);

            expect(dtAd.loc.explicitOutputCalendar).toBe(false);

            for (const [fmt, eraToken, len] of [
              ["yyyy G MM dd", "G", "short"],
              ["yyyy GG MM dd", "GG", "long"],
            ]) {
              const formatted = dtAd.toFormat(fmt);
              expect(formatted).toBe(dtOpt.toFormat(fmt));

              const parsed = DateTime.fromFormat(formatted, fmt, { locale: tag, zone: "utc" });
              expect(parsed.isValid).toBe(true);
              expect(parsed.year).toBe(2024);
              expect(parsed.month).toBe(4);
              expect(parsed.day).toBe(16);

              const infoEras = Info.eras(len, { locale: tag });
              expect(dtBc.toFormat(eraToken)).toBe(infoEras[0]);
              expect(dtAd.toFormat(eraToken)).toBe(infoEras[1]);
              expect(dtAd.loc.eras(len)).toEqual(infoEras);
            }

            const narrowEras = Info.eras("narrow", { locale: tag });
            expect(dtBc.toFormat("GGGGG")).toBe(narrowEras[0]);
            expect(dtAd.toFormat("GGGGG")).toBe(narrowEras[1]);
          }
        });
      });

      test("explicit -u-ca- tags with other -u- keys and Settings.defaultOutputCalendar still emit non-Gregorian eras", () => {
        withFrozenNow(nowTs, () => {
          const baseDt = DateTime.utc(2024, 5, 15, 12, 0);

          const faPersianLatn = baseDt.setLocale("fa-IR-u-ca-persian-nu-latn");
          expect(faPersianLatn.loc.explicitOutputCalendar).toBe(true);
          expect(faPersianLatn.toFormat("yyyy")).toBe("1403");
          expect(faPersianLatn.toFormat("G")).toBe("ه‍.ش.");

          const thBudThai = baseDt.setLocale("th-TH-u-ca-buddhist-nu-thai");
          expect(thBudThai.loc.explicitOutputCalendar).toBe(true);
          expect(thBudThai.toFormat("yyyy")).toBe("๒๕๖๗");
          expect(thBudThai.toFormat("G")).toBe("พ.ศ.");

          const oldCal = Settings.defaultOutputCalendar;
          try {
            Settings.defaultOutputCalendar = "buddhist";
            Settings.resetCaches();

            for (const dtThH23 of [
              DateTime.utc(2024, 5, 15, 12, 0, { locale: "th-TH-u-hc-h23" }),
              DateTime.utc(2024, 5, 15, 12, 0).setLocale("th-TH-u-hc-h23"),
            ]) {
              expect(dtThH23.loc.explicitOutputCalendar).toBe(true);
              expect(dtThH23.toFormat("yyyy")).toBe("2567");
              expect(dtThH23.toFormat("G")).toBe("พ.ศ.");
            }

            Settings.defaultOutputCalendar = "persian";
            Settings.resetCaches();

            for (const dtFaLatn of [
              DateTime.utc(2024, 5, 15, 12, 0, { locale: "fa-IR-u-nu-latn" }),
              DateTime.utc(2024, 5, 15, 12, 0).setLocale("fa-IR-u-nu-latn"),
            ]) {
              expect(dtFaLatn.loc.explicitOutputCalendar).toBe(true);
              expect(dtFaLatn.toFormat("yyyy")).toBe("1403");
              expect(dtFaLatn.toFormat("G")).toBe("ه‍.ش.");
            }
          } finally {
            Settings.defaultOutputCalendar = oldCal;
            Settings.resetCaches();
          }
        });
      });
    });
  }
});
