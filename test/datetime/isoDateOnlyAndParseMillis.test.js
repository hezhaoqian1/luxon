/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";
import { parseMillis } from "../../src/impl/util";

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

describe("ISO date-only with offset/zone and parseMillis precision", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips DateTime#toISO({ precision: 'years'|'months'|'days' }) via DateTime.fromISO", () => {
        withFrozenNow(nowTs, () => {
          const utcBase = DateTime.utc(1982, 5, 25);

          // Extended 6-digit year-only ISO strings with zone/offset remain unambiguous
          // (4-digit "HHMMZ" such as "2024Z" is basic ISO time per ISO 8601-1 and upstream Luxon).
          const parsedExtYear = DateTime.fromISO("+001982Z", { setZone: true });
          expect(parsedExtYear.isValid).toBe(true);
          expect(parsedExtYear.toISO()).toBe("1982-01-01T00:00:00.000Z");

          const parsedNegExtYear = DateTime.fromISO("-002024Z", { setZone: true });
          expect(parsedNegExtYear.isValid).toBe(true);
          expect(parsedNegExtYear.toISO()).toBe("-002024-01-01T00:00:00.000Z");

          const monthIso = utcBase.toISO({ precision: "months" });
          expect(monthIso).toBe("1982-05Z");
          const parsedMonth = DateTime.fromISO(monthIso, { setZone: true });
          expect(parsedMonth.isValid).toBe(true);
          expect(parsedMonth.toISO()).toBe("1982-05-01T00:00:00.000Z");

          const dayIso = utcBase.toISO({ precision: "days" });
          expect(dayIso).toBe("1982-05-25Z");
          const parsedDay = DateTime.fromISO(dayIso, { setZone: true });
          expect(parsedDay.isValid).toBe(true);
          expect(parsedDay.toISO()).toBe("1982-05-25T00:00:00.000Z");
        });
      });

      test("parses date-only ISO strings with numeric offset and/or [IANA] extended zone", () => {
        withFrozenNow(nowTs, () => {
          const withOffset = DateTime.fromISO("1982-05-25+02:00", { setZone: true });
          expect(withOffset.isValid).toBe(true);
          expect(withOffset.offset).toBe(120);
          expect(withOffset.toISO()).toBe("1982-05-25T00:00:00.000+02:00");

          const withIana = DateTime.fromISO("1982-05-25[America/New_York]", { setZone: true });
          expect(withIana.isValid).toBe(true);
          expect(withIana.zoneName).toBe("America/New_York");
          expect(withIana.offset).toBe(-240);
          expect(withIana.toISO({ extendedZone: true })).toBe(
            "1982-05-25T00:00:00.000-04:00[America/New_York]"
          );

          const withOffsetAndIana = DateTime.fromISO("1982-05-25-04:00[America/New_York]", {
            setZone: true,
          });
          expect(withOffsetAndIana.isValid).toBe(true);
          expect(withOffsetAndIana.zoneName).toBe("America/New_York");
          expect(withOffsetAndIana.offset).toBe(-240);
          expect(withOffsetAndIana.toISO({ extendedZone: true })).toBe(
            "1982-05-25T00:00:00.000-04:00[America/New_York]"
          );
        });
      });

      test("strictly rejects malformed ISO strings and bare-offset Interval endpoints", () => {
        withFrozenNow(nowTs, () => {
          for (const bad of ["2016-05-25+", "1982-05-25Z12", "2016-05-25T", "Z", "+02:00"]) {
            expect(DateTime.fromISO(bad, { setZone: true }).isValid).toBe(false);
          }

          for (const badIv of ["2007-03-01T13:00:00/Z", "2007-03-01T13:00:00/+02:00"]) {
            expect(Interval.fromISO(badIv).isValid).toBe(false);
          }
        });
      });

      test("parseMillis truncates 17+ digit fractions without rounding to 1000 and guards invalid inputs", () => {
        withFrozenNow(nowTs, () => {
          // 17+ digit all-9s fraction must truncate to 999, NEVER round up to 1000
          expect(parseMillis("99999999999999999")).toBe(999);
          expect(parseMillis("999999999999999999999999999999")).toBe(999);
          expect(parseMillis("1234567890123456789")).toBe(123);

          // End-to-end DateTime.fromISO with 17+ digit fractional seconds
          const isoNines = DateTime.fromISO("2024-05-14T12:00:00.99999999999999999Z", {
            setZone: true,
          });
          expect(isoNines.isValid).toBe(true);
          expect(isoNines.millisecond).toBe(999);

          // Short strings & numeric input (used by `uuu` token)
          expect(parseMillis("5")).toBe(500);
          expect(parseMillis("05")).toBe(50);
          expect(parseMillis("005")).toBe(5);
          expect(parseMillis("0")).toBe(0);
          expect(parseMillis(5)).toBe(500);
          expect(parseMillis(0)).toBe(0);

          // Empty / nullish -> undefined
          expect(parseMillis(undefined)).toBeUndefined();
          expect(parseMillis(null)).toBeUndefined();
          expect(parseMillis("")).toBeUndefined();

          // Negative string -> NaN
          expect(parseMillis("-5")).toBeNaN();
        });
      });
    });
  }
});
