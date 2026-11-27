/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";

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

describe("Interval hardening (fromISO brackets, splitBy/divideEqually, merge/xor/difference)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Interval.fromISO splits on '/' outside [IANA] brackets and rejects malformed inputs", () => {
        withFrozenNow(nowTs, () => {
          const twoEnded = Interval.fromISO(
            "2020-01-01T00:00[America/New_York]/2020-01-02T00:00[America/New_York]",
            { setZone: true }
          );
          expect(twoEnded.isValid).toBe(true);
          expect(twoEnded.start.zoneName).toBe("America/New_York");
          expect(twoEnded.end.zoneName).toBe("America/New_York");
          expect(twoEnded.start.toISO({ extendedZone: true })).toBe(
            "2020-01-01T00:00:00.000-05:00[America/New_York]"
          );
          expect(twoEnded.end.toISO({ extendedZone: true })).toBe(
            "2020-01-02T00:00:00.000-05:00[America/New_York]"
          );
          expect(twoEnded.length("hours")).toBe(24);

          // 3-segment IANA zone containing two slashes inside brackets
          const nestedIana = Interval.fromISO(
            "2020-01-01T00:00[America/Argentina/Buenos_Aires]/P1D",
            { setZone: true }
          );
          expect(nestedIana.isValid).toBe(true);
          expect(nestedIana.start.zoneName).toBe("America/Argentina/Buenos_Aires");
          expect(nestedIana.end.zoneName).toBe("America/Argentina/Buenos_Aires");
          expect(nestedIana.start.toISODate()).toBe("2020-01-01");
          expect(nestedIana.end.toISODate()).toBe("2020-01-02");

          // Duration-first form with bracketed IANA end
          const durFirst = Interval.fromISO("P1D/2020-01-02T00:00[America/New_York]", {
            setZone: true,
          });
          expect(durFirst.isValid).toBe(true);
          expect(durFirst.start.zoneName).toBe("America/New_York");
          expect(durFirst.start.toISODate()).toBe("2020-01-01");
          expect(durFirst.end.toISODate()).toBe("2020-01-02");

          // Rejection redlines: repeating intervals, unclosed/extra brackets, empty endpoints
          const malformed = [
            "R5/2008-03-01T13:00:00Z/P1Y",
            "2020-01-01T00:00[America/New_York/2020-01-02T00:00",
            "2020-01-01T00:00]/2020-01-02T00:00",
            "2020-01-01T00:00[America/New_York]]/2020-01-02T00:00",
            "/2020-01-02T00:00",
            "2020-01-01T00:00/",
            "/",
          ];
          for (const bad of malformed) {
            expect(Interval.fromISO(bad, { setZone: true }).isValid).toBe(false);
          }
        });
      });

      test("splitBy and divideEqually safely return [] for negative, non-advancing, zero, NaN, or infinite inputs", () => {
        withFrozenNow(nowTs, () => {
          const feb2023 = Interval.fromDateTimes(
            DateTime.utc(2023, 2, 1),
            DateTime.utc(2023, 3, 1)
          );

          // Negative duration must return [] without hanging
          expect(feb2023.splitBy(Duration.fromObject({ hours: -1 }))).toEqual([]);
          expect(feb2023.splitBy({ days: -1 })).toEqual([]);
          expect(feb2023.splitBy({ milliseconds: 0 })).toEqual([]);

          // Mixed-sign calendar duration stepping backwards on 28-day Feb 2023 (+1m - 29d = -1d)
          expect(feb2023.splitBy({ months: 1, days: -29 })).toEqual([]);

          // Invalid duration
          expect(feb2023.splitBy(Duration.invalid("bad"))).toEqual([]);

          // divideEqually edge inputs: 0, negative, NaN, Infinity
          expect(feb2023.divideEqually(0)).toEqual([]);
          expect(feb2023.divideEqually(-1)).toEqual([]);
          expect(feb2023.divideEqually(-5)).toEqual([]);
          expect(feb2023.divideEqually(NaN)).toEqual([]);
          expect(feb2023.divideEqually(Infinity)).toEqual([]);
          expect(feb2023.divideEqually(-Infinity)).toEqual([]);
        });
      });

      test("Interval.merge does not mutate the caller's input array order", () => {
        withFrozenNow(nowTs, () => {
          const ivLate = Interval.fromDateTimes(DateTime.utc(2024, 1, 5), DateTime.utc(2024, 1, 6));
          const ivEarly = Interval.fromDateTimes(
            DateTime.utc(2024, 1, 1),
            DateTime.utc(2024, 1, 2)
          );
          const ivMid = Interval.fromDateTimes(DateTime.utc(2024, 1, 2), DateTime.utc(2024, 1, 3));
          const input = [ivLate, ivEarly, ivMid];
          const snapshot = input.slice();

          const merged = Interval.merge(input);
          expect(input).toEqual(snapshot);
          expect(input[0]).toBe(ivLate);
          expect(input[1]).toBe(ivEarly);
          expect(input[2]).toBe(ivMid);
          expect(merged.length).toBe(2);
          expect(
            merged[0].equals(
              Interval.fromDateTimes(DateTime.utc(2024, 1, 1), DateTime.utc(2024, 1, 3))
            )
          ).toBe(true);
          expect(merged[1].equals(ivLate)).toBe(true);
        });
      });

      test("Interval.xor and Interval#difference handle invalid intervals and non-interval items safely", () => {
        withFrozenNow(nowTs, () => {
          const iv1 = Interval.fromDateTimes(
            DateTime.utc(2024, 1, 1, 8),
            DateTime.utc(2024, 1, 1, 10)
          );
          const iv2 = Interval.fromDateTimes(
            DateTime.utc(2024, 1, 1, 9),
            DateTime.utc(2024, 1, 1, 11)
          );
          const invalid = Interval.invalid("bad");

          // xor with Invalid Interval mixed in must not throw and ignores invalid entries
          const xorWithInvalid = Interval.xor([iv1, invalid, iv2]);
          expect(xorWithInvalid.length).toBe(2);
          expect(
            xorWithInvalid[0].equals(
              Interval.fromDateTimes(DateTime.utc(2024, 1, 1, 8), DateTime.utc(2024, 1, 1, 9))
            )
          ).toBe(true);
          expect(
            xorWithInvalid[1].equals(
              Interval.fromDateTimes(DateTime.utc(2024, 1, 1, 10), DateTime.utc(2024, 1, 1, 11))
            )
          ).toBe(true);

          // Guardrail matching test/interval/many.test.js:184-185 (function/non-object items tolerated)
          const dummyFn = () => {};
          const xorWithJunk = Interval.xor([iv1, dummyFn, 11, null, undefined]);
          expect(xorWithJunk.length).toBe(1);
          expect(xorWithJunk[0].equals(iv1)).toBe(true);

          // difference on an invalid receiver returns [] without throwing
          expect(invalid.difference(iv1)).toEqual([]);
          expect(invalid.difference(invalid)).toEqual([]);

          // valid.difference(invalid) preserves valid interval without throwing
          const validMinusInvalid = iv1.difference(invalid);
          expect(validMinusInvalid.length).toBe(1);
          expect(validMinusInvalid[0].equals(iv1)).toBe(true);
        });
      });
    });
  }
});
