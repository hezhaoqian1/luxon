/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import { ConflictingSpecificationError, InvalidDateTimeError } from "../../src/errors";

function withThrowOnInvalid(val, fn) {
  const prev = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    fn();
  } finally {
    Settings.throwOnInvalid = prev;
  }
}

describe("DateTime.fromObject weekday and localWeekday validation across spring-forward gaps, dateline skips, ordinals, and year 0", () => {
  test("accepts matching calendar weekday across dateline-skip days", () => {
    const cases = [
      ["Pacific/Apia", { year: 2011, month: 12, day: 30, hour: 12, weekday: 5 }, "2011-12-31"],
      ["Pacific/Fakaofo", { year: 2011, month: 12, day: 30, hour: 12, weekday: 5 }, "2011-12-31"],
      [
        "Pacific/Kiritimati",
        { year: 1994, month: 12, day: 31, hour: 12, weekday: 6 },
        "1995-01-01",
      ],
      ["Pacific/Kwajalein", { year: 1993, month: 8, day: 21, hour: 12, weekday: 6 }, "1993-08-22"],
    ];

    for (const [zone, obj, expectedDate] of cases) {
      const dt = DateTime.fromObject(obj, { zone });
      expect(dt.isValid).toBe(true);
      expect(dt.toISODate()).toBe(expectedDate);
    }

    const parsed = DateTime.fromFormat("Fri, 30 Dec 2011 12:00", "EEE, dd MMM yyyy HH:mm", {
      zone: "Pacific/Apia",
      locale: "en-US",
    });
    expect(parsed.isValid).toBe(true);
    expect(parsed.toISODate()).toBe("2011-12-31");
  });

  test("accepts matching calendar weekday across 23:00 -> 00:00 spring-forward gaps", () => {
    const cases = [
      ["America/Godthab", { year: 2024, month: 3, day: 30, hour: 23, minute: 30, weekday: 6 }],
      ["America/Scoresbysund", { year: 2025, month: 3, day: 29, hour: 23, minute: 30, weekday: 6 }],
      ["America/Santiago", { year: 1947, month: 5, day: 21, hour: 23, minute: 30, weekday: 3 }],
      ["Asia/Dhaka", { year: 2009, month: 6, day: 19, hour: 23, minute: 30, weekday: 5 }],
    ];

    for (const [zone, obj] of cases) {
      const dt = DateTime.fromObject(obj, { zone });
      expect(dt.isValid).toBe(true);
    }
  });

  test("accepts matching calendar weekday across Southern Hemisphere and Cuba midnight gaps", () => {
    const endOfDayCases = [
      ["America/Sao_Paulo", { year: 2018, month: 11, day: 3, hour: 24, weekday: 6 }, "2018-11-04"],
      ["America/Havana", { year: 2024, month: 3, day: 9, hour: 24, weekday: 6 }, "2024-03-10"],
      ["America/Santiago", { year: 2024, month: 9, day: 7, hour: 24, weekday: 6 }, "2024-09-08"],
      ["America/Asuncion", { year: 2023, month: 9, day: 30, hour: 24, weekday: 6 }, "2023-10-01"],
    ];

    for (const [zone, obj, expectedDate] of endOfDayCases) {
      const dt = DateTime.fromObject(obj, { zone });
      expect(dt.isValid).toBe(true);
      expect(dt.toISODate()).toBe(expectedDate);
      expect(dt.hour).toBe(1);
    }

    const gapMidnightCases = [
      ["America/Sao_Paulo", { year: 2018, month: 11, day: 4, hour: 0, minute: 30, weekday: 7 }],
      ["America/Havana", { year: 2024, month: 3, day: 10, hour: 0, minute: 30, weekday: 7 }],
      ["America/Santiago", { year: 2024, month: 9, day: 8, hour: 0, minute: 30, weekday: 7 }],
      ["America/Asuncion", { year: 2023, month: 10, day: 1, hour: 0, minute: 30, weekday: 7 }],
    ];

    for (const [zone, obj] of gapMidnightCases) {
      const dt = DateTime.fromObject(obj, { zone });
      expect(dt.isValid).toBe(true);
      expect(dt.hour).toBe(1);
    }
  });

  test("validates localWeekday against pre-shift calendar date across dateline skips, midnight gaps, and custom weekSettings", () => {
    // Pacific/Apia 2011-12-30 was Friday (ISO 5): en-US localWeekday = 6, de-DE = 5; post-shift 2011-12-31 is Saturday (en-US 7)
    const apiaUsValid = DateTime.fromObject(
      { year: 2011, month: 12, day: 30, hour: 12, localWeekday: 6 },
      { zone: "Pacific/Apia", locale: "en-US" }
    );
    expect(apiaUsValid.isValid).toBe(true);
    expect(apiaUsValid.toISODate()).toBe("2011-12-31");
    expect(apiaUsValid.localWeekday).toBe(7);

    const apiaUsPostShiftMismatch = DateTime.fromObject(
      { year: 2011, month: 12, day: 30, hour: 12, localWeekday: 7 },
      { zone: "Pacific/Apia", locale: "en-US" }
    );
    expect(apiaUsPostShiftMismatch.isValid).toBe(false);
    expect(apiaUsPostShiftMismatch.invalidReason).toBe("mismatched weekday");

    const apiaDeValid = DateTime.fromObject(
      { year: 2011, month: 12, day: 30, hour: 12, localWeekdays: "5" },
      { zone: "Pacific/Apia", locale: "de-DE" }
    );
    expect(apiaDeValid.isValid).toBe(true);
    expect(apiaDeValid.toISODate()).toBe("2011-12-31");

    // Pacific/Kiritimati 1994-12-31 was Saturday (ISO 6): en-US localWeekday = 7; post-shift 1995-01-01 is Sunday (en-US 1)
    const kiritimatiValid = DateTime.fromObject(
      { year: 1994, month: 12, day: 31, hour: 12, localWeekday: 7 },
      { zone: "Pacific/Kiritimati", locale: "en-US" }
    );
    expect(kiritimatiValid.isValid).toBe(true);
    expect(kiritimatiValid.toISODate()).toBe("1995-01-01");

    const kiritimatiPostShiftMismatch = DateTime.fromObject(
      { year: 1994, month: 12, day: 31, hour: 12, localWeekday: 1 },
      { zone: "Pacific/Kiritimati", locale: "en-US" }
    );
    expect(kiritimatiPostShiftMismatch.isValid).toBe(false);
    expect(kiritimatiPostShiftMismatch.invalidReason).toBe("mismatched weekday");

    // Exhaustively check all custom weekSettings firstDay values (1..7) across dateline skip (ISO Friday = 5)
    for (let firstDay = 1; firstDay <= 7; firstDay++) {
      const expectedLocal = ((5 - firstDay + 7) % 7) + 1;
      const wrongLocal = (expectedLocal % 7) + 1;
      const weekSettings = { firstDay, minimalDays: 4, weekend: [6, 7] };

      const valid = DateTime.fromObject(
        { year: 2011, month: 12, day: 30, hour: 12, localWeekday: expectedLocal },
        { zone: "Pacific/Apia", locale: "de-DE", weekSettings }
      );
      expect(valid.isValid).toBe(true);
      expect(valid.toISODate()).toBe("2011-12-31");

      const mismatch = DateTime.fromObject(
        { year: 2011, month: 12, day: 30, hour: 12, localWeekday: wrongLocal },
        { zone: "Pacific/Apia", locale: "de-DE", weekSettings }
      );
      expect(mismatch.isValid).toBe(false);
      expect(mismatch.invalidReason).toBe("mismatched weekday");
    }

    // 23:00 -> 00:00 spring-forward gap with localWeekday (2024-03-30 Saturday: en-US localWeekday 7)
    const godthabValid = DateTime.fromObject(
      { year: 2024, month: 3, day: 30, hour: 23, minute: 30, localWeekday: 7 },
      { zone: "America/Godthab", locale: "en-US" }
    );
    expect(godthabValid.isValid).toBe(true);

    const godthabMismatch = DateTime.fromObject(
      { year: 2024, month: 3, day: 30, hour: 23, minute: 30, localWeekday: 1 },
      { zone: "America/Godthab", locale: "en-US" }
    );
    expect(godthabMismatch.isValid).toBe(false);
    expect(godthabMismatch.invalidReason).toBe("mismatched weekday");

    // Southern Hemisphere & Cuba hour: 24 midnight gaps with en-US localWeekday (Saturday = 7) and custom Sat-start (Saturday = 1)
    const endOfDayLocalCases = [
      ["America/Sao_Paulo", { year: 2018, month: 11, day: 3, hour: 24 }, "2018-11-04"],
      ["America/Havana", { year: 2024, month: 3, day: 9, hour: 24 }, "2024-03-10"],
      ["America/Santiago", { year: 2024, month: 9, day: 7, hour: 24 }, "2024-09-08"],
      ["America/Asuncion", { year: 2023, month: 9, day: 30, hour: 24 }, "2023-10-01"],
    ];

    const satStart = { firstDay: 6, minimalDays: 4, weekend: [6, 7] };
    for (const [zone, base, expectedDate] of endOfDayLocalCases) {
      const usValid = DateTime.fromObject({ ...base, localWeekday: 7 }, { zone, locale: "en-US" });
      expect(usValid.isValid).toBe(true);
      expect(usValid.toISODate()).toBe(expectedDate);
      expect(usValid.hour).toBe(1);

      const usPostShiftMismatch = DateTime.fromObject(
        { ...base, localWeekday: 1 },
        { zone, locale: "en-US" }
      );
      expect(usPostShiftMismatch.isValid).toBe(false);
      expect(usPostShiftMismatch.invalidReason).toBe("mismatched weekday");

      const satValid = DateTime.fromObject(
        { ...base, localWeekday: 1 },
        { zone, locale: "de-DE", weekSettings: satStart }
      );
      expect(satValid.isValid).toBe(true);
      expect(satValid.toISODate()).toBe(expectedDate);

      const satMismatch = DateTime.fromObject(
        { ...base, localWeekday: 2 },
        { zone, locale: "de-DE", weekSettings: satStart }
      );
      expect(satMismatch.isValid).toBe(false);
      expect(satMismatch.invalidReason).toBe("mismatched weekday");
    }

    // Midnight 00:30 gap (Sunday = en-US localWeekday 1)
    const spMidnightLocalValid = DateTime.fromObject(
      { year: 2018, month: 11, day: 4, hour: 0, minute: 30, localWeekday: 1 },
      { zone: "America/Sao_Paulo", locale: "en-US" }
    );
    expect(spMidnightLocalValid.isValid).toBe(true);
    expect(spMidnightLocalValid.hour).toBe(1);
  });

  test("validates ordinal + weekday and ordinal + localWeekday across gaps, leap/common years, and overrideNow", () => {
    // 2011 is non-leap: ordinal 364 is 2011-12-30 (Friday = ISO 5, en-US localWeekday 6)
    const apiaOrdIso = DateTime.fromObject(
      { year: 2011, ordinal: 364, weekday: 5 },
      { zone: "Pacific/Apia" }
    );
    expect(apiaOrdIso.isValid).toBe(true);
    expect(apiaOrdIso.toISODate()).toBe("2011-12-31");

    const apiaOrdIsoWrong = DateTime.fromObject(
      { year: 2011, ordinal: 364, weekday: 6 },
      { zone: "Pacific/Apia" }
    );
    expect(apiaOrdIsoWrong.isValid).toBe(false);
    expect(apiaOrdIsoWrong.invalidReason).toBe("mismatched weekday");

    const apiaOrdLocal = DateTime.fromObject(
      { year: 2011, ordinal: 364, localWeekday: 6 },
      { zone: "Pacific/Apia", locale: "en-US" }
    );
    expect(apiaOrdLocal.isValid).toBe(true);
    expect(apiaOrdLocal.toISODate()).toBe("2011-12-31");

    const apiaOrdLocalWrong = DateTime.fromObject(
      { year: 2011, ordinal: 364, localWeekday: 7 },
      { zone: "Pacific/Apia", locale: "en-US" }
    );
    expect(apiaOrdLocalWrong.isValid).toBe(false);
    expect(apiaOrdLocalWrong.invalidReason).toBe("mismatched weekday");

    // Omitted year resolved via overrideNow across Pacific/Apia dateline skip
    const apiaOrdOverride = DateTime.fromObject(
      { ordinal: 364, localWeekday: 6 },
      { zone: "Pacific/Apia", locale: "en-US", overrideNow: Date.UTC(2011, 5, 1) }
    );
    expect(apiaOrdOverride.isValid).toBe(true);
    expect(apiaOrdOverride.toISODate()).toBe("2011-12-31");

    // Ordinal + hour: 24 across Southern Hemisphere midnight gap (2018-11-03 = ordinal 307, Saturday = ISO 6, en-US 7)
    const spOrdIso = DateTime.fromObject(
      { year: 2018, ordinal: 307, hour: 24, weekday: 6 },
      { zone: "America/Sao_Paulo" }
    );
    expect(spOrdIso.isValid).toBe(true);
    expect(spOrdIso.toISODate()).toBe("2018-11-04");
    expect(spOrdIso.hour).toBe(1);

    const spOrdLocal = DateTime.fromObject(
      { year: 2018, ordinal: 307, hour: 24, localWeekday: 7 },
      { zone: "America/Sao_Paulo", locale: "en-US" }
    );
    expect(spOrdLocal.isValid).toBe(true);
    expect(spOrdLocal.toISODate()).toBe("2018-11-04");
    expect(spOrdLocal.hour).toBe(1);

    const spOrdLocalWrong = DateTime.fromObject(
      { year: 2018, ordinal: 307, hour: 24, localWeekday: 1 },
      { zone: "America/Sao_Paulo", locale: "en-US" }
    );
    expect(spOrdLocalWrong.isValid).toBe(false);
    expect(spOrdLocalWrong.invalidReason).toBe("mismatched weekday");

    // Leap-year 2024 vs common-year 2025 ordinal 100 and ordinal 60 (from wave10-7 coverage)
    const override2024 = Date.UTC(2024, 6, 15, 12, 0, 0);
    const override2025 = Date.UTC(2025, 6, 15, 12, 0, 0);

    const ord100Leap = DateTime.fromObject(
      { ordinal: 100, weekday: 2 },
      { zone: "utc", overrideNow: override2024 }
    );
    expect(ord100Leap.isValid).toBe(true);
    expect(ord100Leap.toISODate()).toBe("2024-04-09");
    expect(ord100Leap.ordinal).toBe(100);
    expect(ord100Leap.weekday).toBe(2);
    expect(ord100Leap.hour).toBe(0);
    expect(ord100Leap.minute).toBe(0);
    expect(ord100Leap.second).toBe(0);
    expect(ord100Leap.millisecond).toBe(0);

    const ord100WithTime = DateTime.fromObject(
      { ordinal: 100, weekdays: "2", hour: 14, minute: 30, second: 15 },
      { zone: "utc", overrideNow: override2024 }
    );
    expect(ord100WithTime.isValid).toBe(true);
    expect(ord100WithTime.toISO()).toBe("2024-04-09T14:30:15.000Z");

    const ord100Common = DateTime.fromObject(
      { ordinal: 100, weekday: 4 },
      { zone: "utc", overrideNow: override2025 }
    );
    expect(ord100Common.isValid).toBe(true);
    expect(ord100Common.toISODate()).toBe("2025-04-10");

    // Leap year 2024 ordinal 60 = 2024-02-29 (Thu = ISO 4, en-US localWeekday 5)
    const leap60Iso = DateTime.fromObject(
      { ordinal: 60, weekday: 4 },
      { zone: "utc", overrideNow: override2024 }
    );
    expect(leap60Iso.isValid).toBe(true);
    expect(leap60Iso.toISODate()).toBe("2024-02-29");

    const leap60Local = DateTime.fromObject(
      { ordinal: 60, localWeekday: 5 },
      { zone: "utc", locale: "en-US", overrideNow: override2024 }
    );
    expect(leap60Local.isValid).toBe(true);
    expect(leap60Local.toISODate()).toBe("2024-02-29");

    const leap60Mismatch = DateTime.fromObject(
      { ordinal: 60, weekday: 6 },
      { zone: "utc", overrideNow: override2024 }
    );
    expect(leap60Mismatch.isValid).toBe(false);
    expect(leap60Mismatch.invalidReason).toBe("mismatched weekday");

    // Common year 2025 ordinal 60 = 2025-03-01 (Sat = ISO 6, en-US localWeekday 7)
    const common60Iso = DateTime.fromObject(
      { ordinal: 60, weekday: 6 },
      { zone: "utc", overrideNow: override2025 }
    );
    expect(common60Iso.isValid).toBe(true);
    expect(common60Iso.toISODate()).toBe("2025-03-01");

    const common60Local = DateTime.fromObject(
      { ordinal: 60, localWeekday: 7 },
      { zone: "utc", locale: "en-US", overrideNow: override2025 }
    );
    expect(common60Local.isValid).toBe(true);
    expect(common60Local.toISODate()).toBe("2025-03-01");

    // Out-of-range ordinals, out-of-range weekday, out-of-range year, standalone weekday, and conflicts
    expect(
      DateTime.fromObject({ ordinal: 400, weekday: 1 }, { zone: "utc", overrideNow: override2024 })
        .invalidReason
    ).toBe("unit out of range");
    expect(
      DateTime.fromObject({ ordinal: 366, weekday: 3 }, { zone: "utc", overrideNow: override2025 })
        .invalidReason
    ).toBe("unit out of range");
    expect(
      DateTime.fromObject({ ordinal: 100, weekday: 8 }, { zone: "utc", overrideNow: override2024 })
        .invalidReason
    ).toBe("mismatched weekday");
    expect(
      DateTime.fromObject({ year: 300000, ordinal: 100, weekday: 1 }, { zone: "utc" }).invalidReason
    ).toBe("invalid input");

    const onlyWeekday = DateTime.fromObject(
      { weekday: 1 },
      { zone: "utc", overrideNow: override2024 }
    );
    expect(onlyWeekday.isValid).toBe(true);
    expect(onlyWeekday.toISODate()).toBe("2024-07-15");

    expect(() => DateTime.fromObject({ ordinal: 100, weekNumber: 15 })).toThrow(
      ConflictingSpecificationError
    );
    expect(() => DateTime.fromObject({ ordinal: 100, weekYear: 2024 })).toThrow(
      ConflictingSpecificationError
    );
    expect(() => DateTime.fromObject({ ordinal: 100, month: 4, weekday: 2 })).toThrow(
      ConflictingSpecificationError
    );
  });

  test("validates year 0 leap day (0000-02-29) with weekday, localWeekday, ordinal, and custom weekSettings", () => {
    // Proleptic Gregorian 0000-02-29 is Tuesday (ISO 2, en-US localWeekday 3, Saturday-start localWeekday 4)
    const y0Iso = DateTime.fromObject({ year: 0, month: 2, day: 29, weekday: 2 }, { zone: "UTC" });
    expect(y0Iso.isValid).toBe(true);
    expect(y0Iso.toISODate()).toBe("0000-02-29");

    const y0IsoWrong = DateTime.fromObject(
      { year: 0, month: 2, day: 29, weekday: 3 },
      { zone: "UTC" }
    );
    expect(y0IsoWrong.isValid).toBe(false);
    expect(y0IsoWrong.invalidReason).toBe("mismatched weekday");

    const y0Local = DateTime.fromObject(
      { year: 0, month: 2, day: 29, localWeekday: 3 },
      { zone: "UTC", locale: "en-US" }
    );
    expect(y0Local.isValid).toBe(true);
    expect(y0Local.toISODate()).toBe("0000-02-29");
    expect(y0Local.localWeekday).toBe(3);

    const y0LocalWrong = DateTime.fromObject(
      { year: 0, month: 2, day: 29, localWeekday: 4 },
      { zone: "UTC", locale: "en-US" }
    );
    expect(y0LocalWrong.isValid).toBe(false);
    expect(y0LocalWrong.invalidReason).toBe("mismatched weekday");

    const y0OrdIso = DateTime.fromObject({ year: 0, ordinal: 60, weekday: 2 }, { zone: "UTC" });
    expect(y0OrdIso.isValid).toBe(true);
    expect(y0OrdIso.toISODate()).toBe("0000-02-29");

    const y0OrdLocal = DateTime.fromObject(
      { year: 0, ordinal: 60, localWeekday: 3 },
      { zone: "UTC", locale: "en-US" }
    );
    expect(y0OrdLocal.isValid).toBe(true);
    expect(y0OrdLocal.toISODate()).toBe("0000-02-29");

    const y0Custom = DateTime.fromObject(
      { year: 0, month: 2, day: 29, localWeekday: 4 },
      {
        zone: "UTC",
        locale: "de-DE",
        weekSettings: { firstDay: 6, minimalDays: 4, weekend: [6, 7] },
      }
    );
    expect(y0Custom.isValid).toBe(true);
    expect(y0Custom.toISODate()).toBe("0000-02-29");
  });

  test("still rejects genuinely mismatched weekdays, preserves invalid instant reasons, and respects Settings.throwOnInvalid", () => {
    // 2011-12-30 was Friday (5), so specifying Saturday (6) must still be rejected
    const wrongApia = DateTime.fromObject(
      { year: 2011, month: 12, day: 30, hour: 12, weekday: 6 },
      { zone: "Pacific/Apia" }
    );
    expect(wrongApia.isValid).toBe(false);
    expect(wrongApia.invalidReason).toBe("mismatched weekday");

    const wrongSp = DateTime.fromObject(
      { year: 2018, month: 11, day: 4, hour: 0, minute: 30, weekday: 6 },
      { zone: "America/Sao_Paulo" }
    );
    expect(wrongSp.isValid).toBe(false);
    expect(wrongSp.invalidReason).toBe("mismatched weekday");

    // Out-of-range DateTime should preserve its own invalid reason instead of "mismatched weekday"
    const oob = DateTime.fromObject(
      { year: 275760, month: 9, day: 14, weekday: 6 },
      { zone: "UTC" }
    );
    expect(oob.isValid).toBe(false);
    expect(oob.invalidReason).not.toBe("mismatched weekday");

    // Settings.throwOnInvalid throws on mismatched weekday across gaps and ordinals, but succeeds on matching pre-shift weekday
    withThrowOnInvalid(true, () => {
      const okGap = DateTime.fromObject(
        { year: 2011, month: 12, day: 30, hour: 12, localWeekday: 6 },
        { zone: "Pacific/Apia", locale: "en-US" }
      );
      expect(okGap.toISODate()).toBe("2011-12-31");

      expect(() =>
        DateTime.fromObject(
          { year: 2011, month: 12, day: 30, hour: 12, weekday: 6 },
          { zone: "Pacific/Apia" }
        )
      ).toThrow(InvalidDateTimeError);

      expect(() =>
        DateTime.fromObject(
          { year: 2011, month: 12, day: 30, hour: 12, localWeekday: 7 },
          { zone: "Pacific/Apia", locale: "en-US" }
        )
      ).toThrow(InvalidDateTimeError);

      expect(() =>
        DateTime.fromObject(
          { ordinal: 100, weekday: 1 },
          { zone: "utc", overrideNow: Date.UTC(2024, 6, 15, 12, 0, 0) }
        )
      ).toThrow(InvalidDateTimeError);
    });
  });
});
