/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";
import { InvalidDateTimeError, InvalidUnitError } from "../../src/errors";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const SUBDAY_UNIT_MS = {
  hour: 3_600_000,
  hours: 3_600_000,
  minute: 60_000,
  minutes: 60_000,
  second: 1_000,
  seconds: 1_000,
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

function expectConsistentBounds(dt, unit, opts) {
  const s = dt.startOf(unit, opts);
  const e = dt.endOf(unit, opts);

  expect(s.isValid).toBe(true);
  expect(e.isValid).toBe(true);
  expect(s.toMillis()).toBeLessThanOrEqual(dt.toMillis());
  expect(e.toMillis()).toBeGreaterThanOrEqual(dt.toMillis());

  expect(s.offset).toBe(s.zone.offset(s.toMillis()));
  expect(e.offset).toBe(e.zone.offset(e.toMillis()));
  expect(Object.is(s.offset, -0)).toBe(false);
  expect(Object.is(e.offset, -0)).toBe(false);

  const subdayMs = SUBDAY_UNIT_MS[String(unit).toLowerCase()];
  if (subdayMs !== undefined) {
    expect(s.offset).toBe(dt.offset);
    expect(e.offset).toBe(dt.offset);
    expect(e.toMillis() - s.toMillis()).toBeLessThan(subdayMs);
  }

  expect(s.startOf(unit, opts).toMillis()).toBe(s.toMillis());
  expect(e.endOf(unit, opts).toMillis()).toBe(e.toMillis());
  return { start: s, end: e };
}

describe("DateTime#startOf and #endOf across DST and timezone transitions", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("midnight 00:00 fall-back fold (America/Havana day/month, Antarctica/Vostok week)", () => {
        withFrozenNow(nowTs, () => {
          const havanaNov1 = DateTime.fromISO("2020-11-01T12:00:00[America/Havana]", {
            setZone: true,
          });
          const havanaOct31 = DateTime.fromISO("2020-10-31T12:00:00[America/Havana]", {
            setZone: true,
          });
          const nov1FirstMidnightMs = Date.UTC(2020, 10, 1, 4, 0, 0);

          const nov1Day = expectConsistentBounds(havanaNov1, "day");
          expect(nov1Day.start.toISO({ extendedZone: true })).toBe(
            "2020-11-01T00:00:00.000-04:00[America/Havana]"
          );
          expect(nov1Day.start.toMillis()).toBe(nov1FirstMidnightMs);

          const nov1Month = expectConsistentBounds(havanaNov1, "month");
          expect(nov1Month.start.toISO({ extendedZone: true })).toBe(
            "2020-11-01T00:00:00.000-04:00[America/Havana]"
          );
          expect(nov1Month.start.toMillis()).toBe(nov1FirstMidnightMs);

          const oct31Day = expectConsistentBounds(havanaOct31, "day");
          expect(oct31Day.end.toISO({ extendedZone: true })).toBe(
            "2020-10-31T23:59:59.999-04:00[America/Havana]"
          );
          expect(oct31Day.end.toMillis()).toBe(nov1FirstMidnightMs - 1);

          const oct31Month = expectConsistentBounds(havanaOct31, "month");
          expect(oct31Month.end.toISO({ extendedZone: true })).toBe(
            "2020-10-31T23:59:59.999-04:00[America/Havana]"
          );
          expect(oct31Month.end.toMillis()).toBe(nov1FirstMidnightMs - 1);

          // Antarctica/Vostok 2023-12-18 (Monday) falls back 2h from +07:00 to +05:00 at 00:00
          const vostokMon = DateTime.fromISO("2023-12-18T12:00:00[Antarctica/Vostok]", {
            setZone: true,
          });
          const vostokSun = DateTime.fromISO("2023-12-17T12:00:00[Antarctica/Vostok]", {
            setZone: true,
          });
          const vostokMonFirstMidnightMs = Date.UTC(2023, 11, 17, 17, 0, 0);

          const monWeek = expectConsistentBounds(vostokMon, "week");
          expect(monWeek.start.toISO({ extendedZone: true })).toBe(
            "2023-12-18T00:00:00.000+07:00[Antarctica/Vostok]"
          );
          expect(monWeek.start.toMillis()).toBe(vostokMonFirstMidnightMs);

          const sunWeek = expectConsistentBounds(vostokSun, "week");
          expect(sunWeek.end.toISO({ extendedZone: true })).toBe(
            "2023-12-17T23:59:59.999+07:00[Antarctica/Vostok]"
          );
          expect(sunWeek.end.toMillis()).toBe(vostokMonFirstMidnightMs - 1);
        });
      });

      test("discontinuous 00:01 AM fall-back days (America/Moncton, America/St_Johns)", () => {
        withFrozenNow(nowTs, () => {
          // America/Moncton: 2006-10-29T00:00:59.999-03:00 falls back to 2006-10-28T23:01:00-04:00
          const moncton28First = DateTime.fromISO("2006-10-28T12:00:00-03:00[America/Moncton]", {
            setZone: true,
          });
          const moncton28Second = DateTime.fromISO("2006-10-28T23:30:00-04:00[America/Moncton]", {
            setZone: true,
          });
          const moncton29Early = DateTime.fromISO("2006-10-29T00:00:30-03:00[America/Moncton]", {
            setZone: true,
          });
          const moncton29Main = DateTime.fromISO("2006-10-29T12:00:00-04:00[America/Moncton]", {
            setZone: true,
          });

          const expectedMoncton28End = "2006-10-28T23:59:59.999-04:00[America/Moncton]";
          const expectedMoncton29Start = "2006-10-29T00:00:00.000-03:00[America/Moncton]";

          expect(
            expectConsistentBounds(moncton28First, "day").end.toISO({ extendedZone: true })
          ).toBe(expectedMoncton28End);
          expect(
            expectConsistentBounds(moncton28Second, "day").end.toISO({ extendedZone: true })
          ).toBe(expectedMoncton28End);
          expect(
            expectConsistentBounds(moncton29Early, "day").start.toISO({ extendedZone: true })
          ).toBe(expectedMoncton29Start);
          expect(
            expectConsistentBounds(moncton29Main, "day").start.toISO({ extendedZone: true })
          ).toBe(expectedMoncton29Start);

          // America/St_Johns: 2009-11-01T00:00:59.999-02:30 falls back to 2009-10-31T23:01:00-03:30
          const stJohnsOct31First = DateTime.fromISO(
            "2009-10-31T12:00:00-02:30[America/St_Johns]",
            { setZone: true }
          );
          const stJohnsOct31Second = DateTime.fromISO(
            "2009-10-31T23:30:00-03:30[America/St_Johns]",
            { setZone: true }
          );
          const stJohnsNov1Early = DateTime.fromISO("2009-11-01T00:00:30-02:30[America/St_Johns]", {
            setZone: true,
          });
          const stJohnsNov1Main = DateTime.fromISO("2009-11-01T12:00:00-03:30[America/St_Johns]", {
            setZone: true,
          });

          const expectedStJohnsOct31End = "2009-10-31T23:59:59.999-03:30[America/St_Johns]";
          const expectedStJohnsNov1Start = "2009-11-01T00:00:00.000-02:30[America/St_Johns]";

          for (const unit of ["day", "month"]) {
            expect(
              expectConsistentBounds(stJohnsOct31First, unit).end.toISO({ extendedZone: true })
            ).toBe(expectedStJohnsOct31End);
            expect(
              expectConsistentBounds(stJohnsOct31Second, unit).end.toISO({ extendedZone: true })
            ).toBe(expectedStJohnsOct31End);
            expect(
              expectConsistentBounds(stJohnsNov1Early, unit).start.toISO({ extendedZone: true })
            ).toBe(expectedStJohnsNov1Start);
            expect(
              expectConsistentBounds(stJohnsNov1Main, unit).start.toISO({ extendedZone: true })
            ).toBe(expectedStJohnsNov1Start);
          }
        });
      });

      test("half-hour, non-hour, and standard DST transitions on hour/minute units", () => {
        withFrozenNow(nowTs, () => {
          // Australia/Lord_Howe 30-min fall-back fold: 01:59:59.999+11:00 -> 01:30:00+10:30
          const lhFoldEarly = DateTime.fromISO("2023-04-02T01:15:00+11:00[Australia/Lord_Howe]", {
            setZone: true,
            locale: "en-US",
          });
          const lhFoldEarlyOverlap = DateTime.fromISO(
            "2023-04-02T01:45:00+11:00[Australia/Lord_Howe]",
            { setZone: true, locale: "en-US" }
          );
          const lhFoldLate = DateTime.fromISO("2023-04-02T01:45:00+10:30[Australia/Lord_Howe]", {
            setZone: true,
            locale: "en-US",
          });
          for (const dt of [lhFoldEarly, lhFoldEarlyOverlap]) {
            const early = expectConsistentBounds(dt, "hour");
            expect(early.start.toISO({ extendedZone: true })).toBe(
              "2023-04-02T01:00:00.000+11:00[Australia/Lord_Howe]"
            );
            expect(early.end.toISO({ extendedZone: true })).toBe(
              "2023-04-02T01:59:59.999+11:00[Australia/Lord_Howe]"
            );
            expect(early.end.toMillis() - early.start.toMillis()).toBe(60 * 60_000 - 1);
            expect(dt.hasSame(dt, "hour")).toBe(true);
          }
          const lhEarlyBounds = expectConsistentBounds(lhFoldEarly, "hour");
          const lhLateBounds = expectConsistentBounds(lhFoldLate, "hour");
          expect(lhLateBounds.start.toISO({ extendedZone: true })).toBe(
            "2023-04-02T01:30:00.000+10:30[Australia/Lord_Howe]"
          );
          expect(lhLateBounds.end.toISO({ extendedZone: true })).toBe(
            "2023-04-02T01:59:59.999+10:30[Australia/Lord_Howe]"
          );
          expect(lhLateBounds.end.toMillis() - lhLateBounds.start.toMillis()).toBe(30 * 60_000 - 1);
          expect(lhEarlyBounds.end.toMillis() + 1).toBe(lhLateBounds.start.toMillis());
          expect(Interval.fromDateTimes(lhFoldEarly, lhFoldLate).count("hours")).toBe(2);
          expect(Interval.fromDateTimes(lhEarlyBounds.start, lhLateBounds.end).count("hours")).toBe(
            2
          );
          expect(lhFoldEarly.toRelativeCalendar({ base: lhFoldLate, unit: "hours" })).toBe(
            "1 hour ago"
          );
          expect(lhFoldLate.hasSame(lhFoldLate, "hour")).toBe(true);
          expect(lhFoldEarly.hasSame(lhFoldLate, "hour")).toBe(false);
          expect(lhFoldEarly.hasSame(lhFoldLate, "day")).toBe(true);

          // Australia/Lord_Howe 30-min spring-forward gap: 01:59:59.999+10:30 -> 02:30:00+11:00
          const lhGapBefore = DateTime.fromISO("2026-10-04T01:30:00+10:30[Australia/Lord_Howe]", {
            setZone: true,
          });
          const lhGapAfter = DateTime.fromISO("2026-10-04T02:30:00+11:00[Australia/Lord_Howe]", {
            setZone: true,
          });
          const lhBeforeBounds = expectConsistentBounds(lhGapBefore, "hour");
          expect(lhBeforeBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-10-04T01:00:00.000+10:30[Australia/Lord_Howe]"
          );
          expect(lhBeforeBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-10-04T01:59:59.999+10:30[Australia/Lord_Howe]"
          );
          const lhAfterBounds = expectConsistentBounds(lhGapAfter, "hour");
          expect(lhAfterBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-10-04T02:30:00.000+11:00[Australia/Lord_Howe]"
          );
          expect(lhAfterBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-10-04T02:59:59.999+11:00[Australia/Lord_Howe]"
          );

          // America/New_York 1h fall-back fold: 01:59:59.999-04:00 -> 01:00:00-05:00
          const nyEarly = DateTime.fromISO("2020-11-01T01:15:00-04:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          });
          const nyLate = DateTime.fromISO("2020-11-01T01:30:00-05:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          });
          const nyEarlyBounds = expectConsistentBounds(nyEarly, "hour");
          expect(nyEarlyBounds.start.toISO({ extendedZone: true })).toBe(
            "2020-11-01T01:00:00.000-04:00[America/New_York]"
          );
          expect(nyEarlyBounds.end.toISO({ extendedZone: true })).toBe(
            "2020-11-01T01:59:59.999-04:00[America/New_York]"
          );
          expect(nyEarlyBounds.end.toMillis() - nyEarlyBounds.start.toMillis()).toBe(
            60 * 60_000 - 1
          );
          const nyLateBounds = expectConsistentBounds(nyLate, "hour");
          expect(nyLateBounds.start.toISO({ extendedZone: true })).toBe(
            "2020-11-01T01:00:00.000-05:00[America/New_York]"
          );
          expect(nyLateBounds.end.toISO({ extendedZone: true })).toBe(
            "2020-11-01T01:59:59.999-05:00[America/New_York]"
          );
          expect(nyLateBounds.end.toMillis() - nyLateBounds.start.toMillis()).toBe(60 * 60_000 - 1);
          expect(nyEarlyBounds.end.toMillis() + 1).toBe(nyLateBounds.start.toMillis());
          expect(Interval.fromDateTimes(nyEarly, nyLate).count("hours")).toBe(2);
          expect(Interval.fromDateTimes(nyEarlyBounds.start, nyLateBounds.end).count("hours")).toBe(
            2
          );
          expect(nyEarly.toRelativeCalendar({ base: nyLate, unit: "hours" })).toBe("1 hour ago");
          expect(nyLate.toRelativeCalendar({ base: nyEarly, unit: "hours" })).toBe("in 1 hour");
          expect(nyEarly.hasSame(nyEarly, "hour")).toBe(true);
          expect(nyLate.hasSame(nyLate, "hour")).toBe(true);
          expect(nyEarly.hasSame(nyLate, "hour")).toBe(false);
          expect(nyEarly.hasSame(nyLate, "day")).toBe(true);

          // Pacific/Chatham non-hour-aligned spring-forward: 02:44:59.999+12:45 -> 03:45:00+13:45
          const chathamBefore = DateTime.fromISO("2026-09-27T02:30:00+12:45[Pacific/Chatham]", {
            setZone: true,
          });
          const chathamAfter = DateTime.fromISO("2026-09-27T03:45:00+13:45[Pacific/Chatham]", {
            setZone: true,
          });
          const chathamBeforeBounds = expectConsistentBounds(chathamBefore, "hour");
          expect(chathamBeforeBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-09-27T02:00:00.000+12:45[Pacific/Chatham]"
          );
          expect(chathamBeforeBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-09-27T02:44:59.999+12:45[Pacific/Chatham]"
          );
          const chathamAfterBounds = expectConsistentBounds(chathamAfter, "hour");
          expect(chathamAfterBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-09-27T03:45:00.000+13:45[Pacific/Chatham]"
          );
          expect(chathamAfterBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-09-27T03:59:59.999+13:45[Pacific/Chatham]"
          );

          // Pacific/Chatham non-hour-aligned fall-back: 03:44:59.999+13:45 -> 02:45:00+12:45
          const chathamFallH2Early = DateTime.fromISO(
            "2026-04-05T02:50:00+13:45[Pacific/Chatham]",
            { setZone: true }
          );
          const chathamFallH3Early = DateTime.fromISO(
            "2026-04-05T03:15:00+13:45[Pacific/Chatham]",
            { setZone: true }
          );
          const chathamFallH2Late = DateTime.fromISO("2026-04-05T02:50:00+12:45[Pacific/Chatham]", {
            setZone: true,
          });
          const chathamFallH3Late = DateTime.fromISO("2026-04-05T03:15:00+12:45[Pacific/Chatham]", {
            setZone: true,
          });
          const chathamH2EarlyBounds = expectConsistentBounds(chathamFallH2Early, "hour");
          expect(chathamH2EarlyBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-04-05T02:00:00.000+13:45[Pacific/Chatham]"
          );
          expect(chathamH2EarlyBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-04-05T02:59:59.999+13:45[Pacific/Chatham]"
          );
          const chathamH3EarlyBounds = expectConsistentBounds(chathamFallH3Early, "hour");
          expect(chathamH3EarlyBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-04-05T03:00:00.000+13:45[Pacific/Chatham]"
          );
          expect(chathamH3EarlyBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-04-05T03:44:59.999+13:45[Pacific/Chatham]"
          );
          expect(chathamH3EarlyBounds.end.toMillis() - chathamH3EarlyBounds.start.toMillis()).toBe(
            45 * 60_000 - 1
          );
          const chathamH2LateBounds = expectConsistentBounds(chathamFallH2Late, "hour");
          expect(chathamH2LateBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-04-05T02:45:00.000+12:45[Pacific/Chatham]"
          );
          expect(chathamH2LateBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-04-05T02:59:59.999+12:45[Pacific/Chatham]"
          );
          expect(chathamH2LateBounds.end.toMillis() - chathamH2LateBounds.start.toMillis()).toBe(
            15 * 60_000 - 1
          );
          const chathamH3LateBounds = expectConsistentBounds(chathamFallH3Late, "hour");
          expect(chathamH3LateBounds.start.toISO({ extendedZone: true })).toBe(
            "2026-04-05T03:00:00.000+12:45[Pacific/Chatham]"
          );
          expect(chathamH3LateBounds.end.toISO({ extendedZone: true })).toBe(
            "2026-04-05T03:59:59.999+12:45[Pacific/Chatham]"
          );
          expect(chathamH2EarlyBounds.end.toMillis() + 1).toBe(
            chathamH3EarlyBounds.start.toMillis()
          );
          expect(chathamH3EarlyBounds.end.toMillis() + 1).toBe(
            chathamH2LateBounds.start.toMillis()
          );
          expect(chathamH2LateBounds.end.toMillis() + 1).toBe(chathamH3LateBounds.start.toMillis());

          // America/Moncton 00:01 AM fall-back: 2006-10-29T00:00:59.999-03:00 -> 2006-10-28T23:01:00-04:00
          const moncton00Early = DateTime.fromISO("2006-10-29T00:00:30-03:00[America/Moncton]", {
            setZone: true,
          });
          const moncton23Late = DateTime.fromISO("2006-10-28T23:30:00-04:00[America/Moncton]", {
            setZone: true,
          });
          const moncton00Late = DateTime.fromISO("2006-10-29T00:00:30-04:00[America/Moncton]", {
            setZone: true,
          });
          const moncton00EarlyBounds = expectConsistentBounds(moncton00Early, "hour");
          expect(moncton00EarlyBounds.start.toISO({ extendedZone: true })).toBe(
            "2006-10-29T00:00:00.000-03:00[America/Moncton]"
          );
          expect(moncton00EarlyBounds.end.toISO({ extendedZone: true })).toBe(
            "2006-10-29T00:00:59.999-03:00[America/Moncton]"
          );
          expect(moncton00EarlyBounds.end.toMillis() - moncton00EarlyBounds.start.toMillis()).toBe(
            60_000 - 1
          );
          const moncton23LateBounds = expectConsistentBounds(moncton23Late, "hour");
          expect(moncton23LateBounds.start.toISO({ extendedZone: true })).toBe(
            "2006-10-28T23:01:00.000-04:00[America/Moncton]"
          );
          expect(moncton23LateBounds.end.toISO({ extendedZone: true })).toBe(
            "2006-10-28T23:59:59.999-04:00[America/Moncton]"
          );
          expect(moncton23LateBounds.end.toMillis() - moncton23LateBounds.start.toMillis()).toBe(
            59 * 60_000 - 1
          );
          const moncton00LateBounds = expectConsistentBounds(moncton00Late, "hour");
          expect(moncton00LateBounds.start.toISO({ extendedZone: true })).toBe(
            "2006-10-29T00:00:00.000-04:00[America/Moncton]"
          );
          expect(moncton00LateBounds.end.toISO({ extendedZone: true })).toBe(
            "2006-10-29T00:59:59.999-04:00[America/Moncton]"
          );
          expect(moncton00LateBounds.end.toMillis() - moncton00LateBounds.start.toMillis()).toBe(
            60 * 60_000 - 1
          );
          expect(moncton00EarlyBounds.end.toMillis() + 1).toBe(
            moncton23LateBounds.start.toMillis()
          );
          expect(moncton23LateBounds.end.toMillis() + 1).toBe(moncton00LateBounds.start.toMillis());

          // America/Havana 1925 sub-minute spring-forward: 11:59:59.999-05:29:36 -> 12:29:36-05:00
          const havanaSubMin = DateTime.fromISO("1925-07-19T12:29:36-05:00[America/Havana]", {
            setZone: true,
          });
          const havanaSubMinMid = DateTime.fromISO(
            "1925-07-19T12:29:45.500-05:00[America/Havana]",
            { setZone: true }
          );
          for (const dt of [havanaSubMin, havanaSubMinMid]) {
            const { start, end } = expectConsistentBounds(dt, "minute");
            expect(start.toISO({ extendedZone: true })).toBe(
              "1925-07-19T12:29:36.000-05:00[America/Havana]"
            );
            expect(end.toISO({ extendedZone: true })).toBe(
              "1925-07-19T12:29:59.999-05:00[America/Havana]"
            );
          }
        });
      });

      test("endOf does not jump an extra day or year when +1 unit falls into a cross-boundary gap", () => {
        withFrozenNow(nowTs, () => {
          // America/Nuuk springs forward 2024-03-30T23:00 -> 2024-03-31T00:00
          const nuuk = DateTime.fromISO("2024-03-29T23:30:00[America/Nuuk]", { setZone: true });
          const nuukDay = expectConsistentBounds(nuuk, "day");
          expect(nuukDay.end.toISO({ extendedZone: true })).toBe(
            "2024-03-29T23:59:59.999-02:00[America/Nuuk]"
          );
          expect(nuukDay.end.toMillis()).toBe(Date.UTC(2024, 2, 30, 1, 59, 59, 999));

          // Pacific/Kiritimati skipped 1994-12-31 completely (1994-12-30 -> 1995-01-01)
          const kiritimati = DateTime.fromISO("1993-12-31T12:00:00[Pacific/Kiritimati]", {
            setZone: true,
          });
          const kiritimatiYear = expectConsistentBounds(kiritimati, "year");
          expect(kiritimatiYear.end.toISO({ extendedZone: true })).toBe(
            "1993-12-31T23:59:59.999-10:00[Pacific/Kiritimati]"
          );

          // Africa/Bissau sprang forward 1911-12-31T23:57:40 -> 1912-01-01T00:00:00
          const bissau = DateTime.fromISO("1910-12-31T23:59:59.999[Africa/Bissau]", {
            setZone: true,
          });
          const bissauYear = expectConsistentBounds(bissau, "year");
          expect(bissauYear.end.year).toBe(1910);
          expect(bissauYear.end.month).toBe(12);
          expect(bissauYear.end.day).toBe(31);
          expect(bissauYear.end.endOf("year").toMillis()).toBe(bissauYear.end.toMillis());
        });
      });

      test("spring-forward gap straddling midnight (America/Toronto & America/Nassau 1919-03-30/31 day & week)", () => {
        withFrozenNow(nowTs, () => {
          // 1919-03-30 (Sunday) 23:29:59.999-05:00 springs forward 1h to 1919-03-31 (Monday) 00:30:00.000-04:00
          const transitionMs = -1601753400000;

          for (const tz of ["America/Toronto", "America/Nassau"]) {
            const sunLast = DateTime.fromMillis(transitionMs - 1, { zone: tz });
            const sunNoon = DateTime.fromISO(`1919-03-30T12:00:00[${tz}]`, { setZone: true });
            const monFirst = DateTime.fromMillis(transitionMs, { zone: tz });
            const monNoon = DateTime.fromISO(`1919-03-31T12:00:00[${tz}]`, { setZone: true });

            const expectedSunEndIso = `1919-03-30T23:29:59.999-05:00[${tz}]`;
            const expectedMonStartIso = `1919-03-31T00:30:00.000-04:00[${tz}]`;

            for (const unit of ["day", "week"]) {
              for (const sunDt of [sunLast, sunNoon]) {
                const { end } = expectConsistentBounds(sunDt, unit);
                expect(end.toISO({ extendedZone: true })).toBe(expectedSunEndIso);
                expect(end.toMillis()).toBe(transitionMs - 1);
              }

              for (const monDt of [monFirst, monNoon]) {
                const { start } = expectConsistentBounds(monDt, unit);
                expect(start.toISO({ extendedZone: true })).toBe(expectedMonStartIso);
                expect(start.toMillis()).toBe(transitionMs);
              }
            }
          }
        });
      });

      test("preserves midnight spring-forward startOf and handles quarter, useLocaleWeeks, millisecond, and errors", () => {
        withFrozenNow(nowTs, () => {
          // America/Sao_Paulo 2017-10-15 sprang forward 00:00 -> 01:00
          const saoPaulo = DateTime.fromISO("2017-10-15T12:00:00[America/Sao_Paulo]", {
            setZone: true,
          });
          const spDay = expectConsistentBounds(saoPaulo, "day");
          expect(spDay.start.toISO({ extendedZone: true })).toBe(
            "2017-10-15T01:00:00.000-02:00[America/Sao_Paulo]"
          );

          // quarter
          const q2 = DateTime.fromISO("2024-05-15T12:34:56.789[America/New_York]", {
            setZone: true,
          });
          const q2Bounds = expectConsistentBounds(q2, "quarter");
          expect(q2Bounds.start.toISO({ extendedZone: true })).toBe(
            "2024-04-01T00:00:00.000-04:00[America/New_York]"
          );
          expect(q2Bounds.end.toISO({ extendedZone: true })).toBe(
            "2024-06-30T23:59:59.999-04:00[America/New_York]"
          );

          // useLocaleWeeks on Sunday midnight fold (en-US week starts Sunday 2020-11-01)
          const havanaSun = DateTime.fromISO("2020-11-01T12:00:00[America/Havana]", {
            setZone: true,
            locale: "en-US",
          });
          const havanaSat = DateTime.fromISO("2020-10-31T12:00:00[America/Havana]", {
            setZone: true,
            locale: "en-US",
          });
          const localeWeekSun = expectConsistentBounds(havanaSun, "week", {
            useLocaleWeeks: true,
          });
          expect(localeWeekSun.start.toISO({ extendedZone: true })).toBe(
            "2020-11-01T00:00:00.000-04:00[America/Havana]"
          );
          const localeWeekSat = expectConsistentBounds(havanaSat, "week", {
            useLocaleWeeks: true,
          });
          expect(localeWeekSat.end.toISO({ extendedZone: true })).toBe(
            "2020-10-31T23:59:59.999-04:00[America/Havana]"
          );

          // millisecond is a no-op
          const msBounds = expectConsistentBounds(q2, "millisecond");
          expect(msBounds.start.toMillis()).toBe(q2.toMillis());
          expect(msBounds.end.toMillis()).toBe(q2.toMillis());

          // invalid DateTime preserves invalidity
          const inv = DateTime.invalid("because");
          expect(inv.startOf("day").isValid).toBe(false);
          expect(inv.endOf("day").isValid).toBe(false);

          // invalid units throw InvalidUnitError
          expect(() => q2.startOf("splork")).toThrow(InvalidUnitError);
          expect(() => q2.endOf("splork")).toThrow(InvalidUnitError);
          expect(() => q2.startOf("")).toThrow(InvalidUnitError);
          expect(() => q2.endOf("")).toThrow(InvalidUnitError);
        });
      });

      test("startOf/endOf overflowing ±8.64e15 honors Settings.throwOnInvalid and forbids |ts| > 8.64e15 in FixedOffsetZone", () => {
        withFrozenNow(nowTs, () => {
          const maxUtc = DateTime.fromMillis(8.64e15, { zone: "UTC" });
          const maxNy = DateTime.fromMillis(8.64e15, { zone: "America/New_York" });
          const minUtc = DateTime.fromMillis(-8.64e15, { zone: "UTC" });
          const minUtcPlus2 = DateTime.fromMillis(-8.64e15, { zone: "UTC+2" });
          const maxUtcMinus2 = DateTime.fromMillis(8.64e15, { zone: "UTC-2" });
          const minTokyo = DateTime.fromMillis(-8.64e15, { zone: "Asia/Tokyo" });

          for (const dt of [maxUtc, maxNy, minUtc, minUtcPlus2, maxUtcMinus2, minTokyo]) {
            expect(dt.isValid).toBe(true);
          }

          const overflowOps = [
            () => maxUtc.endOf("day"),
            () => maxUtc.endOf("hour"),
            () => maxNy.endOf("hour"),
            () => maxNy.endOf("day"),
            () => minUtc.startOf("month"),
            () => minUtc.startOf("week"),
            () => minUtcPlus2.startOf("day"),
            () => maxUtcMinus2.endOf("day"),
            () => maxUtcMinus2.endOf("hour"),
            () => minTokyo.startOf("day"),
            () => minTokyo.startOf("hour"),
          ];

          withThrowOnInvalid(false, () => {
            for (const op of overflowOps) {
              const res = op();
              expect(res.isValid).toBe(false);
            }
            // -8.64e15 is -271821-04-20T00:00:00.000Z (already exact start of day in UTC)
            const minUtcDayStart = minUtc.startOf("day");
            expect(minUtcDayStart.isValid).toBe(true);
            expect(minUtcDayStart.toMillis()).toBe(-8.64e15);
          });

          withThrowOnInvalid(true, () => {
            for (const op of overflowOps) {
              expect(op).toThrow(InvalidDateTimeError);
            }
            expect(minUtc.startOf("day").toMillis()).toBe(-8.64e15);
          });
        });
      });
    });
  }
});
