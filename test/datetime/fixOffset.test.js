/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.resetCaches();
  }
}

function expectSelfConsistent(dt, zone) {
  expect(dt.isValid).toBe(true);
  expect(dt.offset).toBe(dt.zone.offset(dt.toMillis()));
  const roundTripped = DateTime.fromMillis(dt.toMillis(), { zone });
  expect(roundTripped.toMillis()).toBe(dt.toMillis());
  expect(roundTripped.toISO()).toBe(dt.toISO());
}

describe("fixOffset multi-step convergence on valid unambiguous local times", () => {
  const normalCases = [
    {
      name: "Pacific/Apia 2011-04-02T12:00:00 (offset changed from -10/-11 to +13/+14)",
      zone: "Pacific/Apia",
      input: { year: 2011, month: 4, day: 2, hour: 12, minute: 0, second: 0, millisecond: 0 },
      expectedMs: 1301785200000,
      expectedOffset: -660,
      expectedISO: "2011-04-02T12:00:00.000-11:00",
    },
    {
      name: "Asia/Almaty 2004-03-28T01:30:00 (historical DST transition boundary)",
      zone: "Asia/Almaty",
      input: { year: 2004, month: 3, day: 28, hour: 1, minute: 30, second: 0, millisecond: 0 },
      expectedMs: 1080415800000,
      expectedOffset: 360,
      expectedISO: "2004-03-28T01:30:00.000+06:00",
    },
    {
      name: "Australia/Lord_Howe 1981-03-01T00:30:00 (half-hour base offset shift)",
      zone: "Australia/Lord_Howe",
      input: { year: 1981, month: 3, day: 1, hour: 0, minute: 30, second: 0, millisecond: 0 },
      expectedMs: 352216800000,
      expectedOffset: 630,
      expectedISO: "1981-03-01T00:30:00.000+10:30",
    },
    {
      name: "Europe/London 1947-04-13T01:30:00 (double summer time history)",
      zone: "Europe/London",
      input: { year: 1947, month: 4, day: 13, hour: 1, minute: 30, second: 0, millisecond: 0 },
      expectedMs: -717031800000,
      expectedOffset: 60,
      expectedISO: "1947-04-13T01:30:00.000+01:00",
    },
  ];

  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    for (const tc of normalCases) {
      test(`DateTime.fromObject (${season} now): ${tc.name}`, () => {
        withFrozenNow(nowTs, () => {
          const dt = DateTime.fromObject(tc.input, { zone: tc.zone });
          expectSelfConsistent(dt, tc.zone);
          expect(dt.toMillis()).toBe(tc.expectedMs);
          expect(dt.offset).toBe(tc.expectedOffset);
          expect(dt.toISO()).toBe(tc.expectedISO);
          expect(dt.year).toBe(tc.input.year);
          expect(dt.month).toBe(tc.input.month);
          expect(dt.day).toBe(tc.input.day);
          expect(dt.hour).toBe(tc.input.hour);
          expect(dt.minute).toBe(tc.input.minute);
          expect(dt.second).toBe(tc.input.second);
          expect(dt.millisecond).toBe(tc.input.millisecond);
          expect(dt.wasHole).toBe(false);
        });
      });

      test(`DateTime.local (${season} now): ${tc.name}`, () => {
        withFrozenNow(nowTs, () => {
          const { year, month, day, hour, minute, second, millisecond } = tc.input;
          const dt = DateTime.local(year, month, day, hour, minute, second, millisecond, {
            zone: tc.zone,
          });
          expectSelfConsistent(dt, tc.zone);
          expect(dt.toMillis()).toBe(tc.expectedMs);
          expect(dt.offset).toBe(tc.expectedOffset);
          expect(dt.toISO()).toBe(tc.expectedISO);
          expect(dt.wasHole).toBe(false);
        });
      });
    }

    test(`Asia/Qatar 1919-12-31T23:59:59.999 historical sub-minute offset (${season} now)`, () => {
      withFrozenNow(nowTs, () => {
        const zone = "Asia/Qatar";
        const dt = DateTime.fromObject(
          { year: 1919, month: 12, day: 31, hour: 23, minute: 59, second: 59, millisecond: 999 },
          { zone }
        );
        expectSelfConsistent(dt, zone);
        expect(dt.toMillis()).toBe(-1577935568001);
        expect(dt.year).toBe(1919);
        expect(dt.month).toBe(12);
        expect(dt.day).toBe(31);
        expect(dt.hour).toBe(23);
        expect(dt.minute).toBe(59);
        expect(dt.second).toBe(59);
        expect(dt.millisecond).toBe(999);
        expect(Math.round(dt.offset * 60)).toBe(12368); // +03:26:08
        expect(dt.wasHole).toBe(false);
      });
    });

    test(`America/New_York 2023-11-05T02:30:00 with distant specificOffset: 0 (${season} now)`, () => {
      withFrozenNow(nowTs, () => {
        const zone = "America/New_York";
        const dt = DateTime.fromObject(
          { year: 2023, month: 11, day: 5, hour: 2, minute: 30, second: 0, millisecond: 0 },
          { zone, specificOffset: 0 }
        );
        expectSelfConsistent(dt, zone);
        expect(dt.toMillis()).toBe(1699169400000);
        expect(dt.offset).toBe(-300);
        expect(dt.toISO()).toBe("2023-11-05T02:30:00.000-05:00");
        expect(dt.wasHole).toBe(false);
      });
    });
  }
});

