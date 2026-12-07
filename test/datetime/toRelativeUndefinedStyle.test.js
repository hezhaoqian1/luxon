/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";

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
    Settings.defaultZone = saved.defaultZone.type === "system" ? "system" : saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.throwOnInvalid = saved.throwOnInvalid;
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

describe("PolyRelFormatter preserves default 'long' style when opts.style is undefined", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("DateTime#toRelative treats { style: undefined } identically to omitted style on English and Intl locales", () => {
        withFrozenSettings(nowTs, () => {
          const units = [
            {
              delta: { years: 2 },
              unit: "years",
              expectedEn: "in 2 years",
              expectedEnPast: "2 years ago",
            },
            {
              delta: { months: 6 },
              unit: "quarters",
              expectedEn: "in 2 quarters",
              expectedEnPast: "2 quarters ago",
            },
            {
              delta: { months: 3 },
              unit: "months",
              expectedEn: "in 3 months",
              expectedEnPast: "3 months ago",
            },
            {
              delta: { weeks: 2 },
              unit: "weeks",
              expectedEn: "in 2 weeks",
              expectedEnPast: "2 weeks ago",
            },
            {
              delta: { days: 4 },
              unit: "days",
              expectedEn: "in 4 days",
              expectedEnPast: "4 days ago",
            },
            {
              delta: { hours: 5 },
              unit: "hours",
              expectedEn: "in 5 hours",
              expectedEnPast: "5 hours ago",
            },
            {
              delta: { minutes: 12 },
              unit: "minutes",
              expectedEn: "in 12 minutes",
              expectedEnPast: "12 minutes ago",
            },
            {
              delta: { seconds: 30 },
              unit: "seconds",
              expectedEn: "in 30 seconds",
              expectedEnPast: "30 seconds ago",
            },
          ];

          for (const locale of ["en", "en-US", "en-US-u-nu-latn"]) {
            const base = DateTime.fromMillis(nowTs, { zone: "utc", locale });
            for (const { delta, unit, expectedEn, expectedEnPast } of units) {
              const future = base.plus(delta);
              const past = base.minus(delta);
              expect(future.toRelative({ base, unit, style: undefined })).toBe(expectedEn);
              expect(future.toRelative({ base, unit, style: undefined })).toBe(
                future.toRelative({ base, unit })
              );
              expect(future.toRelative({ base, unit, style: undefined })).toBe(
                future.toRelative({ base, unit, style: "long" })
              );
              expect(past.toRelative({ base, unit, style: undefined })).toBe(expectedEnPast);
              expect(past.toRelative({ base, unit, style: undefined })).toBe(
                past.toRelative({ base, unit })
              );
            }
          }

          // Cross-locale parity with Intl.RelativeTimeFormat locales (including en-GB and non-latn en-US)
          for (const locale of ["en-GB", "en-US-u-nu-arab", "fr-FR", "de-DE", "es-ES"]) {
            const base = DateTime.fromMillis(nowTs, { zone: "utc", locale });
            const target = base.plus({ hours: 5 });
            expect(target.toRelative({ base, style: undefined })).toBe(target.toRelative({ base }));
            expect(target.toRelative({ base, style: undefined, numeric: undefined })).toBe(
              target.toRelative({ base })
            );
          }
        });
      });

      test("DateTime#toRelative wrapper forwarding undefined options preserves defaults and explicit short/narrow styles", () => {
        withFrozenSettings(nowTs, () => {
          const forwardRelative = (dt, base, opts = {}) =>
            dt.toRelative({
              base,
              style: opts.style,
              unit: opts.unit,
              round: opts.round,
              rounding: opts.rounding,
              padding: opts.padding,
              locale: opts.locale,
              numberingSystem: opts.numberingSystem,
            });

          const base = DateTime.fromMillis(nowTs, { zone: "utc", locale: "en-US" });
          const target = base.plus({ hours: 5 });
          expect(forwardRelative(target, base)).toBe("in 5 hours");
          expect(forwardRelative(target, base, { style: "long" })).toBe("in 5 hours");
          expect(forwardRelative(target, base, { style: "short" })).toBe("in 5 hr.");
          expect(forwardRelative(target, base, { style: "narrow" })).toBe("in 5 hr.");
          expect(base.plus({ months: 1 }).toRelative({ base, style: "short" })).toBe("in 1 mo.");
          expect(base.plus({ months: 1 }).toRelative({ base, style: "narrow" })).toBe("in 1 mo.");
          expect(base.plus({ months: 1 }).toRelative({ base, style: undefined })).toBe(
            "in 1 month"
          );
        });
      });

      test("DateTime#toRelativeCalendar treats { style: undefined } identically to omitted style", () => {
        withFrozenSettings(nowTs, () => {
          for (const locale of ["en", "en-US", "en-GB", "fr-FR"]) {
            const base = DateTime.fromMillis(nowTs, { zone: "utc", locale });
            const fiveMonths = base.plus({ months: 5 });
            const oneDay = base.plus({ days: 1 });
            expect(fiveMonths.toRelativeCalendar({ base, unit: "months", style: undefined })).toBe(
              fiveMonths.toRelativeCalendar({ base, unit: "months" })
            );
            expect(oneDay.toRelativeCalendar({ base, style: undefined })).toBe(
              oneDay.toRelativeCalendar({ base })
            );
          }

          const baseEn = DateTime.fromMillis(nowTs, { zone: "utc", locale: "en-US" });
          expect(
            baseEn
              .plus({ months: 5 })
              .toRelativeCalendar({ base: baseEn, unit: "months", style: undefined })
          ).toBe("in 5 months");
          expect(
            baseEn
              .plus({ months: 5 })
              .toRelativeCalendar({ base: baseEn, unit: "months", style: "short" })
          ).toBe("in 5 mo.");
        });
      });

      test("Locale#relFormatter directly preserves default style and numeric when passed undefined", () => {
        withFrozenSettings(nowTs, () => {
          const enUs = Locale.create("en-US");
          const en = Locale.create("en");
          const fr = Locale.create("fr-FR");

          expect(enUs.relFormatter({ style: undefined }).format(5, "hours")).toBe("in 5 hours");
          expect(en.relFormatter({ style: undefined, numeric: undefined }).format(5, "hours")).toBe(
            "in 5 hours"
          );
          expect(
            enUs.relFormatter({ style: undefined, numeric: undefined }).format(1, "days")
          ).toBe("in 1 day");
          expect(enUs.relFormatter({ style: undefined, numeric: "auto" }).format(1, "days")).toBe(
            "tomorrow"
          );
          expect(enUs.relFormatter({ style: "short" }).format(5, "hours")).toBe("in 5 hr.");
          expect(enUs.relFormatter({ style: "narrow" }).format(5, "hours")).toBe("in 5 hr.");
          expect(enUs.relFormatter({ style: undefined }).opts.style).toBe("long");

          expect(fr.relFormatter({ style: undefined, numeric: undefined }).format(5, "hours")).toBe(
            fr.relFormatter().format(5, "hours")
          );
          expect(fr.relFormatter({ numeric: undefined }).format(1, "days")).toBe(
            fr.relFormatter().format(1, "days")
          );
        });
      });

      test("English fallback without Intl.RelativeTimeFormat treats { style: undefined } as 'long'", () => {
        withFrozenSettings(nowTs, () => {
          withWithoutRTF(() => {
            const base = DateTime.fromMillis(nowTs, { zone: "utc", locale: "fr" });
            expect(base.plus({ hours: 5 }).toRelative({ base, style: undefined })).toBe(
              "in 5 hours"
            );
            expect(base.plus({ hours: 5 }).toRelative({ base, style: "short" })).toBe("in 5 hr.");
          });
        });
      });
    });
  }
});
