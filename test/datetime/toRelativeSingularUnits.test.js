/* global test expect */
import { DateTime } from "../../src/luxon";
import { InvalidUnitError } from "../../src/errors";
import { formatRelativeTime } from "../../src/impl/english";

const Helpers = require("../helpers");

const UNIT_PAIRS = [
  ["year", "years"],
  ["quarter", "quarters"],
  ["month", "months"],
  ["week", "weeks"],
  ["day", "days"],
  ["hour", "hours"],
  ["minute", "minutes"],
  ["second", "seconds"],
];

test("DateTime#toRelative handles singular units identically to plural units in en-US across all styles and signs", () => {
  const base = DateTime.fromISO("2024-03-10T00:00:00", {
    zone: "America/New_York",
    locale: "en-US",
  });
  const styles = ["long", "short", "narrow"];

  for (const [singular, plural] of UNIT_PAIRS) {
    const deltas = [
      { [plural]: 1 },
      { [plural]: 2 },
      { [plural]: -1 },
      { [plural]: -2 },
      { milliseconds: 500 },
      { milliseconds: -500 },
      {},
    ];
    for (const style of styles) {
      for (const delta of deltas) {
        const dt = base.plus(delta);
        const gotSingular = dt.toRelative({ base, unit: singular, style, locale: "en-US" });
        const gotPlural = dt.toRelative({ base, unit: plural, style, locale: "en-US" });
        expect(gotSingular).toBe(gotPlural);
      }
    }
  }

  expect(base.plus({ days: 1 }).toRelative({ base, unit: "day", locale: "en-US" })).toBe(
    "in 1 day"
  );
  expect(base.plus({ days: 2 }).toRelative({ base, unit: "day", locale: "en-US" })).toBe(
    "in 2 days"
  );
  expect(base.minus({ days: 2 }).toRelative({ base, unit: "day", locale: "en-US" })).toBe(
    "2 days ago"
  );
  expect(
    base.plus({ hours: 2 }).toRelative({ base, unit: "hour", style: "short", locale: "en-US" })
  ).toBe("in 2 hr.");
  expect(
    base
      .minus({ minutes: 1 })
      .toRelative({ base, unit: "minute", style: "narrow", locale: "en-US" })
  ).toBe("1 min. ago");
});

test("DateTime#toRelative handles singular units in unit arrays across locales and styles", () => {
  const locales = ["en-US", "en-GB", "fr-FR", "ja-JP"];
  for (const locale of locales) {
    const base = DateTime.fromISO("2024-03-10T00:00:00", { zone: "America/New_York", locale });
    const deltas = [
      { days: 2 },
      { days: 1 },
      { hours: 2 },
      { hours: 1 },
      { minutes: 30 },
      { minutes: -30 },
      { hours: -1 },
      { days: -2 },
    ];
    for (const style of ["long", "short", "narrow"]) {
      for (const delta of deltas) {
        const dt = base.plus(delta);
        expect(dt.toRelative({ base, unit: ["day", "hour"], style, locale })).toBe(
          dt.toRelative({ base, unit: ["days", "hours"], style, locale })
        );
      }
    }
  }
});

test("DateTime#toRelative handles mixed-case singular and plural unit names consistently across locales", () => {
  const base = DateTime.utc(2024, 6, 1, 12, 0, 0);
  for (const locale of ["en-US", "en-GB", "fr-FR"]) {
    expect(base.plus({ days: 2 }).toRelative({ base, unit: "Day", locale })).toBe(
      base.plus({ days: 2 }).toRelative({ base, unit: "days", locale })
    );
    expect(base.plus({ hours: 3 }).toRelative({ base, unit: "HOURS", locale })).toBe(
      base.plus({ hours: 3 }).toRelative({ base, unit: "hours", locale })
    );
    expect(base.plus({ minutes: 5 }).toRelative({ base, unit: ["Day", "Minute"], locale })).toBe(
      base.plus({ minutes: 5 }).toRelative({ base, unit: ["days", "minutes"], locale })
    );
  }
});

