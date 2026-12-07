/* global test expect describe */

import { Duration, Settings } from "../../src/luxon";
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

describe("Duration#toHuman and PolyNumberFormatter preserve defaults for undefined options", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Duration#toHuman preserves default unitDisplay ('long'), useGrouping (false), showZeros (true), and listStyle ('narrow') across locales", () => {
        withFrozenSettings(nowTs, () => {
          for (const locale of ["en-US", "fr-FR", "de-DE", "ar-EG"]) {
            const dur = Duration.fromObject({ hours: 12345, minutes: 0, seconds: 30 }, { locale });
            const baseline = dur.toHuman();
            const shortForm = dur.toHuman({ unitDisplay: "short" });
            const groupedForm = dur.toHuman({ useGrouping: true });

            expect(shortForm).not.toBe(baseline);
            expect(groupedForm).not.toBe(baseline);

            expect(dur.toHuman({ unitDisplay: undefined })).toBe(baseline);
            expect(dur.toHuman({ unitDisplay: undefined })).toBe(
              dur.toHuman({ unitDisplay: "long" })
            );
            expect(dur.toHuman({ useGrouping: undefined })).toBe(baseline);
            expect(dur.toHuman({ useGrouping: undefined })).toBe(
              dur.toHuman({ useGrouping: false })
            );
            expect(dur.toHuman({ showZeros: undefined })).toBe(baseline);
            expect(dur.toHuman({ listStyle: undefined })).toBe(baseline);
            expect(
              dur.toHuman({
                unitDisplay: undefined,
                useGrouping: undefined,
                showZeros: undefined,
                listStyle: undefined,
                style: undefined,
              })
            ).toBe(baseline);

            // Explicit overrides remain honored when paired with undefined siblings
            expect(dur.toHuman({ unitDisplay: "short", useGrouping: undefined })).toBe(shortForm);
            expect(dur.toHuman({ unitDisplay: undefined, useGrouping: true })).toBe(groupedForm);
            expect(
              dur.toHuman({
                unitDisplay: undefined,
                useGrouping: undefined,
                showZeros: false,
              })
            ).toBe(dur.toHuman({ showZeros: false }));
            expect(
              dur.toHuman({
                unitDisplay: undefined,
                useGrouping: undefined,
                listStyle: "long",
              })
            ).toBe(dur.toHuman({ listStyle: "long" }));
          }
        });
      });

      test("Duration#toHuman concrete en-US outputs and wrapper forwarding", () => {
        withFrozenSettings(nowTs, () => {
          const formatHuman = (dur, opts = {}) =>
            dur.toHuman({
              unitDisplay: opts.unitDisplay,
              useGrouping: opts.useGrouping,
              showZeros: opts.showZeros,
              listStyle: opts.listStyle,
            });

          const dur = Duration.fromObject(
            { hours: 12345, minutes: 0, seconds: 30 },
            { locale: "en-US" }
          );

          expect(formatHuman(dur)).toBe("12345 hours, 0 minutes, 30 seconds");
          expect(formatHuman(dur, { unitDisplay: "short" })).toBe("12345 hr, 0 min, 30 sec");
          expect(formatHuman(dur, { unitDisplay: "narrow" })).toBe("12345h, 0m, 30s");
          expect(formatHuman(dur, { useGrouping: true })).toBe(
            "12,345 hours, 0 minutes, 30 seconds"
          );
          expect(
            formatHuman(dur, { unitDisplay: "short", useGrouping: true, showZeros: false })
          ).toBe("12,345 hr, 30 sec");
          expect(formatHuman(dur, { showZeros: false, listStyle: "long" })).toBe(
            "12345 hours and 30 seconds"
          );
        });
      });

      test("Duration#toHuman still rejects invalid non-undefined unitDisplay values", () => {
        withFrozenSettings(nowTs, () => {
          const dur = Duration.fromObject({ hours: 5 }, { locale: "en-US" });
          expect(() => dur.toHuman({ unitDisplay: "bogus" })).toThrow(RangeError);
          expect(() => dur.toHuman({ unitDisplay: null })).toThrow(RangeError);
        });
      });

      test("PolyNumberFormatter and Duration#toFormat preserve default useGrouping (false) and reuse cache entry when useGrouping is undefined", () => {
        withFrozenSettings(nowTs, () => {
          for (const locale of ["en-US", "fr-FR", "de-DE", "ar-EG"]) {
            const loc = Locale.create(locale);
            const expected = loc.numberFormatter().format(12345);
            const grouped = loc.numberFormatter({ useGrouping: true }).format(12345);

            expect(grouped).not.toBe(expected);
            expect(loc.numberFormatter({ useGrouping: undefined }).format(12345)).toBe(expected);
            expect(loc.numberFormatter({ useGrouping: false }).format(12345)).toBe(expected);
            expect(
              Duration.fromObject({ hours: 12345 }, { locale }).toFormat("h", {
                useGrouping: undefined,
              })
            ).toBe(expected);
          }

          const enUs = Locale.create("en-US");
          expect(enUs.numberFormatter({ useGrouping: undefined }).format(12345)).toBe("12345");
          expect(enUs.numberFormatter({ useGrouping: true }).format(12345)).toBe("12,345");

          const infDefault = enUs.numberFormatter({
            style: "unit",
            unit: "hour",
            unitDisplay: "long",
          }).inf;
          const infUndefined = enUs.numberFormatter({
            useGrouping: undefined,
            style: "unit",
            unit: "hour",
            unitDisplay: "long",
          }).inf;
          expect(infUndefined).toBe(infDefault);
        });
      });

      test("Duration#toHuman reuses intlNumCache entry when unitDisplay is omitted, undefined, or 'long'", () => {
        withFrozenSettings(nowTs, () => {
          const dur = Duration.fromObject({ hours: 5 }, { locale: "en-US" });
          const infs = [];
          const origNumberFormatter = dur.loc.numberFormatter;
          dur.loc.numberFormatter = function (opts) {
            const nf = origNumberFormatter.call(this, opts);
            infs.push(nf.inf);
            return nf;
          };
          try {
            expect(dur.toHuman({ minimumFractionDigits: 2 })).toBe("5.00 hours");
            expect(dur.toHuman({ unitDisplay: undefined, minimumFractionDigits: 2 })).toBe(
              "5.00 hours"
            );
            expect(dur.toHuman({ unitDisplay: "long", minimumFractionDigits: 2 })).toBe(
              "5.00 hours"
            );
          } finally {
            delete dur.loc.numberFormatter;
          }
          expect(infs).toHaveLength(3);
          expect(infs[0]).toBeDefined();
          expect(infs[1]).toBe(infs[0]);
          expect(infs[2]).toBe(infs[0]);
        });
      });
    });
  }
});
