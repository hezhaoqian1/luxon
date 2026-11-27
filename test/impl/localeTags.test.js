/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";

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

describe("BCP 47 locale tag handling in Locale / intlConfigString", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("explicit outputCalendar and numberingSystem override existing -u- subtags including multi-subtag values", () => {
        withFrozenNow(nowTs, () => {
          const be = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            {
              locale: "be-u-ca-coptic-nu-mong",
              outputCalendar: "islamic",
              numberingSystem: "thai",
              zone: "utc",
            }
          );
          // Preserves original dt.locale string per create.test.js:804-858
          expect(be.locale).toBe("be-u-ca-coptic-nu-mong");
          expect(be.outputCalendar).toBe("islamic");
          expect(be.numberingSystem).toBe("thai");
          const beResolved = be.resolvedLocaleOptions();
          expect(beResolved.outputCalendar).toBe("islamic");
          expect(beResolved.numberingSystem).toBe("thai");

          // Multi-subtag calendar value `islamic-civil` must be fully replaced with no leftover `-civil`
          const ar = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            {
              locale: "ar-EG-u-ca-islamic-civil-nu-arab",
              outputCalendar: "gregory",
              numberingSystem: "latn",
              zone: "utc",
            }
          );
          expect(ar.locale).toBe("ar-EG-u-ca-islamic-civil-nu-arab");
          expect(ar.outputCalendar).toBe("gregory");
          expect(ar.numberingSystem).toBe("latn");
          const arResolved = ar.resolvedLocaleOptions();
          expect(arResolved.outputCalendar).toBe("gregory");
          expect(arResolved.numberingSystem).toBe("latn");
          expect(arResolved.locale).not.toContain("-civil");
          // Formatting actually uses overridden numberingSystem (latn) without throwing
          expect(ar.toFormat("yyyy")).toBe("2024");

          // Reconfigure overrides existing -u- subtags as well
          const arBase = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            { locale: "ar-EG-u-ca-islamic-civil-nu-arab", zone: "utc" }
          );
          const arReconf = arBase.reconfigure({
            outputCalendar: "hebrew",
            numberingSystem: "latn",
          });
          expect(arReconf.locale).toBe("ar-EG-u-ca-islamic-civil-nu-arab");
          expect(arReconf.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
          expect(arReconf.resolvedLocaleOptions().numberingSystem).toBe("latn");
          expect(arReconf.resolvedLocaleOptions().locale).not.toContain("-civil");
        });
      });

      test("clears all duplicate -u- keys when overridden", () => {
        withFrozenNow(nowTs, () => {
          const dt = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            {
              locale: "be-u-ca-coptic-ca-islamic",
              outputCalendar: "hebrew",
              zone: "utc",
            }
          );
          expect(dt.locale).toBe("be-u-ca-coptic-ca-islamic");
          expect(dt.outputCalendar).toBe("hebrew");
          const resolved = dt.resolvedLocaleOptions();
          expect(resolved.outputCalendar).toBe("hebrew");
          expect(resolved.locale).not.toContain("coptic");
          expect(resolved.locale).not.toContain("islamic");
        });
      });

      test("parses and overrides uppercase -U- and -X- extensions case-insensitively", () => {
        withFrozenNow(nowTs, () => {
          const upperU = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            { locale: "en-US-U-CA-HEBREW-NU-ARAB", zone: "utc" }
          );
          expect(upperU.outputCalendar).toBe("hebrew");
          expect(upperU.numberingSystem).toBe("arab");
          expect(upperU.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
          expect(upperU.resolvedLocaleOptions().numberingSystem).toBe("arab");

          // Overriding uppercase -U- must not append duplicate -u- or throw RangeError
          const upperUOverride = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            {
              locale: "en-US-U-CA-HEBREW-NU-ARAB",
              outputCalendar: "gregory",
              numberingSystem: "latn",
              zone: "utc",
            }
          );
          expect(upperUOverride.resolvedLocaleOptions().outputCalendar).toBe("gregory");
          expect(upperUOverride.resolvedLocaleOptions().numberingSystem).toBe("latn");

          // Uppercase -X- private extension is stripped before attaching -u- extensions
          const upperX = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            {
              locale: "en-US-X-PRIVATE",
              outputCalendar: "hebrew",
              zone: "utc",
            }
          );
          expect(upperX.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
        });
      });

      test("does not corrupt region codes (en-CA, en-NU), -t- transforms, or -x- private subtags", () => {
        withFrozenNow(nowTs, () => {
          // en-CA (Canada) must preserve CA region while applying outputCalendar: "hebrew"
          const enCA = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            { locale: "en-CA", outputCalendar: "hebrew", zone: "utc" }
          );
          expect(enCA.locale).toBe("en-CA");
          const caResolved = enCA.resolvedLocaleOptions();
          expect(caResolved.locale.startsWith("en-CA")).toBe(true);
          expect(caResolved.outputCalendar).toBe("hebrew");

          // en-NU (Niue) must preserve NU region while applying numberingSystem: "arab"
          const enNU = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            { locale: "en-NU", numberingSystem: "arab", zone: "utc" }
          );
          expect(enNU.locale).toBe("en-NU");
          const nuResolved = enNU.resolvedLocaleOptions();
          expect(nuResolved.locale.startsWith("en-NU")).toBe(true);
          expect(nuResolved.numberingSystem).toBe("arab");

          // -t- transform extension must not break when adding/overriding -u- keys
          const withT = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            { locale: "en-t-ja", outputCalendar: "hebrew", zone: "utc" }
          );
          expect(withT.resolvedLocaleOptions().outputCalendar).toBe("hebrew");

          const withTAndU = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            {
              locale: "en-t-ja-u-ca-coptic-nu-mong",
              outputCalendar: "hebrew",
              numberingSystem: "latn",
              zone: "utc",
            }
          );
          expect(withTAndU.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
          expect(withTAndU.resolvedLocaleOptions().numberingSystem).toBe("latn");

          // -x- private segment containing `-u-nu-latn` must not be mistaken for a Unicode extension
          const withPrivateU = DateTime.fromObject(
            { year: 2024, month: 5, day: 14 },
            {
              locale: "en-x-private-u-nu-latn",
              numberingSystem: "arab",
              zone: "utc",
            }
          );
          expect(withPrivateU.resolvedLocaleOptions().numberingSystem).toBe("arab");
        });
      });

      test("Locale#clone with specifiedLocale === null preserves redefaultToEN and redefaultToSystem behavior", () => {
        withFrozenNow(nowTs, () => {
          const oldDefaultLocale = Settings.defaultLocale;
          try {
            Settings.defaultLocale = null;
            Settings.resetCaches();
            const sysLoc = new Intl.DateTimeFormat().resolvedOptions().locale;

            const loc = Locale.create(null, null, null);
            expect(loc.specifiedLocale).toBeNull();
            expect(loc.locale).toBe(sysLoc);

            const asEN = loc.redefaultToEN();
            expect(asEN.locale).toBe("en-US");
            expect(asEN.specifiedLocale).toBeNull();

            const backToSys = asEN.redefaultToSystem();
            expect(backToSys.locale).toBe(sysLoc);
            expect(backToSys.specifiedLocale).toBeNull();

            // Explicitly specified locale is preserved by redefaultToEN / redefaultToSystem
            const explicit = Locale.create("fr-FR", null, null);
            expect(explicit.redefaultToEN().locale).toBe("fr-FR");
            expect(explicit.redefaultToSystem().locale).toBe("fr-FR");
          } finally {
            Settings.defaultLocale = oldDefaultLocale;
            Settings.resetCaches();
          }
        });
      });
    });
  }
});
