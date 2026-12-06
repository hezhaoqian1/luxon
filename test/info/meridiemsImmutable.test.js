/* global test expect describe */

import { DateTime, Info, Settings } from "../../src/luxon";

function withSavedSettings(fn) {
  const saved = {
    defaultLocale: Settings.defaultLocale,
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultZone: Settings.defaultZone,
    now: Settings.now,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.defaultLocale = "en-US";
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.defaultZone = "America/New_York";
    Settings.now = () => Date.UTC(2024, 5, 15, 12, 0, 0);
    Settings.throwOnInvalid = false;
    fn();
  } finally {
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.defaultZone = saved.defaultZone;
    Settings.now = saved.now;
    Settings.throwOnInvalid = saved.throwOnInvalid;
  }
}

describe("Info.meridiems returns a fresh array copy for English locales", () => {
  test("mutating Info.meridiems() does not corrupt subsequent calls, toFormat, or fromFormat", () => {
    withSavedSettings(() => {
      for (const locale of ["en-US", "en", "en-US-u-nu-latn", "en-US-u-ca-gregory"]) {
        const first = Info.meridiems({ locale });
        const second = Info.meridiems({ locale });
        expect(first).toEqual(["AM", "PM"]);
        expect(first).not.toBe(second);

        first.reverse();
        try {
          expect(Info.meridiems({ locale })).toEqual(["AM", "PM"]);
          expect(Info.meridiems()).toEqual(["AM", "PM"]);
          expect(DateTime.utc(2024, 6, 15, 9).toFormat("h a")).toBe("9 AM");
          expect(DateTime.utc(2024, 6, 15, 21).toFormat("h a")).toBe("9 PM");
          expect(DateTime.fromFormat("9 AM", "h a", { zone: "utc", locale }).hour).toBe(9);
          expect(DateTime.fromFormat("9 PM", "h a", { zone: "utc", locale }).hour).toBe(21);
        } finally {
          // Restore if a buggy build returned the shared English.meridiems backing array
          if (first === second) {
            first.splice(0, first.length, "AM", "PM");
          }
        }
      }
    });
  });

  test("pop/push/element mutation on default-locale Info.meridiems() leaves module state intact without resetCaches", () => {
    withSavedSettings(() => {
      const popped = Info.meridiems();
      const probe = Info.meridiems();
      popped.pop();
      try {
        expect(Info.meridiems()).toEqual(["AM", "PM"]);
        expect(DateTime.fromFormat("3 PM", "h a", { zone: "utc" }).hour).toBe(15);
      } finally {
        if (popped === probe) {
          popped.splice(0, popped.length, "AM", "PM");
        }
      }

      const edited = Info.meridiems();
      const probe2 = Info.meridiems();
      edited[0] = "am";
      edited.push("NOON");
      try {
        expect(Info.meridiems()).toEqual(["AM", "PM"]);
        expect(DateTime.utc(2024, 6, 15, 8).toFormat("h a")).toBe("8 AM");
        Settings.defaultLocale = "fr-FR";
        expect(Info.meridiems({ locale: "en-US" })).toEqual(["AM", "PM"]);
        Settings.defaultLocale = "en-US";
        expect(Info.meridiems()).toEqual(["AM", "PM"]);
        Settings.defaultLocale = null;
        expect(Info.meridiems({ locale: "en-US" })).toEqual(["AM", "PM"]);
        Settings.resetCaches();
        expect(Info.meridiems({ locale: "en-US" })).toEqual(["AM", "PM"]);
      } finally {
        if (edited === probe2) {
          edited.splice(0, edited.length, "AM", "PM");
        }
      }
    });
  });

  test("non-English and non-default English locales also return independent arrays", () => {
    withSavedSettings(() => {
      for (const locale of ["en-GB", "fr-FR", "ar-EG", "ja-JP", "en-US-u-nu-arab"]) {
        const original = [...Info.meridiems({ locale })];
        const mutated = Info.meridiems({ locale });
        mutated.reverse();
        mutated.pop();
        expect(Info.meridiems({ locale })).toEqual(original);
      }
    });
  });
});
