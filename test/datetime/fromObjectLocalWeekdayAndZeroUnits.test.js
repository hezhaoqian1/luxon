/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import { ConflictingSpecificationError } from "../../src/errors";
import { supportsMinDaysInFirstWeek } from "../helpers";

describe("DateTime.fromObject localWeekday, normalized weekday, and zero week unit handling", () => {
  test("validates localWeekday against inst.localWeekday instead of raw obj.weekday / ISO inst.weekday", () => {
    // 2024-03-10 is Sunday: ISO weekday = 7, en-US localWeekday = 1, de-DE localWeekday = 7
    const usValid = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, localWeekday: 1 },
      { zone: "America/New_York", locale: "en-US" }
    );
    expect(usValid.isValid).toBe(true);
    expect(usValid.toISODate()).toBe("2024-03-10");
    expect(usValid.weekday).toBe(7);
    expect(usValid.localWeekday).toBe(1);

    const usMismatch = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, localWeekday: 7 },
      { zone: "America/New_York", locale: "en-US" }
    );
    expect(usMismatch.isValid).toBe(false);
    expect(usMismatch.invalidReason).toBe("mismatched weekday");

    const deValid = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, localWeekday: 7 },
      { zone: "America/New_York", locale: "de-DE" }
    );
    expect(deValid.isValid).toBe(true);
    expect(deValid.localWeekday).toBe(7);

    const deMismatch = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, localWeekday: 1 },
      { zone: "America/New_York", locale: "de-DE" }
    );
    expect(deMismatch.isValid).toBe(false);
    expect(deMismatch.invalidReason).toBe("mismatched weekday");

    // Custom Saturday-start weekSettings: Sunday is localWeekday 2
    const satStart = { firstDay: 6, minimalDays: 4, weekend: [6, 7] };
    const customValid = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, localWeekday: 2 },
      { zone: "America/New_York", locale: "de-DE", weekSettings: satStart }
    );
    expect(customValid.isValid).toBe(true);
    expect(customValid.localWeekday).toBe(2);

    const customMismatch = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, localWeekday: 1 },
      { zone: "America/New_York", locale: "de-DE", weekSettings: satStart }
    );
    expect(customMismatch.isValid).toBe(false);
    expect(customMismatch.invalidReason).toBe("mismatched weekday");
  });

  test("validates plural keys, weird capitalization, and numeric strings for weekday and localWeekday", () => {
    const opts = { zone: "America/New_York", locale: "en-US" };

    expect(DateTime.fromObject({ year: 2024, month: 3, day: 10, weekdays: 7 }, opts).isValid).toBe(
      true
    );
    expect(DateTime.fromObject({ year: 2024, month: 3, day: 10, weekday: "7" }, opts).isValid).toBe(
      true
    );
    expect(
      DateTime.fromObject({ year: 2024, month: 3, day: 10, WEEKDAYS: "7" }, opts).isValid
    ).toBe(true);
    expect(
      DateTime.fromObject({ year: 2024, month: 3, day: 10, localWeekdays: 1 }, opts).isValid
    ).toBe(true);
    expect(
      DateTime.fromObject({ year: 2024, month: 3, day: 10, localWeekday: "1" }, opts).isValid
    ).toBe(true);
    expect(
      DateTime.fromObject({ year: 2024, month: 3, day: 10, LOCALWEEKDAYS: "1" }, opts).isValid
    ).toBe(true);

    const mismatchPlural = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, weekdays: "6" },
      opts
    );
    expect(mismatchPlural.isValid).toBe(false);
    expect(mismatchPlural.invalidReason).toBe("mismatched weekday");

    const mismatchLocalPlural = DateTime.fromObject(
      { year: 2024, month: 3, day: 10, localWeekdays: "7" },
      opts
    );
    expect(mismatchLocalPlural.isValid).toBe(false);
    expect(mismatchLocalPlural.invalidReason).toBe("mismatched weekday");
  });

  test("rejects falsy weekday: 0 and localWeekday: 0 alongside Gregorian or ordinal fields", () => {
    const opts = { zone: "America/New_York", locale: "en-US" };

    for (const input of [
      { year: 2024, month: 3, day: 10, weekday: 0 },
      { year: 2024, month: 3, day: 10, localWeekday: 0 },
      { year: 2024, month: 3, day: 10, weekdays: "0" },
      { year: 2024, month: 3, day: 10, localWeekdays: "0" },
      { year: 2024, ordinal: 70, weekday: 0 },
      { year: 2024, ordinal: 70, localWeekday: 0 },
    ]) {
      const dt = DateTime.fromObject(input, opts);
      expect(dt.isValid).toBe(false);
      expect(dt.invalidReason).toBe("mismatched weekday");
    }

    // undefined / null still skip weekday validation
    expect(
      DateTime.fromObject({ year: 2024, month: 3, day: 10, weekday: undefined }, opts).isValid
    ).toBe(true);
    expect(
      DateTime.fromObject({ year: 2024, month: 3, day: 10, localWeekday: null }, opts).isValid
    ).toBe(true);

    // Ordinal + weekday without explicit year validates against ordinal date rather than ignoring ordinal
    const ordValid = DateTime.fromObject(
      { ordinal: 70, localWeekday: 1 },
      { zone: "UTC", locale: "en-US", overrideNow: Date.UTC(2024, 5, 1) }
    );
    expect(ordValid.isValid).toBe(true);
    expect(ordValid.toISODate()).toBe("2024-03-10");

    const ordMismatch = DateTime.fromObject(
      { ordinal: 70, weekday: 1 },
      { zone: "UTC", locale: "en-US", overrideNow: Date.UTC(2024, 5, 1) }
    );
    expect(ordMismatch.isValid).toBe(false);
    expect(ordMismatch.invalidReason).toBe("mismatched weekday");

    // Invalid out-of-range Gregorian date preserves its own invalid reason rather than mismatched weekday
    const oob = DateTime.fromObject(
      { year: 300000, month: 1, day: 1, weekday: 1 },
      { zone: "UTC" }
    );
    expect(oob.isValid).toBe(false);
    expect(oob.invalidReason).toBe("invalid input");
  });

  test("rejects falsy 0 week units in fromObject instead of silently falling back to now or skipping conflict checks", () => {
    const opts = { zone: "UTC", locale: "en-US" };

    // Mixing Gregorian / ordinal with 0 weekYear / weekNumber must throw ConflictingSpecificationError
    for (const input of [
      { year: 2025, weekNumber: 0 },
      { year: 2025, localWeekNumber: 0 },
      { year: 2025, weekYear: 0 },
      { year: 2025, localWeekYear: 0 },
      { ordinal: 100, weekNumber: 0 },
      { ordinal: 100, localWeekNumber: 0 },
      { ordinal: 100, weekYear: 0 },
      { ordinal: 100, localWeekYear: 0 },
      { year: 2024, month: 3, day: 10, weekday: 0, localWeekday: 0 },
    ]) {
      expect(() => DateTime.fromObject(input, opts)).toThrow(ConflictingSpecificationError);
    }

    // Standalone out-of-range 0 weekNumber / weekday must return Invalid "unit out of range"
    for (const input of [
      { weekNumber: 0 },
      { localWeekNumber: 0 },
      { weekday: 0 },
      { localWeekday: 0 },
      { weekYear: 0, weekNumber: 0 },
      { localWeekYear: 0, localWeekNumber: 0 },
    ]) {
      const dt = DateTime.fromObject(input, opts);
      expect(dt.isValid).toBe(false);
      expect(dt.invalidReason).toBe("unit out of range");
    }

    // Year 0 itself IS a valid weekYear / localWeekYear
    const isoYear0 = DateTime.fromObject({ weekYear: 0 }, { zone: "UTC" });
    expect(isoYear0.isValid).toBe(true);
    expect(isoYear0.weekYear).toBe(0);
    expect(isoYear0.weekNumber).toBe(1);
    expect(isoYear0.weekday).toBe(1);
    expect(isoYear0.toISODate()).toBe("0000-01-03");

    const localYear0 = DateTime.fromObject({ localWeekYear: 0 }, { zone: "UTC", locale: "en-US" });
    expect(localYear0.isValid).toBe(true);
    expect(localYear0.localWeekYear).toBe(0);
    expect(localYear0.localWeekNumber).toBe(1);
    expect(localYear0.localWeekday).toBe(1);
    expect(localYear0.toISODate()).toBe(
      supportsMinDaysInFirstWeek() ? "-000001-12-26" : "0000-01-02"
    );

    const localYear0Custom = DateTime.fromObject(
      { localWeekYear: 0 },
      {
        zone: "UTC",
        locale: "en-US",
        weekSettings: { firstDay: 7, minimalDays: 1, weekend: [6, 7] },
      }
    );
    expect(localYear0Custom.isValid).toBe(true);
    expect(localYear0Custom.localWeekYear).toBe(0);
    expect(localYear0Custom.localWeekNumber).toBe(1);
    expect(localYear0Custom.localWeekday).toBe(1);
    expect(localYear0Custom.toISODate()).toBe("-000001-12-26");
  });

  test("DateTime#set rejects mixing any week unit (including 0 and weekday/localWeekday) with Gregorian or ordinal units", () => {
    const dt = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });

    for (const bad of [
      { year: 2025, weekNumber: 0 },
      { year: 2025, localWeekNumber: 0 },
      { year: 2025, weekYear: 0 },
      { year: 2025, localWeekYear: 0 },
      { year: 2025, weekday: 1 },
      { year: 2025, localWeekday: 1 },
      { month: 6, weekday: 1 },
      { day: 15, localWeekday: 1 },
      { ordinal: 200, weekday: 1 },
      { ordinal: 200, localWeekday: 1 },
      { ordinal: 200, weekYear: 0 },
      { ordinal: 200, localWeekNumber: 0 },
    ]) {
      expect(() => dt.set(bad)).toThrow(ConflictingSpecificationError);
    }

    // Valid non-conflicting sets continue to work
    const setLocalWd = dt.set({ localWeekday: 2, hour: 15 });
    expect(setLocalWd.toISODate()).toBe("2024-03-11");
    expect(setLocalWd.hour).toBe(15);

    const setWeekYear0 = DateTime.utc(2024, 5, 15).set({ weekYear: 0 });
    expect(setWeekYear0.isValid).toBe(true);
    expect(setWeekYear0.weekYear).toBe(0);
    expect(setWeekYear0.weekNumber).toBe(20);
    expect(setWeekYear0.weekday).toBe(3);

    const setYearNullWd = dt.set({ year: 2025, localWeekday: null, weekday: undefined });
    expect(setYearNullWd.year).toBe(2025);
    expect(setYearNullWd.month).toBe(3);
    expect(setYearNullWd.day).toBe(10);

    const setYearOrd = dt.set({ year: 2025, ordinal: 100 });
    expect(setYearOrd.year).toBe(2025);
    expect(setYearOrd.ordinal).toBe(100);
  });

  test("DateTime.fromObject respects Settings.defaultWeekSettings when validating localWeekday", () => {
    const prev = Settings.defaultWeekSettings;
    try {
      Settings.defaultWeekSettings = { firstDay: 6, minimalDays: 4, weekend: [6, 7] };
      const valid = DateTime.fromObject(
        { year: 2024, month: 3, day: 10, localWeekday: 2 },
        { zone: "UTC", locale: "de-DE" }
      );
      expect(valid.isValid).toBe(true);
      expect(valid.localWeekday).toBe(2);

      const invalid = DateTime.fromObject(
        { year: 2024, month: 3, day: 10, localWeekday: 7 },
        { zone: "UTC", locale: "de-DE" }
      );
      expect(invalid.isValid).toBe(false);
      expect(invalid.invalidReason).toBe("mismatched weekday");
    } finally {
      Settings.defaultWeekSettings = prev;
    }
  });
});
