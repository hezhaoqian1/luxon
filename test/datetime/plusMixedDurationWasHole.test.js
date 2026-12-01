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

describe("DateTime#plus/minus clears stale wasHole when mixed duration shifts away from DST gap", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("clears wasHole on mixed calendar + time durations and fractional calendar units across DST gaps", () => {
        withFrozenSettings(nowTs, () => {
          // America/New_York spring-forward: 2024-03-10 02:00 -> 03:00 (-05:00 -> -04:00)
          const nyBefore = DateTime.fromISO("2024-03-09T02:30:00", { zone: "America/New_York" });
          expect(nyBefore.wasHole).toBe(false);

          const plusDayAndHours = nyBefore.plus({ days: 1, hours: 2 });
          expect(plusDayAndHours.toISO()).toBe("2024-03-10T05:30:00.000-04:00");
          expect(plusDayAndHours.wasHole).toBe(false);

          const plusDayMinusHours = nyBefore.plus({ days: 1, hours: -2 });
          expect(plusDayMinusHours.toISO()).toBe("2024-03-10T00:30:00.000-05:00");
          expect(plusDayMinusHours.wasHole).toBe(false);

          const plusDayAndMinutes = nyBefore.plus({ days: 1, minutes: 30 });
          expect(plusDayAndMinutes.toISO()).toBe("2024-03-10T04:00:00.000-04:00");
          expect(plusDayAndMinutes.wasHole).toBe(false);

          const plusDayAnd1ms = nyBefore.plus({ days: 1, milliseconds: 1 });
          expect(plusDayAnd1ms.toISO()).toBe("2024-03-10T03:30:00.001-04:00");
          expect(plusDayAnd1ms.wasHole).toBe(false);

          const plusDayMinus1ms = nyBefore.plus({ days: 1, milliseconds: -1 });
          expect(plusDayMinus1ms.toISO()).toBe("2024-03-10T03:29:59.999-04:00");
          expect(plusDayMinus1ms.wasHole).toBe(false);

          const plusFractionalDays = nyBefore.plus({ days: 1.5 });
          expect(plusFractionalDays.toISO()).toBe("2024-03-10T15:30:00.000-04:00");
          expect(plusFractionalDays.wasHole).toBe(false);

          const nyWeekBefore = DateTime.fromISO("2024-03-03T02:30:00", {
            zone: "America/New_York",
          });
          const plusWeekAndHour = nyWeekBefore.plus({ weeks: 1, hours: 1 });
          expect(plusWeekAndHour.toISO()).toBe("2024-03-10T04:30:00.000-04:00");
          expect(plusWeekAndHour.wasHole).toBe(false);

          const nyMonthBefore = DateTime.fromISO("2024-02-10T02:30:00", {
            zone: "America/New_York",
          });
          const plusMonthAndSec = nyMonthBefore.plus({ months: 1, seconds: 1 });
          expect(plusMonthAndSec.toISO()).toBe("2024-03-10T03:30:01.000-04:00");
          expect(plusMonthAndSec.wasHole).toBe(false);

          // DateTime#minus across the same DST gap
          const nyAfter = DateTime.fromISO("2024-03-11T02:30:00", { zone: "America/New_York" });
          const minusDayAndHours = nyAfter.minus({ days: 1, hours: 2 });
          expect(minusDayAndHours.toISO()).toBe("2024-03-10T00:30:00.000-05:00");
          expect(minusDayAndHours.wasHole).toBe(false);

          const minusFractionalDays = nyAfter.minus({ days: 1.5 });
          expect(minusFractionalDays.toISO()).toBe("2024-03-09T14:30:00.000-05:00");
          expect(minusFractionalDays.wasHole).toBe(false);

          // Southern Hemisphere midnight spring-forward: America/Santiago (2024-09-08 00:00 -> 01:00)
          const clBefore = DateTime.fromISO("2024-09-07T00:30:00", { zone: "America/Santiago" });
          const clMixed = clBefore.plus({ days: 1, hours: 2 });
          expect(clMixed.toISO()).toBe("2024-09-08T03:30:00.000-03:00");
          expect(clMixed.wasHole).toBe(false);

          const clFrac = clBefore.plus({ days: 1.5 });
          expect(clFrac.toISO()).toBe("2024-09-08T13:30:00.000-03:00");
          expect(clFrac.wasHole).toBe(false);

          const clAfter = DateTime.fromISO("2024-09-09T00:30:00", { zone: "America/Santiago" });
          const clMinusMixed = clAfter.minus({ days: 1, hours: 2 });
          expect(clMinusMixed.toISO()).toBe("2024-09-07T22:30:00.000-04:00");
          expect(clMinusMixed.wasHole).toBe(false);

          // 30-minute spring-forward: Australia/Lord_Howe (2024-10-06 02:00 -> 02:30)
          const lhBefore = DateTime.fromISO("2024-10-05T02:15:00", {
            zone: "Australia/Lord_Howe",
          });
          const lhMixed = lhBefore.plus({ days: 1, minutes: 30 });
          expect(lhMixed.toISO()).toBe("2024-10-06T03:15:00.000+11:00");
          expect(lhMixed.wasHole).toBe(false);

          // 2-hour spring-forward: Antarctica/Troll (2024-03-31 01:00 -> 03:00)
          const trollBefore = DateTime.fromISO("2024-03-30T01:30:00", {
            zone: "Antarctica/Troll",
          });
          const trollMixed = trollBefore.plus({ days: 1, hours: 1 });
          expect(trollMixed.toISO()).toBe("2024-03-31T04:30:00.000+02:00");
          expect(trollMixed.wasHole).toBe(false);
        });
      });

      test("preserves wasHole: true when calendar shift lands directly on a DST gap with zero elapsed time shift", () => {
        withFrozenSettings(nowTs, () => {
          const nyBefore = DateTime.fromISO("2024-03-09T02:30:00", { zone: "America/New_York" });
          const nyHole = nyBefore.plus({ days: 1 });
          expect(nyHole.toISO()).toBe("2024-03-10T03:30:00.000-04:00");
          expect(nyHole.wasHole).toBe(true);

          // Zero time units (millisToAdd === 0) stays on the hole
          expect(nyBefore.plus({ days: 1, hours: 0 }).wasHole).toBe(true);
          expect(nyBefore.plus({ days: 1, hours: 1, minutes: -60 }).wasHole).toBe(true);

          // Backward calendar shift landing on a hole preserves wasHole: true
          const nyAfter = DateTime.fromISO("2024-03-11T02:30:00", { zone: "America/New_York" });
          const nyBackHole = nyAfter.minus({ days: 1 });
          expect(nyBackHole.toISO()).toBe("2024-03-10T03:30:00.000-04:00");
          expect(nyBackHole.wasHole).toBe(true);

          // Southern Hemisphere / 30-min / 2-hour pure calendar shifts onto DST gaps keep wasHole: true
          const clHole = DateTime.fromISO("2024-09-07T00:30:00", {
            zone: "America/Santiago",
          }).plus({ days: 1 });
          expect(clHole.toISO()).toBe("2024-09-08T01:30:00.000-03:00");
          expect(clHole.wasHole).toBe(true);

          const lhHole = DateTime.fromISO("2024-10-05T02:15:00", {
            zone: "Australia/Lord_Howe",
          }).plus({ days: 1 });
          expect(lhHole.toISO()).toBe("2024-10-06T02:45:00.000+11:00");
          expect(lhHole.wasHole).toBe(true);

          const trollHole = DateTime.fromISO("2024-03-30T01:30:00", {
            zone: "Antarctica/Troll",
          }).plus({ days: 1 });
          expect(trollHole.toISO()).toBe("2024-03-31T03:30:00.000+02:00");
          expect(trollHole.wasHole).toBe(true);

          // Pure time shift (no calendar gap landing) keeps wasHole: false
          const pureTime = DateTime.fromISO("2024-03-10T01:30:00", {
            zone: "America/New_York",
          }).plus({ hours: 1 });
          expect(pureTime.toISO()).toBe("2024-03-10T03:30:00.000-04:00");
          expect(pureTime.wasHole).toBe(false);

          // Subsequent math on a hole instant drops wasHole
          expect(nyHole.plus(0).wasHole).toBe(false);
          expect(nyHole.plus({ minutes: 10 }).wasHole).toBe(false);
        });
      });
    });
  }
});
