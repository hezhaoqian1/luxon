/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";
import { InvalidIntervalError, InvalidUnitError } from "../../src/errors";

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

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

describe("Cross-type guards, Interval.fromISO error class, and DST fall-back fold hasSame/toRelativeCalendar", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Interval methods guard non-Interval objects with isValid=true (DateTime, Duration, plain object)", () => {
        withFrozenNow(nowTs, () => {
          const s = DateTime.utc(2024, 5, 14, 12);
          const e = DateTime.utc(2024, 5, 14, 14);
          const iv = Interval.fromDateTimes(s, e);
          const invIv = Interval.invalid("bad-iv");

          const nonIntervals = [
            DateTime.utc(2024, 5, 14, 13),
            Duration.fromObject({ hours: 2 }),
            { isValid: true },
            null,
            undefined,
          ];

          // Predicates must return false without throwing
          for (const other of nonIntervals) {
            expect(iv.overlaps(other)).toBe(false);
            expect(iv.abutsStart(other)).toBe(false);
            expect(iv.abutsEnd(other)).toBe(false);
            expect(iv.engulfs(other)).toBe(false);
            expect(iv.equals(other)).toBe(false);
          }

          // intersection / union return Invalid Interval under throwOnInvalid = false
          withThrowOnInvalid(false, () => {
            for (const other of nonIntervals) {
              const inter = iv.intersection(other);
              expect(Interval.isInterval(inter)).toBe(true);
              expect(inter.isValid).toBe(false);

              const uni = iv.union(other);
              expect(Interval.isInterval(uni)).toBe(true);
              expect(uni.isValid).toBe(false);
            }
          });

          // intersection / union throw InvalidIntervalError under throwOnInvalid = true
          withThrowOnInvalid(true, () => {
            for (const other of nonIntervals) {
              expect(() => iv.intersection(other)).toThrow(InvalidIntervalError);
              expect(() => iv.union(other)).toThrow(InvalidIntervalError);
            }
          });

          // Interval.merge / Interval.xor / Interval#difference safely ignore non-Intervals
          const mixed = [iv, ...nonIntervals, invIv];
          const merged = Interval.merge(mixed);
          expect(merged).toHaveLength(1);
          expect(merged[0].equals(iv)).toBe(true);

          const xored = Interval.xor(mixed);
          expect(xored).toHaveLength(1);
          expect(xored[0].equals(iv)).toBe(true);

          const diffed = iv.difference(...nonIntervals, invIv);
          expect(diffed).toHaveLength(1);
          expect(diffed[0].equals(iv)).toBe(true);
        });
      });

      test("DateTime#hasSame guards non-DateTime objects with isValid=true and preserves upstream InvalidUnitError order", () => {
        withFrozenNow(nowTs, () => {
          const validDt = DateTime.utc(2024, 5, 14, 12);
          const invalidDt = DateTime.invalid("bad-dt");
          const iv = Interval.fromDateTimes(validDt, validDt.plus({ hours: 1 }));
          const dur = Duration.fromObject({ hours: 1 });

          for (const other of [dur, iv, { isValid: true }, null, undefined]) {
            expect(() => validDt.hasSame(other, "day")).not.toThrow();
            expect(validDt.hasSame(other, "day")).toBe(false);
            expect(validDt.hasSame(other, "hour")).toBe(false);
          }

          // Upstream f427515 contract:
          // - valid receiver validates unit and throws InvalidUnitError even when other is Invalid or non-DateTime
          // - invalid receiver short-circuits to false without validating unit
          expect(() => validDt.hasSame(validDt, "bogus")).toThrow(InvalidUnitError);
          expect(() => validDt.hasSame(invalidDt, "bogus")).toThrow(InvalidUnitError);
          expect(() => validDt.hasSame(null, "bogus")).toThrow(InvalidUnitError);
          expect(() => validDt.hasSame(dur, "bogus")).toThrow(InvalidUnitError);
          expect(invalidDt.hasSame(validDt, "bogus")).toBe(false);
        });
      });

      test("Interval.fromISO with invalid opts.zone throws clean InvalidIntervalError matching throwOnInvalid=false across dt/dt, dt/dur, and dur/dt", () => {
        withFrozenNow(nowTs, () => {
          const cases = [
            "2020-01-01T00:00:00Z/2020-01-02T00:00:00Z",
            "2020-01-01T00:00:00Z/P1D",
            "P1D/2020-01-01T00:00:00Z",
          ];

          for (const iso of cases) {
            let reasonWhenFalse = null;
            withThrowOnInvalid(false, () => {
              const iv = Interval.fromISO(iso, { zone: "Invalid/Zone" });
              expect(Interval.isInterval(iv)).toBe(true);
              expect(iv.isValid).toBe(false);
              reasonWhenFalse = iv.invalidReason;
            });

            withThrowOnInvalid(true, () => {
              let caught = null;
              try {
                Interval.fromISO(iso, { zone: "Invalid/Zone" });
              } catch (err) {
                caught = err;
              }
              expect(caught).toBeInstanceOf(InvalidIntervalError);
              expect(caught.message).toMatch(/^Invalid Interval:/);
              expect(caught.message).toContain(reasonWhenFalse);
              expect(caught.message).not.toContain("Invalid DateTime:");
            });
          }
        });
      });

      test("DateTime#hasSame, Interval#hasSame, and toRelativeCalendar distinguish DST fall-back fold occurrences while preserving cross-zone #584 symmetry", () => {
        withFrozenNow(nowTs, () => {
          // 1. America/New_York 1h fall-back fold: 01:30:45.123-04:00 vs 01:30:45.123-05:00 (1 hour apart)
          const nyFold1 = DateTime.fromISO("2024-11-03T01:30:45.123-04:00", {
            zone: "America/New_York",
            locale: "en-US",
          });
          const nyFold2 = DateTime.fromISO("2024-11-03T01:30:45.123-05:00", {
            zone: "America/New_York",
            locale: "en-US",
          });
          expect(nyFold2.toMillis() - nyFold1.toMillis()).toBe(3600_000);

          expect(nyFold1.hasSame(nyFold2, "day")).toBe(true);
          expect(nyFold2.hasSame(nyFold1, "day")).toBe(true);
          for (const unit of ["hour", "minute", "second", "millisecond"]) {
            expect(nyFold1.hasSame(nyFold2, unit)).toBe(false);
            expect(nyFold2.hasSame(nyFold1, unit)).toBe(false);
          }

          expect(nyFold1.toRelativeCalendar({ base: nyFold2, unit: "minutes" })).toBe(
            "60 minutes ago"
          );
          expect(nyFold1.toRelativeCalendar({ base: nyFold2, unit: "seconds" })).toBe(
            "3600 seconds ago"
          );

          // 2. Interval#hasSame("hour") across the 1.5h DST fall-back fold [01:00-04, 01:30-05)
          const foldSpan = Interval.fromDateTimes(
            DateTime.fromISO("2024-11-03T01:00:00-04:00", { zone: "America/New_York" }),
            DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" })
          );
          expect(foldSpan.count("hours")).toBe(2);
          expect(foldSpan.hasSame("hour")).toBe(false);
          expect(foldSpan.hasSame("day")).toBe(true);

          // 3. Pacific/Chatham 45m-offset fall-back fold: 02:45+13:45 vs 02:45+12:45 (60 minutes apart)
          const chatham1 = DateTime.fromISO("2024-04-07T02:45:00+13:45", {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });
          const chatham2 = DateTime.fromISO("2024-04-07T02:45:00+12:45", {
            zone: "Pacific/Chatham",
            locale: "en-US",
          });
          expect(chatham2.toMillis() - chatham1.toMillis()).toBe(3600_000);
          expect(chatham1.hasSame(chatham2, "hour")).toBe(false);
          expect(chatham1.hasSame(chatham2, "minute")).toBe(false);
          expect(chatham1.hasSame(chatham2, "day")).toBe(true);
          expect(chatham1.toRelativeCalendar({ base: chatham2, unit: "minutes" })).toBe(
            "60 minutes ago"
          );

          // 4. Australia/Lord_Howe 30m fall-back fold: 01:45+11:00 vs 01:45+10:30 (30 minutes apart)
          const lh1 = DateTime.fromISO("2023-04-02T01:45:00+11:00", {
            zone: "Australia/Lord_Howe",
            locale: "en-US",
          });
          const lh2 = DateTime.fromISO("2023-04-02T01:45:00+10:30", {
            zone: "Australia/Lord_Howe",
            locale: "en-US",
          });
          expect(lh2.toMillis() - lh1.toMillis()).toBe(1800_000);
          expect(lh1.hasSame(lh2, "hour")).toBe(false);
          expect(lh1.hasSame(lh2, "minute")).toBe(false);
          expect(lh1.hasSame(lh2, "day")).toBe(true);
          expect(lh1.toRelativeCalendar({ base: lh2, unit: "minutes" })).toBe("30 minutes ago");

          // 5. Cross-zone #584 symmetry: identical local wall time in Europe/Helsinki vs America/Chicago
          const helsinki = DateTime.fromISO("2024-05-14T12:30:45.123", {
            zone: "Europe/Helsinki",
          });
          const chicago = DateTime.fromISO("2024-05-14T12:30:45.123", {
            zone: "America/Chicago",
          });
          for (const unit of ["day", "hour", "minute", "second", "millisecond"]) {
            expect(helsinki.hasSame(chicago, unit)).toBe(true);
            expect(chicago.hasSame(helsinki, unit)).toBe(true);
          }
        });
      });
    });
  }
});