describe("fixOffset preserves spring-forward gap bumping and internal consistency", () => {
  const gapCases = [
    {
      name: "America/New_York 2017-03-12T02:30:00 (1-hour spring-forward gap)",
      zone: "America/New_York",
      input: { year: 2017, month: 3, day: 12, hour: 2, minute: 30, second: 0, millisecond: 0 },
      expectedMs: 1489303800000,
      expectedOffset: -240,
      expectedISO: "2017-03-12T03:30:00.000-04:00",
      expectedWall: {
        year: 2017,
        month: 3,
        day: 12,
        hour: 3,
        minute: 30,
        second: 0,
        millisecond: 0,
      },
    },
    {
      name: "Australia/Lord_Howe 2026-10-04T02:15:00 (30-minute spring-forward gap)",
      zone: "Australia/Lord_Howe",
      input: { year: 2026, month: 10, day: 4, hour: 2, minute: 15, second: 0, millisecond: 0 },
      expectedMs: 1791042300000,
      expectedOffset: 660,
      expectedISO: "2026-10-04T02:45:00.000+11:00",
      expectedWall: {
        year: 2026,
        month: 10,
        day: 4,
        hour: 2,
        minute: 45,
        second: 0,
        millisecond: 0,
      },
    },
    {
      name: "Pacific/Apia 2011-12-30T12:00:00 (24-hour date-line skip gap)",
      zone: "Pacific/Apia",
      input: { year: 2011, month: 12, day: 30, hour: 12, minute: 0, second: 0, millisecond: 0 },
      expectedMs: 1325282400000,
      expectedOffset: 840,
      expectedISO: "2011-12-31T12:00:00.000+14:00",
      expectedWall: {
        year: 2011,
        month: 12,
        day: 31,
        hour: 12,
        minute: 0,
        second: 0,
        millisecond: 0,
      },
    },
  ];

  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    for (const tc of gapCases) {
      test(`DateTime.fromObject gap (${season} now): ${tc.name}`, () => {
        withFrozenNow(nowTs, () => {
          const dt = DateTime.fromObject(tc.input, { zone: tc.zone });
          expectSelfConsistent(dt, tc.zone);
          expect(dt.toMillis()).toBe(tc.expectedMs);
          expect(dt.offset).toBe(tc.expectedOffset);
          expect(dt.toISO()).toBe(tc.expectedISO);
          expect(dt.year).toBe(tc.expectedWall.year);
          expect(dt.month).toBe(tc.expectedWall.month);
          expect(dt.day).toBe(tc.expectedWall.day);
          expect(dt.hour).toBe(tc.expectedWall.hour);
          expect(dt.minute).toBe(tc.expectedWall.minute);
          expect(dt.second).toBe(tc.expectedWall.second);
          expect(dt.millisecond).toBe(tc.expectedWall.millisecond);
          expect(dt.wasHole).toBe(true);
        });
      });
    }
  }
});
