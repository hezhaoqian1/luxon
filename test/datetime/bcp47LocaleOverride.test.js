/* global test expect describe */

import { DateTime, Duration, Info, Interval, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withSettings(ts, overrides, fn) {
  const saved = {
    now: Settings.now,
    defaultLocale: Settings.defaultLocale,
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultWeekSettings: Settings.defaultWeekSettings,
  };
  try {
    Settings.now = () => ts;
    if ("defaultLocale" in overrides) Settings.defaultLocale = overrides.defaultLocale;
    if ("defaultNumberingSystem" in overrides) {
      Settings.defaultNumberingSystem = overrides.defaultNumberingSystem;
    }
    if ("defaultOutputCalendar" in overrides) {
      Settings.defaultOutputCalendar = overrides.defaultOutputCalendar;
    }
    if ("defaultWeekSettings" in overrides) {
      Settings.defaultWeekSettings = overrides.defaultWeekSettings;
    }
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.defaultWeekSettings = saved.defaultWeekSettings;
    Settings.resetCaches();
  }
}

describe("BCP-47 -u-ca-/-u-nu- overrides in Locale#clone and Locale.create", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Locale#clone: setLocale / toLocaleString / toFormat honor -u-ca- over receiver's explicit outputCalendar", () => {
        withSettings(nowTs, {}, () => {
          const expectedEnHebrew = new Intl.DateTimeFormat("en-US-u-ca-hebrew", {
            ...DateTime.DATE_FULL,
            timeZone: "UTC",
          }).format(new Date(Date.UTC(2024, 4, 15, 12, 0, 0)));
          const expectedFaPersian = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
            ...DateTime.DATE_FULL,
            timeZone: "UTC",
          }).format(new Date(Date.UTC(2024, 4, 15, 12, 0, 0)));

          // Receiver with explicit outputCalendar option
          const dtOptCal = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "en-US",
            outputCalendar: "persian",
          });
          const switchedFromOpt = dtOptCal.setLocale("en-US-u-ca-hebrew");
          expect(switchedFromOpt.locale).toBe("en-US-u-ca-hebrew");
          expect(switchedFromOpt.outputCalendar).toBe("hebrew");
          expect(switchedFromOpt.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
          expect(switchedFromOpt.toLocaleString(DateTime.DATE_FULL)).toBe(expectedEnHebrew);

          // Receiver with -u-ca- tag in its own locale
          const dtTagCal = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "fa-IR-u-ca-persian",
          });
          const switchedFromTag = dtTagCal.setLocale("en-US-u-ca-hebrew");
          expect(switchedFromTag.locale).toBe("en-US-u-ca-hebrew");
          expect(switchedFromTag.outputCalendar).toBe("hebrew");
          expect(switchedFromTag.numberingSystem).toBe("latn");
          expect(switchedFromTag.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
          expect(switchedFromTag.resolvedLocaleOptions().numberingSystem).toBe("latn");
          expect(switchedFromTag.toLocaleString(DateTime.DATE_FULL)).toBe(expectedEnHebrew);
          expect(switchedFromTag.toFormat("yyyy")).toBe("5784");

          // Follow-up plain setLocale("de-DE") preserves explicit -u-ca-hebrew without leaking implicit latn
          const chainedDe = switchedFromTag.setLocale("de-DE");
          expect(chainedDe.locale).toBe("de-DE");
          expect(chainedDe.outputCalendar).toBe("hebrew");
          expect(chainedDe.numberingSystem).toBeNull();
          expect(chainedDe.resolvedLocaleOptions().outputCalendar).toBe("hebrew");

          // Per-call toLocaleString / toLocaleParts / resolvedLocaleOptions / toFormat override
          const dtHebrew = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "en-US",
            outputCalendar: "hebrew",
          });
          expect(
            dtHebrew.toLocaleString(DateTime.DATE_FULL, { locale: "fa-IR-u-ca-persian" })
          ).toBe(expectedFaPersian);
          expect(
            dtHebrew.resolvedLocaleOptions({ locale: "fa-IR-u-ca-persian" }).outputCalendar
          ).toBe("persian");
          expect(
            dtHebrew
              .toLocaleParts({ year: "numeric", locale: "fa-IR-u-ca-persian" })
              .find((p) => p.type === "year").value
          ).toBe("۱۴۰۳");
          expect(dtHebrew.toFormat("yyyy", { locale: "en-US-u-ca-persian" })).toBe("1403");
        });
      });

      test("Locale#clone: setLocale / toRelative / toRelativeCalendar honor -u-nu- over receiver's explicit numberingSystem", () => {
        withSettings(nowTs, {}, () => {
          const dtOptNu = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "ar-EG",
            numberingSystem: "arab",
          });
          const switchedOptNu = dtOptNu.setLocale("en-US-u-nu-latn");
          expect(switchedOptNu.locale).toBe("en-US-u-nu-latn");
          expect(switchedOptNu.numberingSystem).toBe("latn");
          expect(switchedOptNu.resolvedLocaleOptions().numberingSystem).toBe("latn");
          expect(switchedOptNu.toFormat("yyyy-MM-dd")).toBe("2024-05-15");

          const dtTagNu = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "ar-EG-u-nu-arab",
          });
          const switchedTagNu = dtTagNu.setLocale("en-US-u-nu-latn");
          expect(switchedTagNu.numberingSystem).toBe("latn");
          expect(switchedTagNu.resolvedLocaleOptions().numberingSystem).toBe("latn");
          expect(switchedTagNu.toFormat("yyyy-MM-dd")).toBe("2024-05-15");

          // toRelative / toRelativeCalendar with -u-nu-latn overriding explicit arab
          const baseArab = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "ar-EG",
            numberingSystem: "arab",
          });
          const targetArab = DateTime.utc(2024, 5, 18, 12, 0, 0, {
            locale: "ar-EG",
            numberingSystem: "arab",
          });
          expect(targetArab.toRelative({ base: baseArab, locale: "en-US-u-nu-latn" })).toBe(
            "in 3 days"
          );
          expect(targetArab.toRelativeCalendar({ base: baseArab, locale: "en-US-u-nu-latn" })).toBe(
            "in 3 days"
          );

          // Reverse direction: -u-nu-arab overriding explicit latn
          const baseLatn = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "en-US",
            numberingSystem: "latn",
          });
          const targetLatn = DateTime.utc(2024, 5, 18, 12, 0, 0, {
            locale: "en-US",
            numberingSystem: "latn",
          });
          expect(targetLatn.toRelative({ base: baseLatn, locale: "en-US-u-nu-arab" })).toBe(
            new Intl.RelativeTimeFormat("en-US-u-nu-arab", { numeric: "always" }).format(3, "days")
          );
        });
      });

      test("Locale#clone: Duration#reconfigure and Interval#toLocaleString honor -u-nu- and -u-ca-", () => {
        withSettings(nowTs, {}, () => {
          // Duration#reconfigure with explicit numberingSystem option
          const durOpt = Duration.fromObject(
            { hours: 3, minutes: 15 },
            { locale: "ar-EG", numberingSystem: "arab" }
          );
          const durOptLatn = durOpt.reconfigure({ locale: "en-US-u-nu-latn" });
          expect(durOptLatn.locale).toBe("en-US-u-nu-latn");
          expect(durOptLatn.numberingSystem).toBe("latn");
          expect(durOptLatn.toHuman()).toBe("3 hours, 15 minutes");

          // Duration#reconfigure with -u-nu- tag on receiver
          const durTag = Duration.fromObject(
            { hours: 3, minutes: 15 },
            { locale: "ar-EG-u-nu-arab" }
          );
          const durTagLatn = durTag.reconfigure({ locale: "en-US-u-nu-latn" });
          expect(durTagLatn.numberingSystem).toBe("latn");
          expect(durTagLatn.toHuman()).toBe("3 hours, 15 minutes");

          // Interval#toLocaleString with -u-ca- overriding receiver's explicit outputCalendar
          const s = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "fa-IR-u-ca-persian",
          });
          const e = DateTime.utc(2024, 5, 20, 12, 0, 0, {
            locale: "fa-IR-u-ca-persian",
          });
          const interval = Interval.fromDateTimes(s, e);
          const expectedRange = new Intl.DateTimeFormat("en-US-u-ca-hebrew", {
            ...DateTime.DATE_FULL,
            timeZone: "UTC",
          }).formatRange(
            new Date(Date.UTC(2024, 4, 15, 12, 0, 0)),
            new Date(Date.UTC(2024, 4, 20, 12, 0, 0))
          );
          expect(interval.toLocaleString(DateTime.DATE_FULL, { locale: "en-US-u-ca-hebrew" })).toBe(
            expectedRange
          );
        });
      });

      test("Locale#clone: partial -u-ca- or -u-nu- overrides only that dimension while preserving the other explicit setting and explicit option precedence", () => {
        withSettings(nowTs, {}, () => {
          const dt = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "fr",
            numberingSystem: "beng",
            outputCalendar: "coptic",
          });

          // Plain locale preserves both explicit settings (reconfigure.test.js:17-22)
          const plainIt = dt.reconfigure({ locale: "it" });
          expect(plainIt.locale).toBe("it");
          expect(plainIt.numberingSystem).toBe("beng");
          expect(plainIt.outputCalendar).toBe("coptic");

          // -u-ca- only overrides calendar, preserves explicit numberingSystem
          const onlyCa = dt.setLocale("en-US-u-ca-hebrew");
          expect(onlyCa.outputCalendar).toBe("hebrew");
          expect(onlyCa.numberingSystem).toBe("beng");
          expect(onlyCa.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
          expect(onlyCa.resolvedLocaleOptions().numberingSystem).toBe("beng");

          // -u-nu- only overrides numberingSystem, preserves explicit outputCalendar
          const onlyNu = dt.setLocale("en-US-u-nu-latn");
          expect(onlyNu.numberingSystem).toBe("latn");
          expect(onlyNu.outputCalendar).toBe("coptic");
          expect(onlyNu.resolvedLocaleOptions().numberingSystem).toBe("latn");
          expect(onlyNu.resolvedLocaleOptions().outputCalendar).toBe("coptic");

          // Explicit outputCalendar / numberingSystem option still beats alts.locale -u-ca-/-u-nu-
          const explicitWins = dt.reconfigure({
            locale: "fa-IR-u-ca-persian-nu-latn",
            outputCalendar: "hebrew",
            numberingSystem: "thai",
          });
          expect(explicitWins.locale).toBe("fa-IR-u-ca-persian-nu-latn");
          expect(explicitWins.outputCalendar).toBe("hebrew");
          expect(explicitWins.numberingSystem).toBe("thai");
          expect(explicitWins.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
          expect(explicitWins.resolvedLocaleOptions().numberingSystem).toBe("thai");

          // Reconfiguring only numberingSystem (no alts.locale) on a receiver whose locale had -u-ca-
          // must preserve receiver's overridden outputCalendar
          const keepOverriddenCal = explicitWins.reconfigure({ numberingSystem: "latn" });
          expect(keepOverriddenCal.outputCalendar).toBe("hebrew");
          expect(keepOverriddenCal.numberingSystem).toBe("latn");
          expect(keepOverriddenCal.resolvedLocaleOptions().outputCalendar).toBe("hebrew");

          // Uppercase -U-CA-/-NU- and multi-subtag islamic-civil
          const upperMulti = dt.setLocale("en-US-U-CA-ISLAMIC-CIVIL-NU-LATN");
          expect(upperMulti.outputCalendar).toBe("islamic-civil");
          expect(upperMulti.numberingSystem).toBe("latn");
          expect(upperMulti.resolvedLocaleOptions().outputCalendar).toBe("islamic-civil");
          expect(upperMulti.resolvedLocaleOptions().numberingSystem).toBe("latn");
        });
      });

      test("Locale.create: call-site locale -u-ca-/-u-nu- overrides Settings.defaultOutputCalendar and Settings.defaultNumberingSystem", () => {
        withSettings(
          nowTs,
          {
            defaultLocale: null,
            defaultOutputCalendar: "hebrew",
            defaultNumberingSystem: "arab",
          },
          () => {
            const expectedFa = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
              ...DateTime.DATE_FULL,
              timeZone: "UTC",
            }).format(new Date(Date.UTC(2024, 4, 15, 12, 0, 0)));

            // Call-site -u-ca-persian-nu-latn overrides both global Settings defaults
            const dt = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "fa-IR-u-ca-persian-nu-latn",
            });
            expect(dt.locale).toBe("fa-IR-u-ca-persian-nu-latn");
            expect(dt.outputCalendar).toBe("persian");
            expect(dt.numberingSystem).toBe("latn");
            expect(dt.resolvedLocaleOptions().outputCalendar).toBe("persian");
            expect(dt.resolvedLocaleOptions().numberingSystem).toBe("latn");
            expect(dt.toLocaleString(DateTime.DATE_FULL)).toBe(expectedFa);

            // Partial -u-ca- overrides only defaultOutputCalendar; defaultNumberingSystem still applies
            const dtOnlyCa = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "fa-IR-u-ca-persian",
            });
            expect(dtOnlyCa.outputCalendar).toBe("persian");
            expect(dtOnlyCa.numberingSystem).toBe("arab");
            expect(dtOnlyCa.resolvedLocaleOptions().outputCalendar).toBe("persian");
            expect(dtOnlyCa.resolvedLocaleOptions().numberingSystem).toBe("arab");

            // Partial -u-nu- overrides only defaultNumberingSystem; defaultOutputCalendar still applies
            const dtOnlyNu = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "en-US-u-nu-latn",
            });
            expect(dtOnlyNu.outputCalendar).toBe("hebrew");
            expect(dtOnlyNu.numberingSystem).toBe("latn");
            expect(dtOnlyNu.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
            expect(dtOnlyNu.resolvedLocaleOptions().numberingSystem).toBe("latn");

            // Explicit call-site option still overrides call-site -u-ca-/-u-nu- and Settings defaults
            const dtExplicit = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "fa-IR-u-ca-persian-nu-latn",
              outputCalendar: "coptic",
              numberingSystem: "beng",
            });
            expect(dtExplicit.outputCalendar).toBe("coptic");
            expect(dtExplicit.numberingSystem).toBe("beng");
            expect(dtExplicit.resolvedLocaleOptions().outputCalendar).toBe("coptic");
            expect(dtExplicit.resolvedLocaleOptions().numberingSystem).toBe("beng");

            // Duration.fromObject and Info.months also flow through Locale.create
            const dur = Duration.fromObject({ hours: 3 }, { locale: "en-US-u-nu-latn" });
            expect(dur.numberingSystem).toBe("latn");
            expect(dur.toHuman()).toBe("3 hours");

            const numericMonthsUnderDefaultArab = Info.months("numeric", {
              locale: "en-US-u-nu-latn",
            });
            expect(numericMonthsUnderDefaultArab[0]).toBe("1");

            const parsedLatn = DateTime.fromFormat("2024-05-15", "yyyy-MM-dd", {
              locale: "ar-EG-u-nu-latn",
              zone: "UTC",
            });
            expect(parsedLatn.isValid).toBe(true);
            expect(parsedLatn.toISODate()).toBe("2024-05-15");

            // Uppercase -U-CA-/-NU- in Locale.create
            const dtUpper = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "en-US-U-CA-ISLAMIC-CIVIL-NU-LATN",
            });
            expect(dtUpper.outputCalendar).toBe("islamic-civil");
            expect(dtUpper.numberingSystem).toBe("latn");
            expect(dtUpper.resolvedLocaleOptions().outputCalendar).toBe("islamic-civil");
            expect(dtUpper.resolvedLocaleOptions().numberingSystem).toBe("latn");
          }
        );
      });

      test("Locale.create: Settings.defaultOutputCalendar/defaultNumberingSystem precedence with Settings.defaultLocale", () => {
        withSettings(
          nowTs,
          {
            defaultLocale: "fa-IR-u-ca-persian-nu-latn",
            defaultOutputCalendar: "hebrew",
            defaultNumberingSystem: "arab",
          },
          () => {
            // When locale is omitted, specific Settings.defaultOutputCalendar / defaultNumberingSystem
            // override Settings.defaultLocale's -u-ca-/-u-nu- consistently (mirroring opts.outputCalendar > opts.locale)
            const dtDefault = DateTime.utc(2024, 5, 15, 12, 0, 0);
            expect(dtDefault.locale).toBe("fa-IR-u-ca-persian-nu-latn");
            expect(dtDefault.outputCalendar).toBe("hebrew");
            expect(dtDefault.numberingSystem).toBe("arab");
            expect(dtDefault.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
            expect(dtDefault.resolvedLocaleOptions().numberingSystem).toBe("arab");

            // When call-site passes explicit locale with -u-ca-/-u-nu-, call-site wins over all Settings.default*
            const dtCallSite = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "en-US-u-ca-buddhist-nu-thai",
            });
            expect(dtCallSite.outputCalendar).toBe("buddhist");
            expect(dtCallSite.numberingSystem).toBe("thai");
            expect(dtCallSite.resolvedLocaleOptions().outputCalendar).toBe("buddhist");
            expect(dtCallSite.resolvedLocaleOptions().numberingSystem).toBe("thai");
          }
        );

        // When Settings.defaultOutputCalendar / defaultNumberingSystem are null, Settings.defaultLocale's -u- tags apply
        withSettings(
          nowTs,
          {
            defaultLocale: "fa-IR-u-ca-persian-nu-latn",
            defaultOutputCalendar: null,
            defaultNumberingSystem: null,
          },
          () => {
            const dtDefaultOnly = DateTime.utc(2024, 5, 15, 12, 0, 0);
            expect(dtDefaultOnly.outputCalendar).toBe("persian");
            expect(dtDefaultOnly.numberingSystem).toBe("latn");
            expect(dtDefaultOnly.resolvedLocaleOptions().outputCalendar).toBe("persian");
            expect(dtDefaultOnly.resolvedLocaleOptions().numberingSystem).toBe("latn");
          }
        );
      });

      test("Private-use -x-u-ca-/-x-u-nu-, pure x- tags, and region codes (en-CA/en-NU) do not falsely trigger BCP-47 overrides", () => {
        withSettings(
          nowTs,
          {
            defaultLocale: null,
            defaultOutputCalendar: "hebrew",
            defaultNumberingSystem: "arab",
          },
          () => {
            // Locale.create: private-use -x-u-ca-persian-nu-latn must NOT suppress Settings.default*
            const dtPrivCreate = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "en-US-x-u-ca-persian-nu-latn",
            });
            expect(dtPrivCreate.outputCalendar).toBe("hebrew");
            expect(dtPrivCreate.numberingSystem).toBe("arab");
            expect(dtPrivCreate.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
            expect(dtPrivCreate.resolvedLocaleOptions().numberingSystem).toBe("arab");

            // Pure private-use x-u-ca-persian-nu-latn must not throw
            let dtPurePriv;
            expect(() => {
              dtPurePriv = DateTime.utc(2024, 5, 15, 12, 0, 0, {
                locale: "x-u-ca-persian-nu-latn",
              });
            }).not.toThrow();
            expect(dtPurePriv.isValid).toBe(true);
            expect(dtPurePriv.outputCalendar).toBe("hebrew");
            expect(dtPurePriv.numberingSystem).toBe("arab");

            // Region codes en-CA / en-NU must NOT suppress Settings.default*
            const dtCA = DateTime.utc(2024, 5, 15, 12, 0, 0, { locale: "en-CA" });
            expect(dtCA.outputCalendar).toBe("hebrew");
            expect(dtCA.numberingSystem).toBe("arab");
            const dtNU = DateTime.utc(2024, 5, 15, 12, 0, 0, { locale: "en-NU" });
            expect(dtNU.outputCalendar).toBe("hebrew");
            expect(dtNU.numberingSystem).toBe("arab");

            // Real -u- BEFORE -x- DOES override Settings.default*
            const dtUBeforeX = DateTime.utc(2024, 5, 15, 12, 0, 0, {
              locale: "en-US-u-ca-persian-nu-latn-x-private",
            });
            expect(dtUBeforeX.outputCalendar).toBe("persian");
            expect(dtUBeforeX.numberingSystem).toBe("latn");
            expect(dtUBeforeX.resolvedLocaleOptions().outputCalendar).toBe("persian");
            expect(dtUBeforeX.resolvedLocaleOptions().numberingSystem).toBe("latn");
          }
        );

        // Locale#clone: private-use -x-u-ca-/-x-u-nu- must NOT wipe receiver's explicit calendar/numberingSystem
        withSettings(nowTs, {}, () => {
          const dt = DateTime.utc(2024, 5, 15, 12, 0, 0, {
            locale: "fr",
            outputCalendar: "persian",
            numberingSystem: "arab",
          });
          const clonedPriv = dt.setLocale("en-US-x-u-ca-hebrew-nu-latn");
          expect(clonedPriv.outputCalendar).toBe("persian");
          expect(clonedPriv.numberingSystem).toBe("arab");
          expect(clonedPriv.resolvedLocaleOptions().outputCalendar).toBe("persian");
          expect(clonedPriv.resolvedLocaleOptions().numberingSystem).toBe("arab");

          const clonedPurePriv = dt.setLocale("x-u-ca-hebrew-nu-latn");
          expect(clonedPurePriv.isValid).toBe(true);
          expect(clonedPurePriv.outputCalendar).toBe("persian");
          expect(clonedPurePriv.numberingSystem).toBe("arab");
        });
      });

      test("Locale#clone with -u-ca-/-u-nu- preserves post-creation Settings.default* isolation (ee6ca7c)", () => {
        const dt = DateTime.utc(2024, 5, 15, 12, 0, 0, {
          locale: "fa-IR-u-ca-persian",
        });
        const target = DateTime.utc(2024, 5, 18, 12, 0, 0, {
          locale: "ar-EG",
          numberingSystem: "arab",
        });

        withSettings(
          nowTs,
          {
            defaultLocale: "fr-FR",
            defaultOutputCalendar: "coptic",
            defaultNumberingSystem: "beng",
            defaultWeekSettings: { firstDay: 1, minimalDays: 4, weekend: [6, 7] },
          },
          () => {
            const switched = dt.setLocale("en-US-u-ca-hebrew");
            expect(switched.locale).toBe("en-US-u-ca-hebrew");
            expect(switched.outputCalendar).toBe("hebrew");
            expect(switched.numberingSystem).toBe("latn");
            expect(switched.resolvedLocaleOptions().outputCalendar).toBe("hebrew");
            expect(switched.resolvedLocaleOptions().numberingSystem).toBe("latn");

            const expectedEnHebrew = new Intl.DateTimeFormat("en-US-u-ca-hebrew", {
              ...DateTime.DATE_FULL,
              timeZone: "UTC",
            }).format(new Date(Date.UTC(2024, 4, 15, 12, 0, 0)));
            expect(dt.toLocaleString(DateTime.DATE_FULL, { locale: "en-US-u-ca-hebrew" })).toBe(
              expectedEnHebrew
            );

            expect(target.toRelative({ base: dt, locale: "en-US-u-nu-latn" })).toBe("in 3 days");
          }
        );
      });
    });
  }
});
