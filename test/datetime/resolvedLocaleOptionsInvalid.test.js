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
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("DateTime#resolvedLocaleOptions on invalid DateTimes", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("returns {} and never throws for explicit, organic, and invalid-zone invalid DateTimes", () => {
        withFrozenSettings(nowTs, () => {
          const invalids = [
            DateTime.invalid("because"),
            DateTime.utc(2014, 13, 33),
            DateTime.fromISO("not-a-date"),
            DateTime.fromObject(
              { year: 2024, month: 13 },
              { locale: "fr", outputCalendar: "hebrew", numberingSystem: "arab" }
            ),
            DateTime.fromMillis(0, { zone: "America/Lasers" }),
            DateTime.fromSeconds(0, { zone: "America/Lasers" }),
            DateTime.fromJSDate(new Date(0), { zone: "America/Lasers" }),
            DateTime.now().setZone("America/Lasers"),
            DateTime.fromISO("2024-01-01T00:00:00[America/Lasers]", { setZone: true }),
            DateTime.fromMillis(NaN),
            DateTime.fromMillis(9e15),
            DateTime.utc(2024, 1, 1).set({ year: 9999999 }),
          ];

          for (const dt of invalids) {
            expect(dt.isValid).toBe(false);
            expect(dt.locale).toBe(null);
            expect(dt.toObject()).toEqual({});

            const resolved = dt.resolvedLocaleOptions();
            expect(resolved).toEqual({});

            const { locale, numberingSystem, outputCalendar } = resolved;
            expect(locale).toBeUndefined();
            expect(numberingSystem).toBeUndefined();
            expect(outputCalendar).toBeUndefined();

            // Even with override opts (including bad timeZone), invalid DateTime short-circuits cleanly
            expect(
              dt.resolvedLocaleOptions({
                locale: "fr",
                numberingSystem: "arab",
                outputCalendar: "hebrew",
              })
            ).toEqual({});
            expect(dt.resolvedLocaleOptions({ timeZone: "Invalid/Zone" })).toEqual({});
          }
        });
      });

      test("preserves normal resolvedLocaleOptions behavior for valid DateTimes", () => {
        withFrozenSettings(nowTs, () => {
          const valid = DateTime.utc(2024, 5, 15).reconfigure({
            locale: "be",
            numberingSystem: "mong",
            outputCalendar: "coptic",
          });
          expect(valid.resolvedLocaleOptions()).toEqual({
            locale: "be-u-ca-coptic-nu-mong",
            numberingSystem: "mong",
            outputCalendar: "coptic",
          });

          const overridden = DateTime.utc(2024, 5, 15).resolvedLocaleOptions({
            locale: "fr-FR",
            numberingSystem: "latn",
            outputCalendar: "gregory",
          });
          expect(overridden.locale).toMatch(/^fr-FR/);
          expect(overridden.numberingSystem).toBe("latn");
          expect(overridden.outputCalendar).toBe("gregory");
        });
      });
    });
  }
});
