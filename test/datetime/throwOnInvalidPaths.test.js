/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";
import { InvalidDateTimeError, InvalidIntervalError } from "../../src/errors";

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MAX_DATE = 8.64e15;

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
    return fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

function withDefaultZone(zone, fn) {
  const oldZone = Settings.defaultZone;
  try {
    Settings.defaultZone = zone;
    Settings.resetCaches();
    return fn();
  } finally {
    Settings.defaultZone = oldZone;
    Settings.resetCaches();
  }
}

describe("DateTime public paths honor Settings.throwOnInvalid while keeping invalid pass-through and internal probes safe", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("all 8 DateTime public paths return Invalid under throwOnInvalid = false and throw InvalidDateTimeError under throwOnInvalid = true", () => {
        withFrozenNow(nowTs, () => {
          const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });
          const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "UTC", locale: "en-US" });
          const minPlusDayUtc = DateTime.fromMillis(-MAX_DATE + DAY_MS, {
            zone: "UTC",
            locale: "en-US",
          });

          expect(maxUtc.isValid).toBe(true);
          expect(minUtc.isValid).toBe(true);
          expect(minPlusDayUtc.isValid).toBe(true);

          const invalidPaths = [
            () => DateTime.fromMillis(NaN),
            () => DateTime.fromMillis(0, { zone: "Invalid/Zone" }),
            () => DateTime.fromMillis(MAX_DATE, { zone: "UTC+2" }),
            () => DateTime.fromSeconds(NaN),
            () => DateTime.fromSeconds(8.64e12 + 1),
            () => DateTime.fromJSDate(new Date(NaN)),
            () => DateTime.fromJSDate(new Date(MAX_DATE), { zone: "UTC+2" }),
            () => withDefaultZone("Invalid/Zone", () => DateTime.now()),
            () => DateTime.utc(275760, 9, 14),
            () => DateTime.fromISO("+275760-09-13T00:00:00Z[Asia/Tokyo]", { setZone: true }),
            () => maxUtc.plus({ days: 1 }),
            () => minUtc.minus({ days: 1 }),
            () => maxUtc.setZone("UTC+2"),
            () => maxUtc.set({ year: 300000 }),
            () => minPlusDayUtc.startOf("year"),
          ];

          withThrowOnInvalid(false, () => {
            for (const fn of invalidPaths) {
              const dt = fn();
              expect(DateTime.isDateTime(dt)).toBe(true);
              expect(dt.isValid).toBe(false);
            }
          });

          withThrowOnInvalid(true, () => {
            for (const fn of invalidPaths) {
              expect(fn).toThrow(InvalidDateTimeError);
            }
          });
        });
      });

      test("already-invalid DateTime maintains invalidity without throwing or overwriting invalidReason", () => {
        withFrozenNow(nowTs, () => {
          const existingInvalid = withThrowOnInvalid(false, () =>
            DateTime.invalid("preexisting-invalid")
          );
          expect(existingInvalid.isValid).toBe(false);
          expect(existingInvalid.invalidReason).toBe("preexisting-invalid");

          const operations = [
            () => existingInvalid.setZone("UTC"),
            () => existingInvalid.setZone("Invalid/Zone"),
            () => existingInvalid.toLocal(),
            () => withDefaultZone("Invalid/Zone", () => existingInvalid.toLocal()),
            () => existingInvalid.toUTC(0.5),
            () => existingInvalid.set({ year: 2024 }),
            () => existingInvalid.plus({ days: 1 }),
            () => existingInvalid.minus({ days: 1 }),
            () => existingInvalid.startOf("day"),
            () => existingInvalid.endOf("day"),
          ];

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              for (const op of operations) {
                let res;
                expect(() => {
                  res = op();
                }).not.toThrow();
                expect(res).toBe(existingInvalid);
                expect(res.isValid).toBe(false);
                expect(res.invalidReason).toBe("preexisting-invalid");
              }
            });
          }
        });
      });

      test("internal probes stay non-throwing under throwOnInvalid = true and Interval overflows throw InvalidIntervalError", () => {
        withFrozenNow(nowTs, () => {
          const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });
          const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "UTC", locale: "en-US" });
          const prev12hUtc = DateTime.fromMillis(MAX_DATE - 12 * HOUR_MS, {
            zone: "UTC",
            locale: "en-US",
          });
          const edgeNegNy = DateTime.fromMillis(-MAX_DATE + DAY_MS, { zone: "America/New_York" });
          const crossZoneMinIv = Interval.fromDateTimes(
            minUtc,
            DateTime.fromMillis(-MAX_DATE + HOUR_MS, { zone: "UTC-1" })
          );

          expect(edgeNegNy.isValid).toBe(true);
          expect(crossZoneMinIv.isValid).toBe(true);

          const invalidIntervalOverflowPaths = [
            () => Interval.after(maxUtc, { days: 1 }),
            () => Interval.before(minUtc, { days: 1 }),
            () => Interval.fromISO("+275760-09-12T00:00:00Z/P10D"),
          ];

          withThrowOnInvalid(false, () => {
            for (const fn of invalidIntervalOverflowPaths) {
              const iv = fn();
              expect(Interval.isInterval(iv)).toBe(true);
              expect(iv.isValid).toBe(false);
            }
            expect(crossZoneMinIv.hasSame("day")).toBe(false);
          });

          withThrowOnInvalid(true, () => {
            for (const fn of invalidIntervalOverflowPaths) {
              let caught = null;
              try {
                fn();
              } catch (err) {
                caught = err;
              }
              expect(caught).toBeInstanceOf(InvalidIntervalError);
              expect(caught).not.toBeInstanceOf(InvalidDateTimeError);
            }

            // (1) isInDST on valid boundary date near -MAX_DATE & cross-zone -MAX_DATE Interval#hasSame
            expect(() => edgeNegNy.isInDST).not.toThrow();
            expect(edgeNegNy.isInDST).toBe(false);
            expect(() => crossZoneMinIv.hasSame("day")).not.toThrow();
            expect(crossZoneMinIv.hasSame("day")).toBe(false);

            // (2) DateTime#diff, toRelativeCalendar, Interval#splitBy, Interval#divideEqually near MAX_DATE
            let diffRes;
            expect(() => {
              diffRes = maxUtc.diff(prev12hUtc, "days");
            }).not.toThrow();
            expect(diffRes.isValid).toBe(true);
            expect(diffRes.days).toBeCloseTo(0.5, 5);

            expect(() => maxUtc.toRelativeCalendar({ base: prev12hUtc })).not.toThrow();
            expect(maxUtc.toRelativeCalendar({ base: prev12hUtc })).toBe("tomorrow");

            const iv10d = Interval.fromDateTimes(
              DateTime.fromMillis(MAX_DATE - 10 * DAY_MS, { zone: "UTC" }),
              maxUtc
            );
            let splitParts;
            expect(() => {
              splitParts = iv10d.splitBy({ days: 3 });
            }).not.toThrow();
            expect(splitParts).toHaveLength(4);

            const iv1s = Interval.fromDateTimes(
              DateTime.fromMillis(MAX_DATE - 1000, { zone: "UTC" }),
              maxUtc
            );
            let divParts;
            expect(() => {
              divParts = iv1s.divideEqually(3);
            }).not.toThrow();
            expect(divParts).toHaveLength(3);

            // (3) Settings.defaultZone = "Invalid/Zone" + throwOnInvalid = true with explicit valid zone
            withDefaultZone("Invalid/Zone", () => {
              let parsed;
              expect(() => {
                parsed = DateTime.fromFormat("1/2/2024", "D", { zone: "UTC", locale: "en-US" });
              }).not.toThrow();
              expect(parsed.isValid).toBe(true);
              expect(parsed.toISODate()).toBe("2024-01-02");
            });
          });
        });
      });
    });
  }
});
