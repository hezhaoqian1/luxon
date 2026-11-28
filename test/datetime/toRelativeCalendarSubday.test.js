/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import { InvalidDurationError } from "../../src/errors";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldZone = Settings.defaultZone;
  const oldLocale = Settings.defaultLocale;
  const oldNu = Settings.defaultNumberingSystem;
  const oldCal = Settings.defaultOutputCalendar;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldZone;
    Settings.defaultLocale = oldLocale;
    Settings.defaultNumberingSystem = oldNu;
    Settings.defaultOutputCalendar = oldCal;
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

describe("DateTime#toRelativeCalendar sub-day units (hours/minutes/seconds) symmetry, DST/LMT accuracy, and local TimeClip alignment", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("DST folds (Lord Howe 30m, Chatham 45m 4-slot, New York 1h) and Monrovia 1972 sub-minute LMT are strictly symmetric", () => {
        withFrozenNow(nowTs, () => {
          // 1. Australia/Lord_Howe 30-min fall-back fold: 01:45+10:30 (30m truncated hour) vs 02:15+10:30
          const lh0 = DateTime.fromISO("2023-04-02T01:15:00+11:00[Australia/Lord_Howe]", {
            setZone: true,
            locale: "en-US",
          });
          const lh1 = DateTime.fromISO("2023-04-02T01:45:00+10:30[Australia/Lord_Howe]", {
            setZone: true,
            locale: "en-US",
          });
          const lh2 = DateTime.fromISO("2023-04-02T02:15:00+10:30[Australia/Lord_Howe]", {
            setZone: true,
            locale: "en-US",
          });
          expect(lh2.toRelativeCalendar({ base: lh1, unit: "hours" })).toBe("in 1 hour");
          expect(lh1.toRelativeCalendar({ base: lh2, unit: "hours" })).toBe("1 hour ago");
          expect(lh1.toRelativeCalendar({ base: lh0, unit: "hours" })).toBe("in 1 hour");
          expect(lh0.toRelativeCalendar({ base: lh1, unit: "hours" })).toBe("1 hour ago");
          expect(lh2.toRelativeCalendar({ base: lh0, unit: "hours" })).toBe("in 2 hours");
          expect(lh0.toRelativeCalendar({ base: lh2, unit: "hours" })).toBe("2 hours ago");

          // 2. Pacific/Chatham 45-min non-hour-aligned fall-back (03:44:59.999+13:45 -> 02:45:00+12:45)
          //    Distinct contiguous hour slots:
          //      slot 0: 02:00..02:59:59.999+13:45 (ch0 = 02:30+13:45)
          //      slot 1: 03:00..03:44:59.999+13:45 (ch0b = 03:15+13:45)
          //      slot 2: 02:45..02:59:59.999+12:45 (ch1 = 02:50+12:45)
          //      slot 3: 03:00..03:59:59.999+12:45 (ch2 = 03:15+12:45)
          const ch0 = DateTime.fromISO("2026-04-05T02:30:00+13:45[Pacific/Chatham]", {
            setZone: true,
            locale: "en-US",
          });
          const ch0b = DateTime.fromISO("2026-04-05T03:15:00+13:45[Pacific/Chatham]", {
            setZone: true,
            locale: "en-US",
          });
          const ch1 = DateTime.fromISO("2026-04-05T02:50:00+12:45[Pacific/Chatham]", {
            setZone: true,
            locale: "en-US",
          });
          const ch2 = DateTime.fromISO("2026-04-05T03:15:00+12:45[Pacific/Chatham]", {
            setZone: true,
            locale: "en-US",
          });
          // Adjacent slots across the 15-min truncated hour (ch1 <-> ch2)
          expect(ch2.toRelativeCalendar({ base: ch1, unit: "hours" })).toBe("in 1 hour");
          expect(ch1.toRelativeCalendar({ base: ch2, unit: "hours" })).toBe("1 hour ago");
          // Adjacent slots across the transition (ch0b <-> ch1) & 2-slot span (ch0b <-> ch2)
          expect(ch1.toRelativeCalendar({ base: ch0b, unit: "hours" })).toBe("in 1 hour");
          expect(ch0b.toRelativeCalendar({ base: ch1, unit: "hours" })).toBe("1 hour ago");
          expect(ch2.toRelativeCalendar({ base: ch0b, unit: "hours" })).toBe("in 2 hours");
          expect(ch0b.toRelativeCalendar({ base: ch2, unit: "hours" })).toBe("2 hours ago");
          // Full chain from early 02:30+13:45 -> 02:50+12:45 (2 slots) -> 03:15+12:45 (3 slots)
          expect(ch1.toRelativeCalendar({ base: ch0, unit: "hours" })).toBe("in 2 hours");
          expect(ch0.toRelativeCalendar({ base: ch1, unit: "hours" })).toBe("2 hours ago");
          expect(ch2.toRelativeCalendar({ base: ch0, unit: "hours" })).toBe("in 3 hours");
          expect(ch0.toRelativeCalendar({ base: ch2, unit: "hours" })).toBe("3 hours ago");

          // 3. Africa/Monrovia 1972-01-07 sub-minute LMT transition (23:59:59.999-00:44:30 -> 00:44:30+00:00)
          //    00:44:30..00:44:59.999 is a 30-second minute; 00:44:45 vs 00:45:10 must be symmetric 1 minute
          const monrovia1 = DateTime.fromISO("1972-01-07T00:44:45+00:00[Africa/Monrovia]", {
            setZone: true,
            locale: "en-US",
          });
          const monrovia2 = DateTime.fromISO("1972-01-07T00:45:10+00:00[Africa/Monrovia]", {
            setZone: true,
            locale: "en-US",
          });
          expect(monrovia2.toRelativeCalendar({ base: monrovia1, unit: "minutes" })).toBe(
            "in 1 minute"
          );
          expect(monrovia1.toRelativeCalendar({ base: monrovia2, unit: "minutes" })).toBe(
            "1 minute ago"
          );
          expect(monrovia2.toRelativeCalendar({ base: monrovia1, unit: "seconds" })).toBe(
            "in 25 seconds"
          );
          expect(monrovia1.toRelativeCalendar({ base: monrovia2, unit: "seconds" })).toBe(
            "25 seconds ago"
          );

          // 4. America/New_York 2020-11-01 1-hour fall-back fold control (early vs late)
          const nyEarly = DateTime.fromISO("2020-11-01T01:15:00-04:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          });
          const nyLate = DateTime.fromISO("2020-11-01T01:30:00-05:00[America/New_York]", {
            setZone: true,
            locale: "en-US",
          });
          expect(nyEarly.toRelativeCalendar({ base: nyLate, unit: "hours" })).toBe("1 hour ago");
          expect(nyLate.toRelativeCalendar({ base: nyEarly, unit: "hours" })).toBe("in 1 hour");
        });
      });

      test("sub-millisecond timestamps align with local wall-clock TimeClip across UTC, positive, negative, and IANA zones", () => {
        withFrozenNow(nowTs, () => {
          // 1. UTC: -1000.5ms clips to -1000ms (1969-12-31T23:59:59.000Z), 1 second before epoch 0
          const tUtcNeg = DateTime.fromMillis(-1000.5, { zone: "UTC", locale: "en-US" });
          const tUtcZero = DateTime.fromMillis(0, { zone: "UTC", locale: "en-US" });
          expect(tUtcNeg.toRelativeCalendar({ base: tUtcZero, unit: "seconds" })).toBe(
            "1 second ago"
          );
          expect(tUtcZero.toRelativeCalendar({ base: tUtcNeg, unit: "seconds" })).toBe(
            "in 1 second"
          );

          // 2. UTC+1: -0.5ms has local ms 3599999.5 -> clips to 3599999 (00:59:59.999+01:00) vs 0ms (01:00:00.000+01:00)
          const tPosNegHalf = DateTime.fromMillis(-0.5, { zone: "UTC+1", locale: "en-US" });
          const tPosZero = DateTime.fromMillis(0, { zone: "UTC+1", locale: "en-US" });
          expect(tPosZero.toRelativeCalendar({ base: tPosNegHalf, unit: "hours" })).toBe(
            "in 1 hour"
          );
          expect(tPosNegHalf.toRelativeCalendar({ base: tPosZero, unit: "hours" })).toBe(
            "1 hour ago"
          );
          expect(tPosZero.toRelativeCalendar({ base: tPosNegHalf, unit: "minutes" })).toBe(
            "in 1 minute"
          );
          expect(tPosNegHalf.toRelativeCalendar({ base: tPosZero, unit: "minutes" })).toBe(
            "1 minute ago"
          );
          expect(tPosZero.toRelativeCalendar({ base: tPosNegHalf, unit: "seconds" })).toBe(
            "in 1 second"
          );
          expect(tPosNegHalf.toRelativeCalendar({ base: tPosZero, unit: "seconds" })).toBe(
            "1 second ago"
          );

          // 3. UTC+1: -1000.5ms has local ms 3598999.5 -> clips to 3598999 (00:59:58.999+01:00) vs -1000ms (00:59:59.000+01:00)
          const tPosSecA = DateTime.fromMillis(-1000.5, { zone: "UTC+1", locale: "en-US" });
          const tPosSecB = DateTime.fromMillis(-1000, { zone: "UTC+1", locale: "en-US" });
          expect(tPosSecB.toRelativeCalendar({ base: tPosSecA, unit: "seconds" })).toBe(
            "in 1 second"
          );
          expect(tPosSecA.toRelativeCalendar({ base: tPosSecB, unit: "seconds" })).toBe(
            "1 second ago"
          );

          // 4. UTC-1: 3599999.5ms has local ms -0.5 -> clips to 0 (00:00:00.000-01:00) vs 7200000ms (01:00:00.000-01:00)
          const tNegZoneA = DateTime.fromMillis(3599999.5, { zone: "UTC-1", locale: "en-US" });
          const tNegZoneB = DateTime.fromMillis(7200000, { zone: "UTC-1", locale: "en-US" });
          expect(tNegZoneB.toRelativeCalendar({ base: tNegZoneA, unit: "hours" })).toBe(
            "in 1 hour"
          );
          expect(tNegZoneA.toRelativeCalendar({ base: tNegZoneB, unit: "hours" })).toBe(
            "1 hour ago"
          );

          // 5. America/New_York: 17999999.5ms has local ms -0.5 -> clips to 0 (00:00:00.000-05:00) vs 21600000ms (01:00:00.000-05:00)
          const tNyA = DateTime.fromMillis(17999999.5, {
            zone: "America/New_York",
            locale: "en-US",
          });
          const tNyB = DateTime.fromMillis(21600000, {
            zone: "America/New_York",
            locale: "en-US",
          });
          expect(tNyB.toRelativeCalendar({ base: tNyA, unit: "hours" })).toBe("in 1 hour");
          expect(tNyA.toRelativeCalendar({ base: tNyB, unit: "hours" })).toBe("1 hour ago");
        });
      });

      test("invalid receiver and invalid base preserve existing behavior under both throwOnInvalid modes", () => {
        withFrozenNow(nowTs, () => {
          const validLocal = DateTime.local(2024, 5, 14, 12, { locale: "en-US" });
          const validUtc = DateTime.utc(2024, 5, 14, 12, { locale: "en-US" });
          const invalidLocal = DateTime.invalid("bad base");
          const invalidZone = DateTime.fromMillis(0, { zone: "Invalid/Zone" });

          // Under throwOnInvalid = false:
          // - invalid receiver returns null
          // - invalid base (including same-zone SystemZone invalid DateTime) bypasses the sub-day fast path
          //   and preserves upstream diff() NaN fallback ("in NaN <unit>"), matching unit: "days"
          withThrowOnInvalid(false, () => {
            for (const unit of ["hours", "minutes", "seconds"]) {
              expect(invalidLocal.toRelativeCalendar({ base: validLocal, unit })).toBeNull();
              expect(invalidZone.toRelativeCalendar({ base: validUtc, unit })).toBeNull();
              expect(validLocal.toRelativeCalendar({ base: invalidLocal, unit })).toBe(
                `in NaN ${unit}`
              );
              expect(validUtc.toRelativeCalendar({ base: invalidZone, unit })).toBe(
                `in NaN ${unit}`
              );
            }
          });

          // Under throwOnInvalid = true:
          // - invalid receiver still returns null
          // - invalid base throws InvalidDurationError (preserving upstream diff() behavior)
          withThrowOnInvalid(true, () => {
            for (const unit of ["hours", "minutes", "seconds"]) {
              expect(invalidLocal.toRelativeCalendar({ base: validLocal, unit })).toBeNull();
              expect(invalidZone.toRelativeCalendar({ base: validUtc, unit })).toBeNull();
              expect(() => validLocal.toRelativeCalendar({ base: invalidLocal, unit })).toThrow(
                InvalidDurationError
              );
              expect(() => validUtc.toRelativeCalendar({ base: invalidZone, unit })).toThrow(
                InvalidDurationError
              );
            }
          });
        });
      });
    });
  }
});
