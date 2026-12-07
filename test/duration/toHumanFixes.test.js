/* global test expect describe */

import { Duration, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("Duration#toHuman fixes (zero quarters, style option isolation, -0, partial custom matrix)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("includes zero quarters as 0 months when showZeros is true and hides them when false", () => {
        withFrozenSettings(nowTs, () => {
          expect(Duration.fromObject({ quarters: 0 }).toHuman()).toBe("0 months");
          expect(Duration.fromObject({ quarters: 0 }).toHuman({ showZeros: false })).toBe("");
          expect(Duration.fromObject({ years: 1, quarters: 0, hours: 2 }).toHuman()).toBe(
            "1 year, 0 months, 2 hours"
          );
          expect(
            Duration.fromObject({ years: 1, quarters: 0, hours: 2 }).toHuman({ showZeros: false })
          ).toBe("1 year, 2 hours");
          expect(Duration.fromObject({ months: 0, quarters: 0 }).toHuman()).toBe("0 months");
          expect(
            Duration.fromObject({ months: 0, quarters: 0 }).toHuman({ showZeros: false })
          ).toBe("");
        });
      });

      test("isolates opts.style so Intl.NumberFormat and Intl.ListFormat do not conflict or throw RangeError", () => {
        withFrozenSettings(nowTs, () => {
          const dur = Duration.fromObject({ hours: 1, minutes: 30 });
          expect(dur.toHuman({ style: "unit" })).toBe("1 hour, 30 minutes");
          expect(dur.toHuman({ listStyle: "long", style: "unit" })).toBe("1 hour and 30 minutes");
          expect(dur.toHuman({ style: "long" })).toBe("1 hour, 30 minutes");
          expect(dur.toHuman({ style: "decimal", listStyle: "long", unitDisplay: "short" })).toBe(
            "1 hr and 30 min"
          );
        });
      });

      test("formats -0 unit values as positive 0 rather than -0", () => {
        withFrozenSettings(nowTs, () => {
          expect(Duration.fromObject({ hours: -0 }).toHuman()).toBe("0 hours");
          expect(Duration.fromObject({ quarters: -0 }).toHuman()).toBe("0 months");
          expect(Duration.fromISO("PT-0S").toHuman()).toBe("0 seconds");
          expect(Duration.fromObject({ hours: 1, minutes: -0 }).toHuman()).toBe(
            "1 hour, 0 minutes"
          );
        });
      });

      test("falls back to casualMatrix when a custom partial matrix omits quarters.months", () => {
        withFrozenSettings(nowTs, () => {
          const partialMatrix = { years: { months: 12 } };
          const dur = Duration.fromObject({ quarters: 2, days: 1 }, { matrix: partialMatrix });
          expect(dur.toHuman()).toBe("6 months, 1 day");

          const customQuarterMatrix = { quarters: { months: 4 } };
          const durCustom = Duration.fromObject({ quarters: 2 }, { matrix: customQuarterMatrix });
          expect(durCustom.toHuman()).toBe("8 months");
        });
      });
    });
  }
});
