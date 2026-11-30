/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";
import { InvalidDateTimeError } from "../../src/errors";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const SUBDAY_UNITS = ["hour", "minute", "second", "millisecond"];
const SUBDAY_UNIT_MS = {
  hour: 3_600_000,
  minute: 60_000,
  second: 1_000,
  millisecond: 1,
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

function expectIntegerSubdayBounds(dt, unit) {
  const s = dt.startOf(unit);
  const e = dt.endOf(unit);
  const base = dt.startOf("millisecond");

  expect(s.isValid).toBe(true);
  expect(e.isValid).toBe(true);
  expect(base.isValid).toBe(true);

  expect(Number.isInteger(s.toMillis())).toBe(true);
  expect(Number.isInteger(e.toMillis())).toBe(true);
  expect(Number.isInteger(base.toMillis())).toBe(true);
  expect(Object.is(s.toMillis(), -0)).toBe(false);
  expect(Object.is(e.toMillis(), -0)).toBe(false);
  expect(Object.is(base.toMillis(), -0)).toBe(false);

  expect(s.toMillis()).toBeLessThanOrEqual(base.toMillis());
  expect(e.toMillis()).toBeGreaterThanOrEqual(base.toMillis());
  expect(e.toMillis() - s.toMillis()).toBeLessThan(SUBDAY_UNIT_MS[unit]);

  expect(s.offset).toBe(dt.offset);
  expect(e.offset).toBe(dt.offset);
  expect(s.offset).toBe(s.zone.offset(s.toMillis()));
  expect(e.offset).toBe(e.zone.offset(e.toMillis()));

  expect(s.hasSame(dt, unit)).toBe(true);
  expect(e.hasSame(dt, unit)).toBe(true);

  // Tightness within same offset
  const prev = s.minus(1);
  if (prev.isValid) {
    expect(prev.offset !== s.offset || !prev.hasSame(dt, unit)).toBe(true);
  }
  const next = e.plus(1);
  if (next.isValid) {
    expect(next.offset !== e.offset || !next.hasSame(dt, unit)).toBe(true);
  }

  // Idempotency and cross-consistency
  expect(s.startOf(unit).equals(s)).toBe(true);
  expect(e.endOf(unit).equals(e)).toBe(true);
  expect(s.endOf(unit).equals(e)).toBe(true);
  expect(e.startOf(unit).equals(s)).toBe(true);

  return { start: s, end: e, base };
}

describe("DateTime#startOf and #endOf sub-day units on fractional timestamps", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Interval#divideEqually(7) yields exact integer startOf/endOf across hour/minute/second/millisecond", () => {
        withFrozenNow(nowTs, () => {
          const start = DateTime.fromISO("2024-03-10T00:00:00[America/New_York]", {
            setZone: true,
          });
          const end = DateTime.fromISO("2024-03-11T00:00:00[America/New_York]", {
            setZone: true,
          });
          const parts = Interval.fromDateTimes(start, end).divideEqually(7);
          const dt = parts[1].start;

          expect(Number.isInteger(dt.toMillis())).toBe(false);
          expect(dt.toISO()).toBe("2024-03-10T04:17:08.571-04:00");

          const h = expectIntegerSubdayBounds(dt, "hour");
          expect(h.start.toMillis()).toBe(1710057600000);
          expect(h.end.toMillis()).toBe(1710061199999);
          expect(h.start.equals(dt.set({ minute: 0, second: 0, millisecond: 0 }))).toBe(true);
          expect(
            h.start.valueOf() ===
              DateTime.fromISO("2024-03-10T04:00:00", { zone: "America/New_York" }).valueOf()
          ).toBe(true);
          expect(h.end.diff(h.start).toMillis()).toBe(3_599_999);

          const m = expectIntegerSubdayBounds(dt, "minute");
          expect(m.start.toMillis()).toBe(1710058620000);
          expect(m.end.toMillis()).toBe(1710058679999);
          expect(m.start.equals(dt.set({ second: 0, millisecond: 0 }))).toBe(true);

          const s = expectIntegerSubdayBounds(dt, "second");
          expect(s.start.toMillis()).toBe(1710058628000);
          expect(s.end.toMillis()).toBe(1710058628999);
          expect(s.start.equals(dt.set({ millisecond: 0 }))).toBe(true);

          const ms = expectIntegerSubdayBounds(dt, "millisecond");
          expect(ms.start.toMillis()).toBe(1710058628571);
          expect(ms.end.toMillis()).toBe(1710058628571);
          expect(ms.start.equals(dt.set({ millisecond: dt.millisecond }))).toBe(true);

          // Multi-zone sweep via divideEqually(7)
          const zones = [
            "UTC",
            "UTC+5:30",
            "UTC-4",
            "America/New_York",
            "Europe/London",
            "Asia/Tokyo",
            "Australia/Lord_Howe",
            "Pacific/Chatham",
            "Asia/Kathmandu",
            "America/St_Johns",
            "America/Havana",
            "Africa/Monrovia",
          ];
          for (const zone of zones) {
            const zStart = DateTime.fromISO("2024-03-10T00:00:00", { zone });
            const zEnd = zStart.plus({ days: 1 });
            const zParts = Interval.fromDateTimes(zStart, zEnd).divideEqually(7);
            for (const part of zParts) {
              for (const unit of SUBDAY_UNITS) {
                expectIntegerSubdayBounds(part.start, unit);
              }
            }
          }
        });
      });

      test("fractional timestamps right on unit start (msIntoUnit === 0) and unit end (msRemaining === 0)", () => {
        withFrozenNow(nowTs, () => {
          for (const zone of ["America/New_York", "UTC", "UTC+5:30", "Asia/Tokyo"]) {
            const exactHourStart = DateTime.fromISO("2024-03-10T04:00:00.000", { zone });
            const fracStart = exactHourStart.plus({ milliseconds: 0.4285 });
            expect(Number.isInteger(fracStart.toMillis())).toBe(false);

            for (const unit of SUBDAY_UNITS) {
              const { start } = expectIntegerSubdayBounds(fracStart, unit);
              expect(start.toMillis()).toBe(exactHourStart.toMillis());
              expect(start.equals(exactHourStart)).toBe(true);
            }

            const exactHourEnd = DateTime.fromISO("2024-03-10T04:59:59.999", { zone });
            const fracEnd = exactHourEnd.plus({ milliseconds: 0.4285 });
            expect(Number.isInteger(fracEnd.toMillis())).toBe(false);

            for (const unit of SUBDAY_UNITS) {
              const { end } = expectIntegerSubdayBounds(fracEnd, unit);
              expect(end.toMillis()).toBe(exactHourEnd.toMillis());
              expect(end.equals(exactHourEnd)).toBe(true);
            }

            // Full unit monotonicity chain even when fracEnd > exactHourEnd
            expect(fracEnd.startOf("millisecond").toMillis()).toBe(exactHourEnd.toMillis());
            expect(fracEnd.endOf("millisecond").toMillis()).toBe(exactHourEnd.toMillis());
            expect(fracEnd.endOf("millisecond").toMillis()).toBeLessThanOrEqual(
              fracEnd.endOf("hour").toMillis()
            );
          }
        });
      });

      test("negative fractional timestamps, epoch-crossing offsets, and -0 normalization match tsToObj TimeClip", () => {
        withFrozenNow(nowTs, () => {
          // 1. Negative UTC: -1000.4 -> new Date(-1000.4) = -1000 (1969-12-31T23:59:59.000Z)
          const negUtc = DateTime.fromMillis(-1000.4, { zone: "UTC" });
          expect(negUtc.toISO()).toBe("1969-12-31T23:59:59.000Z");
          expect(expectIntegerSubdayBounds(negUtc, "millisecond").start.toMillis()).toBe(-1000);
          expect(expectIntegerSubdayBounds(negUtc, "second").start.toMillis()).toBe(-1000);
          expect(expectIntegerSubdayBounds(negUtc, "second").end.toMillis()).toBe(-1);
          expect(expectIntegerSubdayBounds(negUtc, "minute").start.toMillis()).toBe(-60_000);
          expect(expectIntegerSubdayBounds(negUtc, "minute").end.toMillis()).toBe(-1);
          expect(expectIntegerSubdayBounds(negUtc, "hour").start.toMillis()).toBe(-3_600_000);
          expect(expectIntegerSubdayBounds(negUtc, "hour").end.toMillis()).toBe(-1);

          // 2. -0.4 in UTC: Math.trunc(-0.4) is -0 -> must normalize to +0, not -0
          const negZeroUtc = DateTime.fromMillis(-0.4, { zone: "UTC" });
          expect(negZeroUtc.toISO()).toBe("1970-01-01T00:00:00.000Z");
          for (const unit of SUBDAY_UNITS) {
            const { start } = expectIntegerSubdayBounds(negZeroUtc, unit);
            expect(Object.is(start.toMillis(), 0)).toBe(true);
          }

          // 3. Epoch-crossing: negative UTC + positive offset (Asia/Tokyo +09:00)
          //    -1000.4 + 32400000 = +32398999.6 -> Math.trunc = +32398999 -> 1970-01-01T08:59:58.999+09:00 (ts = -1001)
          const negTokyo = DateTime.fromMillis(-1000.4, { zone: "Asia/Tokyo" });
          expect(negTokyo.toISO()).toBe("1970-01-01T08:59:58.999+09:00");
          const tokyoMs = expectIntegerSubdayBounds(negTokyo, "millisecond");
          expect(tokyoMs.start.toMillis()).toBe(-1001);
          expect(tokyoMs.end.toMillis()).toBe(-1001);
          const tokyoSec = expectIntegerSubdayBounds(negTokyo, "second");
          expect(tokyoSec.start.toMillis()).toBe(-2000);
          expect(tokyoSec.end.toMillis()).toBe(-1001);
          expect(tokyoSec.start.equals(negTokyo.set({ millisecond: 0 }))).toBe(true);
          const tokyoHour = expectIntegerSubdayBounds(negTokyo, "hour");
          expect(tokyoHour.start.toMillis()).toBe(-3_600_000);
          expect(tokyoHour.end.toMillis()).toBe(-1);
          expect(
            tokyoHour.start.equals(negTokyo.set({ minute: 0, second: 0, millisecond: 0 }))
          ).toBe(true);

          // 4. Epoch-crossing: positive UTC + negative offset (America/New_York -05:00)
          //    +1000.4 - 18000000 = -17998999.6 -> Math.trunc = -17998999 -> 1969-12-31T19:00:01.001-05:00 (ts = +1001)
          const posNy = DateTime.fromMillis(1000.4, { zone: "America/New_York" });
          expect(posNy.toISO()).toBe("1969-12-31T19:00:01.001-05:00");
          const nyMs = expectIntegerSubdayBounds(posNy, "millisecond");
          expect(nyMs.start.toMillis()).toBe(1001);
          expect(nyMs.end.toMillis()).toBe(1001);
          const nySec = expectIntegerSubdayBounds(posNy, "second");
          expect(nySec.start.toMillis()).toBe(1000);
          expect(nySec.end.toMillis()).toBe(1999);
          expect(nySec.start.equals(posNy.set({ millisecond: 0 }))).toBe(true);
          const nyHour = expectIntegerSubdayBounds(posNy, "hour");
          expect(nyHour.start.toMillis()).toBe(0);
          expect(nyHour.end.toMillis()).toBe(3_599_999);
          expect(nyHour.start.equals(posNy.set({ minute: 0, second: 0, millisecond: 0 }))).toBe(
            true
          );

          // 5. Local time right around 0 in FixedOffsetZone
          const localZeroNeg = DateTime.fromMillis(-18_000_000.4, { zone: "UTC+5" });
          expect(localZeroNeg.toISO()).toBe("1970-01-01T00:00:00.000+05:00");
          expect(expectIntegerSubdayBounds(localZeroNeg, "hour").start.toMillis()).toBe(
            -18_000_000
          );

          const localZeroPos = DateTime.fromMillis(18_000_000.4, { zone: "UTC-5" });
          expect(localZeroPos.toISO()).toBe("1970-01-01T00:00:00.000-05:00");
          expect(expectIntegerSubdayBounds(localZeroPos, "hour").start.toMillis()).toBe(18_000_000);
        });
      });

      test("fractional timestamps across DST spring-forward, fall-back folds, non-hour offsets, and pre-1973 sub-minute LMT", () => {
        withFrozenNow(nowTs, () => {
          // 1. Australia/Lord_Howe 30-min spring-forward (01:59:59.999+10:30 -> 02:30:00+11:00)
          const lhSpring = DateTime.fromISO("2026-10-04T02:30:00.042+11:00[Australia/Lord_Howe]", {
            setZone: true,
          }).plus({ milliseconds: 0.4285 });
          const lhSpringH = expectIntegerSubdayBounds(lhSpring, "hour");
          expect(lhSpringH.start.toISO({ extendedZone: true })).toBe(
            "2026-10-04T02:30:00.000+11:00[Australia/Lord_Howe]"
          );
          expect(lhSpringH.end.toISO({ extendedZone: true })).toBe(
            "2026-10-04T02:59:59.999+11:00[Australia/Lord_Howe]"
          );

          // 2. Australia/Lord_Howe 30-min fall-back fold (1st half & 2nd half)
          const lhFold1 = DateTime.fromISO("2023-04-02T01:45:00+11:00[Australia/Lord_Howe]", {
            setZone: true,
          }).plus({ milliseconds: 0.4285 });
          const lhFold2 = DateTime.fromISO("2023-04-02T01:45:00+10:30[Australia/Lord_Howe]", {
            setZone: true,
          }).plus({ milliseconds: 0.4285 });
          const lhFold1H = expectIntegerSubdayBounds(lhFold1, "hour");
          const lhFold2H = expectIntegerSubdayBounds(lhFold2, "hour");
          expect(lhFold1H.start.toISO({ extendedZone: true })).toBe(
            "2023-04-02T01:00:00.000+11:00[Australia/Lord_Howe]"
          );
          expect(lhFold1H.end.toISO({ extendedZone: true })).toBe(
            "2023-04-02T01:59:59.999+11:00[Australia/Lord_Howe]"
          );
          expect(lhFold2H.start.toISO({ extendedZone: true })).toBe(
            "2023-04-02T01:30:00.000+10:30[Australia/Lord_Howe]"
          );
          expect(lhFold2H.end.toISO({ extendedZone: true })).toBe(
            "2023-04-02T01:59:59.999+10:30[Australia/Lord_Howe]"
          );
          expect(lhFold1H.end.toMillis() + 1).toBe(lhFold2H.start.toMillis());

          // 3. Pacific/Chatham 45-min fall-back fold (03:44:59.999+13:45 -> 02:45:00+12:45)
          const chathamBefore = DateTime.fromISO("2026-04-05T03:15:00+13:45[Pacific/Chatham]", {
            setZone: true,
          }).plus({ milliseconds: 0.7 });
          const chathamAfter = DateTime.fromISO("2026-04-05T02:50:00+12:45[Pacific/Chatham]", {
            setZone: true,
          }).plus({ milliseconds: 0.3 });
          const chathamBeforeH = expectIntegerSubdayBounds(chathamBefore, "hour");
          const chathamAfterH = expectIntegerSubdayBounds(chathamAfter, "hour");
          expect(chathamBeforeH.start.toISO({ extendedZone: true })).toBe(
            "2026-04-05T03:00:00.000+13:45[Pacific/Chatham]"
          );
          expect(chathamBeforeH.end.toISO({ extendedZone: true })).toBe(
            "2026-04-05T03:44:59.999+13:45[Pacific/Chatham]"
          );
          expect(chathamAfterH.start.toISO({ extendedZone: true })).toBe(
            "2026-04-05T02:45:00.000+12:45[Pacific/Chatham]"
          );
          expect(chathamAfterH.end.toISO({ extendedZone: true })).toBe(
            "2026-04-05T02:59:59.999+12:45[Pacific/Chatham]"
          );
          expect(chathamBeforeH.end.toMillis() + 1).toBe(chathamAfterH.start.toMillis());

          // 4. America/New_York 1883-11-18 sub-minute LMT fold (12:03:57.999-04:56:02 -> 12:00:00-05:00)
          const ny1883Trans = Date.UTC(1883, 10, 18, 17, 0, 0);
          for (const delta of [-5000.4, -1.4, -0.4, 0.4, 5000.4]) {
            const dt = DateTime.fromMillis(ny1883Trans + delta, { zone: "America/New_York" });
            for (const unit of SUBDAY_UNITS) {
              expectIntegerSubdayBounds(dt, unit);
            }
          }
          const ny1883Pre = DateTime.fromMillis(ny1883Trans - 5000.4, { zone: "America/New_York" });
          const ny1883Post = DateTime.fromMillis(ny1883Trans + 5000.4, {
            zone: "America/New_York",
          });
          expect(expectIntegerSubdayBounds(ny1883Pre, "minute").end.toMillis()).toBe(
            ny1883Trans - 1
          );
          expect(expectIntegerSubdayBounds(ny1883Pre, "hour").end.toMillis()).toBe(ny1883Trans - 1);
          expect(expectIntegerSubdayBounds(ny1883Post, "minute").start.toMillis()).toBe(
            ny1883Trans
          );
          expect(expectIntegerSubdayBounds(ny1883Post, "hour").start.toMillis()).toBe(ny1883Trans);

          // 5. Europe/Paris 1911-03-11 sub-minute LMT fold (00:09:20.999+00:09:21 -> 00:00:00+00:00)
          const paris1911Trans = Date.UTC(1911, 2, 11, 0, 0, 0);
          for (const delta of [-5000.4, -0.4, 0.4, 5000.4]) {
            const dt = DateTime.fromMillis(paris1911Trans + delta, { zone: "Europe/Paris" });
            for (const unit of SUBDAY_UNITS) {
              expectIntegerSubdayBounds(dt, unit);
            }
          }
          const parisPre = DateTime.fromMillis(paris1911Trans - 5000.4, { zone: "Europe/Paris" });
          const parisPost = DateTime.fromMillis(paris1911Trans + 5000.4, { zone: "Europe/Paris" });
          expect(expectIntegerSubdayBounds(parisPre, "minute").end.toMillis()).toBe(
            paris1911Trans - 1
          );
          expect(expectIntegerSubdayBounds(parisPost, "hour").start.toMillis()).toBe(
            paris1911Trans
          );

          // 6. America/Havana 1925-07-19 sub-minute spring-forward (11:59:59.999-05:29:36 -> 12:29:36-05:00)
          const havana1925Trans = DateTime.fromISO("1925-07-19T12:29:36-05:00[America/Havana]", {
            setZone: true,
          }).toMillis();
          const havanaPost = DateTime.fromMillis(havana1925Trans + 1000.4, {
            zone: "America/Havana",
          });
          expect(expectIntegerSubdayBounds(havanaPost, "minute").start.toMillis()).toBe(
            havana1925Trans
          );
        });
      });

      test("extreme ±(2^52 - 0.5) fractional precision, ±MAX_DATE overflow, and integer millisecond fast-path", () => {
        withFrozenNow(nowTs, () => {
          // Largest representable non-integer IEEE-754 doubles: ±(2^52 - 0.5)
          const maxFrac = Math.pow(2, 52) - 0.5;
          for (const ts of [maxFrac, -maxFrac]) {
            for (const zone of ["UTC", "UTC+1", "UTC-1", "Asia/Tokyo", "America/New_York"]) {
              const dt = DateTime.fromMillis(ts, { zone });
              expect(dt.isValid).toBe(true);
              for (const unit of SUBDAY_UNITS) {
                expectIntegerSubdayBounds(dt, unit);
              }
            }
          }

          // Integer timestamps keep millisecond startOf/endOf as exact identity no-op
          const intDt = DateTime.fromISO("2024-03-10T04:17:08.571-04:00[America/New_York]", {
            setZone: true,
          });
          expect(intDt.startOf("millisecond")).toBe(intDt);
          expect(intDt.endOf("millisecond")).toBe(intDt);

          // ±MAX_DATE overflows still respect Settings.throwOnInvalid
          const maxUtc = DateTime.fromMillis(8.64e15, { zone: "UTC" });
          const minTokyo = DateTime.fromMillis(-8.64e15, { zone: "Asia/Tokyo" });
          withThrowOnInvalid(false, () => {
            expect(maxUtc.endOf("hour").isValid).toBe(false);
            expect(minTokyo.startOf("hour").isValid).toBe(false);
            expect(maxUtc.startOf("millisecond")).toBe(maxUtc);
            expect(minTokyo.endOf("millisecond")).toBe(minTokyo);
          });
          withThrowOnInvalid(true, () => {
            expect(() => maxUtc.endOf("hour")).toThrow(InvalidDateTimeError);
            expect(() => minTokyo.startOf("hour")).toThrow(InvalidDateTimeError);
          });
        });
      });
    });
  }
});
