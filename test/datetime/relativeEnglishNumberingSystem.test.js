/* global test expect describe jest */

import { DateTime, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
  const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
  const oldDefaultWeekSettings = Settings.defaultWeekSettings;
  const oldTwoDigitCutoffYear = Settings.twoDigitCutoffYear;
  const oldThrowOnInvalid = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldDefaultZone.type === "system" ? "system" : oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.defaultNumberingSystem = oldDefaultNumberingSystem;
    Settings.defaultOutputCalendar = oldDefaultOutputCalendar;
    Settings.defaultWeekSettings = oldDefaultWeekSettings;
    Settings.twoDigitCutoffYear = oldTwoDigitCutoffYear;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

function withWithoutRTF(fn) {
  const origRTF = Intl.RelativeTimeFormat;
  try {
    Intl.RelativeTimeFormat = undefined;
    Settings.resetCaches();
    fn();
  } finally {
    Intl.RelativeTimeFormat = origRTF;
    Settings.resetCaches();
  }
}

describe("English relative formatting with non-latn numberingSystem and Locale#isEnglish", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("en-US with numberingSystem: arab and en-US-u-nu-arab format toRelative and toRelativeCalendar with Arabic-Indic digits", () => {
        withFrozenSettings(nowTs, () => {
          const base = DateTime.fromMillis(nowTs, { zone: "utc" });
          const targetExplicit = base
            .reconfigure({ locale: "en-US", numberingSystem: "arab" })
            .plus({ days: 2 });
          const targetUnicodeTag = base
            .reconfigure({ locale: "en-US-u-nu-arab" })
            .plus({ days: 2 });
          const targetPlainEnUS = base.reconfigure({ locale: "en-US" }).plus({ days: 2 });

          expect(targetExplicit.toRelative({ base })).toBe("in ٢ days");
          expect(targetExplicit.toRelativeCalendar({ base })).toBe("in ٢ days");

          expect(targetUnicodeTag.toRelative({ base })).toBe("in ٢ days");
          expect(targetUnicodeTag.toRelativeCalendar({ base })).toBe("in ٢ days");

          expect(targetPlainEnUS.toRelative({ base, numberingSystem: "arab" })).toBe("in ٢ days");
          expect(targetPlainEnUS.toRelativeCalendar({ base, numberingSystem: "arab" })).toBe(
            "in ٢ days"
          );

          // Exercise frozen DateTime.now() as implicit base
          const nowExplicit = DateTime.now()
            .reconfigure({ locale: "en-US", numberingSystem: "arab" })
            .plus({ days: 2 });
          const nowUnicodeTag = DateTime.now()
            .reconfigure({ locale: "en-US-u-nu-arab" })
            .plus({ days: 2 });

          expect(nowExplicit.toRelative()).toBe("in ٢ days");
          expect(nowExplicit.toRelativeCalendar()).toBe("in ٢ days");
          expect(nowUnicodeTag.toRelative()).toBe("in ٢ days");
          expect(nowUnicodeTag.toRelativeCalendar()).toBe("in ٢ days");

          // Settings.defaultNumberingSystem should also bypass the Latin-only English fast path
          Settings.defaultNumberingSystem = "arab";
          Settings.resetCaches();
          const fromDefaultNs = DateTime.fromMillis(nowTs, {
            zone: "utc",
            locale: "en-US",
          }).plus({ days: 2 });
          expect(fromDefaultNs.toRelative({ base })).toBe("in ٢ days");
          expect(fromDefaultNs.toRelativeCalendar({ base })).toBe("in ٢ days");
        });
      });

      test("en-US with numberingSystem: beng formats with Bengali digits", () => {
        withFrozenSettings(nowTs, () => {
          const base = DateTime.fromMillis(nowTs, { zone: "utc" });
          const targetExplicit = base
            .reconfigure({ locale: "en-US", numberingSystem: "beng" })
            .plus({ days: 2 });
          const targetUnicodeTag = base
            .reconfigure({ locale: "en-US-u-nu-beng" })
            .plus({ days: 2 });

          expect(targetExplicit.toRelative({ base })).toBe("in ২ days");
          expect(targetExplicit.toRelativeCalendar({ base })).toBe("in ২ days");
          expect(targetUnicodeTag.toRelative({ base })).toBe("in ২ days");
          expect(targetUnicodeTag.toRelativeCalendar({ base })).toBe("in ২ days");
        });
      });

      test("en-US default and numberingSystem: latn keep Latin digits", () => {
        withFrozenSettings(nowTs, () => {
          const base = DateTime.fromMillis(nowTs, { zone: "utc" });
          const targetDefault = base.reconfigure({ locale: "en-US" }).plus({ days: 2 });
          const targetLatn = base
            .reconfigure({ locale: "en-US", numberingSystem: "latn" })
            .plus({ days: 2 });
          const targetEn = base.reconfigure({ locale: "en" }).plus({ days: 2 });

          expect(targetDefault.toRelative({ base })).toBe("in 2 days");
          expect(targetDefault.toRelativeCalendar({ base })).toBe("in 2 days");
          expect(targetLatn.toRelative({ base })).toBe("in 2 days");
          expect(targetLatn.toRelativeCalendar({ base })).toBe("in 2 days");
          expect(targetEn.toRelative({ base })).toBe("in 2 days");
          expect(targetEn.toRelativeCalendar({ base })).toBe("in 2 days");
        });
      });

      test("Locale#relFormatter directly honors opts.numberingSystem and matches Locale#clone", () => {
        withFrozenSettings(nowTs, () => {
          expect(
            Locale.create("en-US").relFormatter({ numberingSystem: "arab" }).format(2, "days")
          ).toBe("in ٢ days");
          expect(
            Locale.create("en-US").relFormatter({ numberingSystem: "beng" }).format(2, "days")
          ).toBe("in ২ days");
          expect(
            Locale.create("en-US").relFormatter({ numberingSystem: "latn" }).format(2, "days")
          ).toBe("in 2 days");
          expect(Locale.create("en-US").relFormatter().format(2, "days")).toBe("in 2 days");
          expect(Locale.create("en-US").relFormatter({}).format(2, "days")).toBe("in 2 days");

          // Explicit arab locale overridden with latn / LATN must match clone({ numberingSystem })
          const arabLocale = Locale.create("en-US", "arab");
          const narrowOverrideLatn = arabLocale
            .relFormatter({ numberingSystem: "latn", style: "narrow" })
            .format(2, "days");
          const narrowClonedLatn = arabLocale
            .clone({ numberingSystem: "latn" })
            .relFormatter({ style: "narrow" })
            .format(2, "days");
          expect(narrowOverrideLatn).toBe("in 2 days");
          expect(narrowClonedLatn).toBe("in 2 days");
          expect(narrowOverrideLatn).toBe(narrowClonedLatn);

          // opts = {} parity
          expect(arabLocale.relFormatter({}).format(2, "days")).toBe("in ٢ days");
          expect(arabLocale.clone({}).relFormatter({}).format(2, "days")).toBe("in ٢ days");
          expect(arabLocale.relFormatter({ numberingSystem: "latn" }).format(2, "days")).toBe(
            "in 2 days"
          );
          expect(
            arabLocale.clone({ numberingSystem: "latn" }).relFormatter({}).format(2, "days")
          ).toBe("in 2 days");

          // Case-insensitive "LATN" parity
          const narrowOverrideUpperLatn = arabLocale
            .relFormatter({ numberingSystem: "LATN", style: "narrow" })
            .format(2, "days");
          const narrowClonedUpperLatn = arabLocale
            .clone({ numberingSystem: "LATN" })
            .relFormatter({ style: "narrow" })
            .format(2, "days");
          expect(narrowOverrideUpperLatn).toBe("in 2 days");
          expect(narrowClonedUpperLatn).toBe("in 2 days");
          expect(narrowOverrideUpperLatn).toBe(narrowClonedUpperLatn);
          expect(
            Locale.create("en-US", "LATN").relFormatter({ style: "narrow" }).format(2, "days")
          ).toBe("in 2 days");
          expect(Locale.create("en-US", "LATN").relFormatter({}).format(2, "days")).toBe(
            "in 2 days"
          );

          // en-US-u-nu-arab overridden with "latn" / "LATN" / "beng" matches clone()
          const unicodeArabLocale = Locale.create("en-US-u-nu-arab");
          const unicodeOverrideLatn = unicodeArabLocale
            .relFormatter({ numberingSystem: "latn", style: "narrow" })
            .format(2, "days");
          const unicodeClonedLatn = unicodeArabLocale
            .clone({ numberingSystem: "latn" })
            .relFormatter({ style: "narrow" })
            .format(2, "days");
          expect(unicodeOverrideLatn).toBe("in 2 days");
          expect(unicodeClonedLatn).toBe("in 2 days");
          expect(unicodeOverrideLatn).toBe(unicodeClonedLatn);
          expect(
            unicodeArabLocale
              .relFormatter({ numberingSystem: "LATN", style: "narrow" })
              .format(2, "days")
          ).toBe("in 2 days");
          expect(
            unicodeArabLocale
              .clone({ numberingSystem: "LATN" })
              .relFormatter({ style: "narrow" })
              .format(2, "days")
          ).toBe("in 2 days");
          expect(
            unicodeArabLocale.relFormatter({ numberingSystem: "latn" }).format(2, "days")
          ).toBe(
            unicodeArabLocale.clone({ numberingSystem: "latn" }).relFormatter({}).format(2, "days")
          );

          const unicodeOverrideBeng = unicodeArabLocale
            .relFormatter({ numberingSystem: "beng" })
            .format(2, "days");
          const unicodeClonedBeng = unicodeArabLocale
            .clone({ numberingSystem: "beng" })
            .relFormatter({})
            .format(2, "days");
          expect(unicodeOverrideBeng).toBe("in ২ days");
          expect(unicodeClonedBeng).toBe("in ২ days");
          expect(unicodeOverrideBeng).toBe(unicodeClonedBeng);

          const unicodeOverrideBengNarrow = unicodeArabLocale
            .relFormatter({ numberingSystem: "beng", style: "narrow" })
            .format(2, "days");
          const unicodeClonedBengNarrow = unicodeArabLocale
            .clone({ numberingSystem: "beng" })
            .relFormatter({ style: "narrow" })
            .format(2, "days");
          expect(unicodeOverrideBengNarrow).toBe(unicodeClonedBengNarrow);
          expect(unicodeOverrideBengNarrow).toContain("২");
        });
      });

      test("Locale#isEnglish matches en/en-US and -u- extensions without matching fr, en-GB, or en-AU", () => {
        withFrozenSettings(nowTs, () => {
          expect(Locale.create("fr").isEnglish()).toBe(false);
          expect(Locale.create("en-GB").isEnglish()).toBe(false);
          expect(Locale.create("en-AU").isEnglish()).toBe(false);
          expect(Locale.create("en-US").isEnglish()).toBe(true);
          expect(Locale.create("en-us").isEnglish()).toBe(true);
          expect(Locale.create("en").isEnglish()).toBe(true);
          expect(Locale.create("EN").isEnglish()).toBe(true);
          expect(Locale.create("en-US-u-ca-gregory").isEnglish()).toBe(true);
          expect(Locale.create("en-US-u-nu-arab").isEnglish()).toBe(true);
          expect(Locale.create("en-u-ca-gregory").isEnglish()).toBe(true);
        });
      });

      test("en and en-US fast paths make zero Intl.DateTimeFormat and Intl.RelativeTimeFormat calls", () => {
        withFrozenSettings(nowTs, () => {
          const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");
          const rtfSpy = jest.spyOn(Intl, "RelativeTimeFormat");
          try {
            const locEn = Locale.create("en");
            const locEnUpper = Locale.create("EN");
            const locEnUS = Locale.create("en-US");
            const locEnUSLower = Locale.create("en-us");
            const locEnUSLatn = Locale.create("en-US", "latn");
            const locEnUSUpperLatn = Locale.create("en-US", "LATN");
            const locEnUSArab = Locale.create("en-US", "arab");

            expect(locEn.isEnglish()).toBe(true);
            expect(locEnUpper.isEnglish()).toBe(true);
            expect(locEnUS.isEnglish()).toBe(true);
            expect(locEnUSLower.isEnglish()).toBe(true);
            expect(locEnUSLatn.isEnglish()).toBe(true);
            expect(locEnUSUpperLatn.isEnglish()).toBe(true);
            expect(locEnUSArab.isEnglish()).toBe(true);

            expect(locEn.relFormatter().format(2, "days")).toBe("in 2 days");
            expect(locEn.relFormatter({}).format(2, "days")).toBe("in 2 days");
            expect(locEnUS.relFormatter().format(2, "days")).toBe("in 2 days");
            expect(locEnUS.relFormatter({ style: "narrow" }).format(2, "days")).toBe("in 2 days");
            expect(locEnUSLatn.relFormatter({ style: "narrow" }).format(2, "days")).toBe(
              "in 2 days"
            );
            expect(locEnUSUpperLatn.relFormatter({ style: "narrow" }).format(2, "days")).toBe(
              "in 2 days"
            );
            expect(
              locEnUSArab
                .relFormatter({ numberingSystem: "latn", style: "narrow" })
                .format(2, "days")
            ).toBe("in 2 days");

            expect(dtfSpy).not.toHaveBeenCalled();
            expect(rtfSpy).not.toHaveBeenCalled();

            // End-to-end DateTime relative formatting with explicit defaultLocale also avoids Intl calls
            Settings.defaultLocale = "en-US";
            const base = DateTime.fromMillis(nowTs, { zone: "utc", locale: "en-US" });
            const targetEn = DateTime.fromMillis(nowTs + 2 * 86400000, {
              zone: "utc",
              locale: "en",
            });
            const targetEnUS = DateTime.fromMillis(nowTs + 2 * 86400000, {
              zone: "utc",
              locale: "en-US",
            });
            expect(targetEn.toRelative({ base })).toBe("in 2 days");
            expect(targetEnUS.toRelative({ base })).toBe("in 2 days");
            expect(targetEnUS.toRelativeCalendar({ base })).toBe("in 2 days");

            expect(dtfSpy).not.toHaveBeenCalled();
            expect(rtfSpy).not.toHaveBeenCalled();
          } finally {
            dtfSpy.mockRestore();
            rtfSpy.mockRestore();
          }
        });
      });

      test("unknown valid numberingSystem subtags fall back safely while syntactically invalid subtags throw RangeError without poisoning cache", () => {
        withFrozenSettings(nowTs, () => {
          const base = DateTime.fromMillis(nowTs, { zone: "utc" });
          const targetPlainEnUS = base.reconfigure({ locale: "en-US" }).plus({ days: 2 });

          // Unknown but syntactically valid BCP 47 numberingSystem subtags safely fall back to Latin digits
          for (const unknownNs of ["bogus", "roman"]) {
            expect(Locale.create("en-US", unknownNs).relFormatter().format(2, "days")).toBe(
              "in 2 days"
            );
            expect(
              Locale.create("en-US").relFormatter({ numberingSystem: unknownNs }).format(2, "days")
            ).toBe("in 2 days");
            expect(
              base
                .reconfigure({ locale: "en-US", numberingSystem: unknownNs })
                .plus({ days: 2 })
                .toRelative({ base })
            ).toBe("in 2 days");
            expect(
              base
                .reconfigure({ locale: "en-US", numberingSystem: unknownNs })
                .plus({ days: 2 })
                .toRelativeCalendar({ base })
            ).toBe("in 2 days");
            expect(targetPlainEnUS.toRelative({ base, numberingSystem: unknownNs })).toBe(
              "in 2 days"
            );
          }

          // Syntactically invalid subtag throws RangeError and does not poison the RTF cache
          expect(() => Locale.create("en-US", "invalid_ns").relFormatter()).toThrow(RangeError);
          expect(() =>
            Locale.create("en-US").relFormatter({ numberingSystem: "invalid_ns" })
          ).toThrow(RangeError);
          expect(() => targetPlainEnUS.toRelative({ base, numberingSystem: "invalid_ns" })).toThrow(
            RangeError
          );
          expect(() =>
            base
              .reconfigure({ locale: "en-US", numberingSystem: "invalid_ns" })
              .plus({ days: 2 })
              .toRelative({ base })
          ).toThrow(RangeError);

          // Repeated invalid call still throws RangeError (nothing bogus cached)
          expect(() => Locale.create("en-US", "invalid_ns").relFormatter()).toThrow(RangeError);

          // Subsequent valid arab calls continue to return Arabic-Indic digits
          expect(Locale.create("en-US", "arab").relFormatter().format(2, "days")).toBe("in ٢ days");
          expect(
            Locale.create("en-US").relFormatter({ numberingSystem: "arab" }).format(2, "days")
          ).toBe("in ٢ days");
          expect(targetPlainEnUS.toRelative({ base, numberingSystem: "arab" })).toBe("in ٢ days");
          expect(targetPlainEnUS.toRelativeCalendar({ base, numberingSystem: "arab" })).toBe(
            "in ٢ days"
          );
        });
      });

      test("degrades gracefully to English fallback without Intl.RelativeTimeFormat", () => {
        withFrozenSettings(nowTs, () => {
          withWithoutRTF(() => {
            const base = DateTime.fromMillis(nowTs, { zone: "utc" });
            const targetArab = base
              .reconfigure({ locale: "en-US", numberingSystem: "arab" })
              .plus({ days: 2 });
            const targetUnicodeArab = base
              .reconfigure({ locale: "en-US-u-nu-arab" })
              .plus({ days: 2 });
            const targetEnUS = base.reconfigure({ locale: "en-US" }).plus({ days: 2 });
            const targetEnGB = base.reconfigure({ locale: "en-GB" }).plus({ days: 2 });
            const targetInvalidNs = base
              .reconfigure({ locale: "en-US", numberingSystem: "invalid_ns" })
              .plus({ days: 2 });

            expect(targetArab.toRelative({ base })).toBe("in 2 days");
            expect(targetArab.toRelativeCalendar({ base })).toBe("in 2 days");
            expect(targetUnicodeArab.toRelative({ base })).toBe("in 2 days");
            expect(targetUnicodeArab.toRelativeCalendar({ base })).toBe("in 2 days");
            expect(targetEnUS.toRelative({ base })).toBe("in 2 days");
            expect(targetEnUS.toRelativeCalendar({ base })).toBe("in 2 days");
            expect(targetEnGB.toRelative({ base })).toBe("in 2 days");
            expect(
              Locale.create("en-US").relFormatter({ numberingSystem: "arab" }).format(2, "days")
            ).toBe("in 2 days");

            // Unknown and syntactically invalid numberingSystem subtags do not crash under withoutRTF
            expect(Locale.create("en-US", "bogus").relFormatter().format(2, "days")).toBe(
              "in 2 days"
            );
            expect(Locale.create("en-US", "roman").relFormatter().format(2, "days")).toBe(
              "in 2 days"
            );
            expect(Locale.create("en-US", "invalid_ns").relFormatter().format(2, "days")).toBe(
              "in 2 days"
            );
            expect(
              Locale.create("en-US")
                .relFormatter({ numberingSystem: "invalid_ns" })
                .format(2, "days")
            ).toBe("in 2 days");
            expect(targetInvalidNs.toRelative({ base })).toBe("in 2 days");
            expect(targetInvalidNs.toRelativeCalendar({ base })).toBe("in 2 days");
            expect(targetEnUS.toRelative({ base, numberingSystem: "invalid_ns" })).toBe(
              "in 2 days"
            );
            expect(targetEnUS.toRelativeCalendar({ base, numberingSystem: "invalid_ns" })).toBe(
              "in 2 days"
            );
          });
        });
      });
    });
  }
});
