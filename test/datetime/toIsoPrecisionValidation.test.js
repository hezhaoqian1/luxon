/* global test expect describe */

import { DateTime, Duration } from "../../src/luxon";
import { InvalidUnitError } from "../../src/errors";

describe("DateTime ISO precision unit validation", () => {
  const dt = DateTime.utc(2025, 5, 14, 12, 30, 45, 678);
  const invalid = DateTime.invalid("because");

  const nonIsoUnits = [
    "quarter",
    "quarters",
    "QUARTER",
    "ordinal",
    "ORDINAL",
    "weekday",
    "weekdays",
    "Weekday",
    "weekNumber",
    "weekNumbers",
    "weeksNumber",
    "weeknumber",
    "weekYear",
    "weekYears",
    "WEEKYEAR",
    "localWeekNumber",
    "localWeekYear",
    "localWeekday",
    "week",
    "weeks",
    "ms",
    "xxx",
    "",
  ];

  test("DateTime#toISO throws InvalidUnitError for non-ISO units instead of emitting malformed strings", () => {
    for (const unit of nonIsoUnits) {
      expect(() => dt.toISO({ precision: unit })).toThrow(InvalidUnitError);
      expect(() => dt.toISO({ precision: unit, format: "basic" })).toThrow(InvalidUnitError);
      expect(() => dt.toISO({ precision: unit, extendedZone: true })).toThrow(InvalidUnitError);
    }
  });

  test("DateTime#toISODate and DateTime#toISOTime throw InvalidUnitError for non-ISO units", () => {
    for (const unit of nonIsoUnits) {
      expect(() => dt.toISODate({ precision: unit })).toThrow(InvalidUnitError);
      expect(() => dt.toISOTime({ precision: unit })).toThrow(InvalidUnitError);
      expect(() => dt.toISOTime({ precision: unit, includePrefix: true })).toThrow(
        InvalidUnitError
      );
    }
  });

  test("preserves TypeError for null precision, null return for invalid DateTime, and Duration#toISOTime behavior", () => {
    expect(() => dt.toISO({ precision: null })).toThrow(TypeError);
    expect(() => dt.toISODate({ precision: null })).toThrow(TypeError);
    expect(() => dt.toISOTime({ precision: null })).toThrow(TypeError);

    expect(invalid.toISO({ precision: "quarter" })).toBe(null);
    expect(invalid.toISODate({ precision: "quarter" })).toBe(null);
    expect(invalid.toISOTime({ precision: "quarter" })).toBe(null);
    expect(invalid.toISO({ precision: null })).toBe(null);

    expect(
      Duration.fromObject({ hours: 1, minutes: 2, seconds: 3 }).toISOTime({ precision: "day" })
    ).toBe("");
  });

  test("continues to accept all seven valid ISO precision units in singular, plural, and mixed case", () => {
    const cases = [
      ["year", "2025Z", "2025", "Z", "Z"],
      ["years", "2025Z", "2025", "Z", "Z"],
      ["YEAR", "2025Z", "2025", "Z", "Z"],
      ["month", "2025-05Z", "2025-05", "Z", "Z"],
      ["months", "2025-05Z", "2025-05", "Z", "Z"],
      ["day", "2025-05-14Z", "2025-05-14", "Z", "Z"],
      ["days", "2025-05-14Z", "2025-05-14", "Z", "Z"],
      ["hour", "2025-05-14T12Z", "2025-05-14", "12Z", "T12Z"],
      ["hours", "2025-05-14T12Z", "2025-05-14", "12Z", "T12Z"],
      ["minute", "2025-05-14T12:30Z", "2025-05-14", "12:30Z", "T12:30Z"],
      ["minutes", "2025-05-14T12:30Z", "2025-05-14", "12:30Z", "T12:30Z"],
      ["second", "2025-05-14T12:30:45Z", "2025-05-14", "12:30:45Z", "T12:30:45Z"],
      ["seconds", "2025-05-14T12:30:45Z", "2025-05-14", "12:30:45Z", "T12:30:45Z"],
      ["millisecond", "2025-05-14T12:30:45.678Z", "2025-05-14", "12:30:45.678Z", "T12:30:45.678Z"],
      ["milliseconds", "2025-05-14T12:30:45.678Z", "2025-05-14", "12:30:45.678Z", "T12:30:45.678Z"],
      ["MiLlIsEcOnDs", "2025-05-14T12:30:45.678Z", "2025-05-14", "12:30:45.678Z", "T12:30:45.678Z"],
    ];

    for (const [unit, expectedIso, expectedDate, expectedTime, expectedPrefixedTime] of cases) {
      expect(dt.toISO({ precision: unit })).toBe(expectedIso);
      expect(dt.toISODate({ precision: unit })).toBe(expectedDate);
      expect(dt.toISOTime({ precision: unit })).toBe(expectedTime);
      expect(dt.toISOTime({ precision: unit, includePrefix: true })).toBe(expectedPrefixedTime);
    }
  });
});
