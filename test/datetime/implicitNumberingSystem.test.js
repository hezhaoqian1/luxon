/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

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

describe("Implicit non-Latin locale dual-script parsing and strict-mode guardrails", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("non-Latin default locales (ar-EG, fa, bn, my, mr, ne) parse both native digits and ASCII when numberingSystem is unspecified", () => {
        withFrozenNow(nowTs, () => {
          const refDt = DateTime.utc(2024, 5, 14, 12, 30, 45);
          const fmt = "yyyy-MM-dd HH:mm:ss";
          const ascii = "2024-05-14 12:30:45";

          // Gregorian-calendar non-Latin locales: native roundtrip + ASCII
          for (const locale of ["ar-EG", "bn", "my", "mr", "ne"]) {
            const nativeStr = refDt.setLocale(locale).toFormat(fmt);
            // Sanity check that ICU actually emitted non-ASCII digits
            expect(nativeStr).not.toBe(ascii);

            const parsedNative = DateTime.fromFormat(nativeStr, fmt, { locale, zone: "UTC" });
            expect(parsedNative.isValid).toBe(true);
            expect(parsedNative.toMillis()).toBe(refDt.toMillis());

            const parsedAscii = DateTime.fromFormat(ascii, fmt, { locale, zone: "UTC" });
            expect(parsedAscii.isValid).toBe(true);
            expect(parsedAscii.toMillis()).toBe(refDt.toMillis());
          }

          // ar-EG macro token 'D' (contains \u200f RTL marks in ICU) roundtrips cleanly
          const arMacroD = refDt.setLocale("ar-EG").toFormat("D");
          const parsedArD = DateTime.fromFormat(arMacroD, "D", { locale: "ar-EG", zone: "UTC" });
          expect(parsedArD.isValid).toBe(true);
          expect(parsedArD.toISODate()).toBe("2024-05-14");

          // fa defaults to Persian calendar in ICU: test Gregorian calendar + calendar-independent time/offset format
          const faGregStr = refDt
            .reconfigure({ locale: "fa", outputCalendar: "gregory" })
            .toFormat(fmt);
          expect(faGregStr).not.toBe(ascii);
          const parsedFaGreg = DateTime.fromFormat(faGregStr, fmt, {
            locale: "fa",
            outputCalendar: "gregory",
            zone: "UTC",
          });
          expect(parsedFaGreg.isValid).toBe(true);
          expect(parsedFaGreg.toMillis()).toBe(refDt.toMillis());

          const parsedFaAscii = DateTime.fromFormat(ascii, fmt, {
            locale: "fa",
            outputCalendar: "gregory",
            zone: "UTC",
          });
          expect(parsedFaAscii.isValid).toBe(true);
          expect(parsedFaAscii.toMillis()).toBe(refDt.toMillis());

          const faTimeStr = refDt.setLocale("fa").toFormat("HH:mm:ss Z");
          const parsedFaTime = DateTime.fromFormat(faTimeStr, "HH:mm:ss Z", {
            locale: "fa",
            zone: "UTC",
          });
          expect(parsedFaTime.isValid).toBe(true);
          expect(parsedFaTime.hour).toBe(12);
          expect(parsedFaTime.minute).toBe(30);
          expect(parsedFaTime.second).toBe(45);
        });
      });

      test("mixed-script digits inside a single numeric field are strictly rejected", () => {
        withFrozenNow(nowTs, () => {
          // Guard against parseInt('2٠') silently truncating to 2
          expect(DateTime.fromFormat("٢0٢4-05-14", "yyyy-MM-dd", { locale: "ar-EG" }).isValid).toBe(
            false
          );
          expect(DateTime.fromFormat("2٠24-05-14", "yyyy-MM-dd", { locale: "ar-EG" }).isValid).toBe(
            false
          );
          expect(
            DateTime.fromFormat("2024-05-14 1٢:30:45", "yyyy-MM-dd HH:mm:ss", {
              locale: "ar-EG",
            }).isValid
          ).toBe(false);
        });
      });

      test("explicit numberingSystem, BCP-47 -u-nu-, unknown numberingSystem, and Settings.defaultNumberingSystem preserve strict single-script parsing", () => {
        withFrozenNow(nowTs, () => {
          const arabDate = "٢٠٢٤-٠٥-١٤";
          const asciiDate = "2024-05-14";

          // Explicit latn (option and BCP-47 tag) strictly rejects Arabic-Indic digits
          for (const opts of [
            { locale: "ar-EG", numberingSystem: "latn", zone: "UTC" },
            { locale: "ar-EG-u-nu-latn", zone: "UTC" },
          ]) {
            expect(DateTime.fromFormat(arabDate, "yyyy-MM-dd", opts).isValid).toBe(false);
            const ok = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", opts);
            expect(ok.isValid).toBe(true);
            expect(ok.toISODate()).toBe("2024-05-14");
          }

          // Explicit arab (option and BCP-47 -u-ca-gregory-nu-arab) strictly rejects ASCII digits
          for (const arabOpts of [
            { locale: "ar-EG", numberingSystem: "arab", zone: "UTC" },
            { locale: "ar-EG-u-ca-gregory", numberingSystem: "arab", zone: "UTC" },
            { locale: "ar-EG-u-ca-gregory-nu-arab", zone: "UTC" },
          ]) {
            expect(DateTime.fromFormat(asciiDate, "yyyy-MM-dd", arabOpts).isValid).toBe(false);
            const okArab = DateTime.fromFormat(arabDate, "yyyy-MM-dd", arabOpts);
            expect(okArab.isValid).toBe(true);
            expect(okArab.toISODate()).toBe("2024-05-14");
          }

          // Unknown numberingSystem ("roman") falls back to strict ASCII (must NOT fall back to arab)
          const unknownOpts = { locale: "ar-EG", numberingSystem: "roman", zone: "UTC" };
          expect(DateTime.fromFormat(arabDate, "yyyy-MM-dd", unknownOpts).isValid).toBe(false);
          const okUnknown = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", unknownOpts);
          expect(okUnknown.isValid).toBe(true);
          expect(okUnknown.toISODate()).toBe("2024-05-14");

          // Settings.defaultNumberingSystem = "latn" enforces strict ASCII even on ar-EG
          const oldNu = Settings.defaultNumberingSystem;
          try {
            Settings.defaultNumberingSystem = "latn";
            Settings.resetCaches();
            expect(
              DateTime.fromFormat(arabDate, "yyyy-MM-dd", { locale: "ar-EG", zone: "UTC" }).isValid
            ).toBe(false);
            const okDefault = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", {
              locale: "ar-EG",
              zone: "UTC",
            });
            expect(okDefault.isValid).toBe(true);
            expect(okDefault.toISODate()).toBe("2024-05-14");
          } finally {
            Settings.defaultNumberingSystem = oldNu;
            Settings.resetCaches();
          }
        });
      });

      test("BCP-47 calendar extensions, NU region subtags, public equals/numberingSystem, and malformed/POSIX locales", () => {
        withFrozenNow(nowTs, () => {
          const arabDate = "٢٠٢٤-٠٥-١٤";
          const asciiDate = "2024-05-14";

          // ar-EG-u-ca-gregory, ar-EG-u-ca-islamic (including with outputCalendar override / clone),
          // and { locale: "ar-EG", outputCalendar: "gregory" } all keep dual-script acceptance
          for (const opts of [
            { locale: "ar-EG-u-ca-gregory", zone: "UTC" },
            { locale: "ar-EG", outputCalendar: "gregory", zone: "UTC" },
            { locale: "ar-EG-u-ca-islamic", zone: "UTC" },
            { locale: "ar-EG-u-ca-islamic", outputCalendar: "gregory", zone: "UTC" },
          ]) {
            const pArab = DateTime.fromFormat(arabDate, "yyyy-MM-dd", opts);
            const pAscii = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", opts);
            expect(pArab.isValid).toBe(true);
            expect(pAscii.isValid).toBe(true);
            expect(pArab.toISODate()).toBe("2024-05-14");
            expect(pAscii.toISODate()).toBe("2024-05-14");
          }

          // Region subtag "NU" (Niue) must not be misidentified as BCP-47 "-u-nu-" extension
          const enNu = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", {
            locale: "en-NU",
            zone: "UTC",
          });
          expect(enNu.isValid).toBe(true);
          expect(enNu.toISODate()).toBe("2024-05-14");
          expect(enNu.numberingSystem).toBe(null);

          const faNuNative = DateTime.utc(2024, 5, 14)
            .reconfigure({ locale: "fa-NU", outputCalendar: "gregory" })
            .toFormat("yyyy-MM-dd");
          expect(faNuNative).not.toBe(asciiDate);
          const faNuParsedNative = DateTime.fromFormat(faNuNative, "yyyy-MM-dd", {
            locale: "fa-NU",
            outputCalendar: "gregory",
            zone: "UTC",
          });
          const faNuParsedAscii = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", {
            locale: "fa-NU",
            outputCalendar: "gregory",
            zone: "UTC",
          });
          expect(faNuParsedNative.isValid).toBe(true);
          expect(faNuParsedAscii.isValid).toBe(true);
          expect(faNuParsedNative.toISODate()).toBe("2024-05-14");
          expect(faNuParsedAscii.toISODate()).toBe("2024-05-14");

          // Public DateTime#numberingSystem remains unchanged, while DateTime#equals distinguishes
          // implicit vs explicit numberingSystem (they diverge on subsequent setLocale/reconfigure)
          const dtImplicitCa = DateTime.fromFormat(arabDate, "yyyy-MM-dd", {
            locale: "ar-EG-u-ca-gregory",
            zone: "UTC",
          });
          const dtImplicitCaAscii = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", {
            locale: "ar-EG-u-ca-gregory",
            zone: "UTC",
          });
          const dtExplicitSameProps = DateTime.utc(2024, 5, 14).reconfigure({
            locale: "ar-EG-u-ca-gregory",
            numberingSystem: "arab",
          });
          const dtExplicitNuTag = DateTime.utc(2024, 5, 14).reconfigure({
            locale: "ar-EG-u-ca-gregory-nu-arab",
          });
          const dtPlainAr = DateTime.utc(2024, 5, 14).reconfigure({ locale: "ar-EG" });

          expect(dtImplicitCa.locale).toBe("ar-EG-u-ca-gregory");
          expect(dtImplicitCa.numberingSystem).toBe("arab");
          expect(dtImplicitCa.outputCalendar).toBe("gregory");
          expect(dtPlainAr.numberingSystem).toBe(null);

          expect(dtImplicitCa.equals(dtImplicitCaAscii)).toBe(true);
          expect(dtImplicitCa.equals(dtExplicitSameProps)).toBe(false);
          expect(dtImplicitCa.equals(dtExplicitNuTag)).toBe(false);

          // Malformed / POSIX locales must not throw RangeError
          for (const locale of ["zh_CN", "fr_FR", "POSIX"]) {
            let parsed;
            expect(() => {
              parsed = DateTime.fromFormat(asciiDate, "yyyy-MM-dd", { locale, zone: "UTC" });
            }).not.toThrow();
            expect(parsed.isValid).toBe(true);
            expect(parsed.toISODate()).toBe("2024-05-14");
          }
        });
      });
    });
  }
});