test("DateTime#toRelativeCalendar handles singular units identically to plural units across locales", () => {
  for (const locale of ["en-US", "en-GB", "fr-FR", "ja-JP"]) {
    const base = DateTime.fromISO("2024-03-10T12:00:00", { zone: "America/New_York", locale });
    for (const [singular, plural] of UNIT_PAIRS) {
      for (const n of [-2, -1, 0, 1, 2]) {
        const dt = base.plus({ [plural]: n });
        expect(dt.toRelativeCalendar({ base, unit: singular, locale })).toBe(
          dt.toRelativeCalendar({ base, unit: plural, locale })
        );
      }
    }
  }

  const base = DateTime.utc(2024, 6, 15, 12, 0, 0, { locale: "en-US" });
  expect(base.toRelativeCalendar({ base, unit: "day" })).toBe("today");
  expect(base.plus({ days: 1 }).toRelativeCalendar({ base, unit: "day" })).toBe("tomorrow");
  expect(base.minus({ days: 1 }).toRelativeCalendar({ base, unit: "day" })).toBe("yesterday");
  expect(base.plus({ days: 2 }).toRelativeCalendar({ base, unit: "day" })).toBe("in 2 days");
  expect(base.plus({ months: 1 }).toRelativeCalendar({ base, unit: "month" })).toBe("next month");
  expect(base.minus({ years: 1 }).toRelativeCalendar({ base, unit: "year" })).toBe("last year");
  expect(base.plus({ hours: 1 }).toRelativeCalendar({ base, unit: "hour" })).toBe("in 1 hour");
});

Helpers.withoutRTF(
  "DateTime#toRelative and toRelativeCalendar handle singular units without RTF",
  () => {
    const base = DateTime.utc(2024, 6, 15, 12, 0, 0);
    expect(base.plus({ days: 1 }).toRelative({ base, unit: "day" })).toBe("in 1 day");
    expect(base.plus({ days: 2 }).toRelative({ base, unit: "day" })).toBe("in 2 days");
    expect(base.plus({ months: 1 }).toRelative({ base, unit: "month", style: "narrow" })).toBe(
      "in 1 mo."
    );
    expect(base.plus({ days: 1 }).toRelativeCalendar({ base, unit: "day" })).toBe("tomorrow");
  }
);

test("English.formatRelativeTime accepts singular and mixed-case units directly", () => {
  expect(formatRelativeTime("day", 0, "auto")).toBe("today");
  expect(formatRelativeTime("day", 1, "auto")).toBe("tomorrow");
  expect(formatRelativeTime("day", -1, "auto")).toBe("yesterday");
  expect(formatRelativeTime("day", 2, "always")).toBe("in 2 days");
  expect(formatRelativeTime("Day", 1, "auto")).toBe("tomorrow");
  expect(formatRelativeTime("DAYS", 2, "always")).toBe("in 2 days");
  expect(formatRelativeTime("hour", 1, "auto")).toBe("in 1 hour");
  expect(formatRelativeTime("hour", 2, "always", true)).toBe("in 2 hr.");
  expect(formatRelativeTime("Hour", 2, "always", true)).toBe("in 2 hr.");
  expect(formatRelativeTime("month", -1, "auto")).toBe("last month");
  expect(formatRelativeTime("second", -0, "always")).toBe("0 seconds ago");
});

test("DateTime#toRelative and toRelativeCalendar throw InvalidUnitError for invalid or unsupported relative units across locales and styles", () => {
  const base = DateTime.utc(2024, 6, 15, 12, 0, 0);
  const invalidUnits = [
    "bogus",
    ["bogus"],
    "millisecond",
    "milliseconds",
    "Millisecond",
    "constructor",
    [],
  ];
  const counts = [0, 1, -1, 2];
  for (const locale of ["en-US", "en-GB", "fr-FR"]) {
    for (const style of ["long", "short", "narrow"]) {
      for (const ms of counts) {
        const dt = base.plus({ milliseconds: ms });
        for (const unit of invalidUnits) {
          expect(() => dt.toRelative({ base, unit, locale, style })).toThrow(InvalidUnitError);
          expect(() => dt.toRelativeCalendar({ base, unit, locale, style })).toThrow(
            InvalidUnitError
          );
        }
      }
    }
    const subSec = base.plus({ milliseconds: 500 });
    expect(() => subSec.toRelative({ base, unit: ["second", "millisecond"], locale })).toThrow(
      InvalidUnitError
    );
  }
});

Helpers.withoutRTF(
  "DateTime#toRelative and toRelativeCalendar throw InvalidUnitError for millisecond/unsupported units without RTF",
  () => {
    const base = DateTime.utc(2024, 6, 15, 12, 0, 0);
    for (const unit of ["millisecond", "milliseconds", "constructor", []]) {
      expect(() => base.plus({ milliseconds: 1 }).toRelative({ base, unit })).toThrow(
        InvalidUnitError
      );
      expect(() => base.plus({ milliseconds: 2 }).toRelative({ base, unit })).toThrow(
        InvalidUnitError
      );
      expect(() => base.toRelativeCalendar({ base, unit })).toThrow(InvalidUnitError);
    }
  }
);
