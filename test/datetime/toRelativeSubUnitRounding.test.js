/* global test expect */
import { DateTime } from "../../src/luxon";

const ROUNDINGS = ["trunc", "floor", "ceil", "expand", "round"];

test("DateTime#toRelative preserves sub-second deltas for round: false and all rounding modes", () => {
  const base = DateTime.fromISO("2024-03-10T00:00:00", {
    zone: "America/New_York",
    locale: "en-US",
  });

  expect(base.plus({ milliseconds: 500 }).toRelative({ base, round: false })).toBe(
    "in 0.5 seconds"
  );
  expect(base.minus({ milliseconds: 500 }).toRelative({ base, round: false })).toBe(
    "0.5 seconds ago"
  );

  expect(base.plus({ milliseconds: 500 }).toRelative({ base, rounding: "ceil" })).toBe(
    "in 1 second"
  );
  expect(base.minus({ milliseconds: 500 }).toRelative({ base, rounding: "ceil" })).toBe(
    "0 seconds ago"
  );

  expect(base.plus({ milliseconds: 500 }).toRelative({ base, rounding: "floor" })).toBe(
    "in 0 seconds"
  );
  expect(base.minus({ milliseconds: 500 }).toRelative({ base, rounding: "floor" })).toBe(
    "1 second ago"
  );

  expect(base.plus({ milliseconds: 500 }).toRelative({ base, rounding: "expand" })).toBe(
    "in 1 second"
  );
  expect(base.minus({ milliseconds: 500 }).toRelative({ base, rounding: "expand" })).toBe(
    "1 second ago"
  );

  expect(base.plus({ milliseconds: 500 }).toRelative({ base, rounding: "round" })).toBe(
    "in 1 second"
  );
  expect(base.minus({ milliseconds: 500 }).toRelative({ base, rounding: "round" })).toBe(
    "0 seconds ago"
  );
  expect(base.minus({ milliseconds: 501 }).toRelative({ base, rounding: "round" })).toBe(
    "1 second ago"
  );

  // Default trunc preserves +0 vs -0 sign
  expect(base.plus({ milliseconds: 500 }).toRelative({ base })).toBe("in 0 seconds");
  expect(base.minus({ milliseconds: 500 }).toRelative({ base })).toBe("0 seconds ago");
  expect(base.plus({ milliseconds: 1 }).toRelative({ base, round: false })).toBe("in 0 seconds");
  expect(base.minus({ milliseconds: 1 }).toRelative({ base, round: false })).toBe("0 seconds ago");
  expect(
    base.plus({ milliseconds: 1 }).toRelative({ base, round: false, rounding: "expand" })
  ).toBe("in 0.01 seconds");
  expect(
    base.minus({ milliseconds: 1 }).toRelative({ base, round: false, rounding: "expand" })
  ).toBe("0.01 seconds ago");
});

test("DateTime#toRelative auto-unit matches explicit smallest unit across rounding modes and locales", () => {
  const deltasMs = [-999, -501, -500, -499, -100, -1, 0, 1, 100, 499, 500, 501, 999];
  for (const locale of ["en-US", "en-GB", "fr-FR", "ja-JP"]) {
    const base = DateTime.fromISO("2024-06-15T12:00:00", { zone: "UTC", locale });
    for (const ms of deltasMs) {
      const dt = base.plus({ milliseconds: ms });
      for (const rounding of ROUNDINGS) {
        for (const round of [true, false]) {
          expect(dt.toRelative({ base, round, rounding, locale })).toBe(
            dt.toRelative({ base, round, rounding, locale, unit: "seconds" })
          );
        }
      }
    }
  }
});

test("DateTime#toRelative unit array preserves sub-smallest-unit deltas", () => {
  const base = DateTime.fromISO("2024-03-10T00:00:00", {
    zone: "America/New_York",
    locale: "en-US",
  });
  const units = ["days", "hours", "minutes"];

  expect(base.plus({ seconds: 45 }).toRelative({ base, unit: units, rounding: "round" })).toBe(
    "in 1 minute"
  );
  expect(base.minus({ seconds: 45 }).toRelative({ base, unit: units, rounding: "round" })).toBe(
    "1 minute ago"
  );
  expect(base.plus({ seconds: 30 }).toRelative({ base, unit: units, round: false })).toBe(
    "in 0.5 minutes"
  );
  expect(base.minus({ seconds: 30 }).toRelative({ base, unit: units, round: false })).toBe(
    "0.5 minutes ago"
  );
  expect(base.plus({ seconds: 30 }).toRelative({ base, unit: units })).toBe("in 0 minutes");
  expect(base.minus({ seconds: 30 }).toRelative({ base, unit: units })).toBe("0 minutes ago");

  for (const sec of [-59, -45, -30, -15, 0, 15, 30, 45, 59]) {
    const dt = base.plus({ seconds: sec });
    for (const rounding of ROUNDINGS) {
      for (const round of [true, false]) {
        expect(dt.toRelative({ base, unit: units, round, rounding })).toBe(
          dt.toRelative({ base, unit: "minutes", round, rounding })
        );
      }
    }
  }
});

test("DateTime#toRelative preserves exact zero, padding sign, and toRelativeCalendar behavior", () => {
  const base = DateTime.fromISO("2024-06-15T12:00:00", { zone: "UTC", locale: "en-US" });

  for (const rounding of ROUNDINGS) {
    for (const round of [true, false]) {
      expect(base.toRelative({ base, round, rounding })).toBe("in 0 seconds");
      expect(base.toRelative({ base, unit: ["days", "hours", "minutes"], round, rounding })).toBe(
        "in 0 minutes"
      );
    }
  }

  expect(base.plus({ milliseconds: 500 }).toRelative({ base, padding: 10 })).toBe("in 0 seconds");
  expect(base.minus({ milliseconds: 500 }).toRelative({ base, padding: 10 })).toBe("0 seconds ago");
  expect(
    base.plus({ milliseconds: 450 }).toRelative({ base, padding: 100, rounding: "round" })
  ).toBe("in 1 second");
  expect(
    base.minus({ milliseconds: 450 }).toRelative({ base, padding: 100, rounding: "round" })
  ).toBe("1 second ago");

  expect(base.plus({ minutes: 5 }).toRelativeCalendar({ base })).toBe("today");
  expect(base.minus({ minutes: 5 }).toRelativeCalendar({ base })).toBe("today");
});
