/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";
import { InvalidArgumentError, InvalidDateTimeError, InvalidIntervalError } from "../../src/errors";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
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
    Settings.resetCaches();
    fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

describe("DateTime#plus/minus and Interval.after/before invalid Duration propagation", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    test(`DateTime#plus and DateTime#minus propagate invalid Duration under both throwOnInvalid modes (${season})`, () => {
      withFrozenNow(nowTs, () => {
        let invDur;
        let invDurNoExpl;
        let invDurFromIso;
        let invDt;
        withThrowOnInvalid(false, () => {
          invDur = Duration.invalid("bad-dur", "invalid duration input");
          invDurNoExpl = Duration.invalid("bad-dur-no-expl");
          invDurFromIso = Duration.fromISO("not-a-duration");
          invDt = DateTime.invalid("bad-dt", "invalid datetime receiver");
        });

        const base = DateTime.utc(2024, 1, 1, 12, 0, 0);

        withThrowOnInvalid(false, () => {
          for (const op of ["plus", "minus"]) {
            for (const dur of [invDur, invDurNoExpl, invDurFromIso]) {
              let res;
              expect(() => {
                res = base[op](dur);
              }).not.toThrow();
              expect(DateTime.isDateTime(res)).toBe(true);
              expect(res.isValid).toBe(false);
              expect(res.invalidReason).toBe(dur.invalidReason);
              expect(res.invalidExplanation).toBe(dur.invalidExplanation);
            }

            // Pre-existing invalid DateTime returns itself without throwing
            const invRes = invDt[op](invDur);
            expect(invRes).toBe(invDt);
            expect(invRes.isValid).toBe(false);
            expect(invRes.invalidReason).toBe("bad-dt");
          }
        });

        withThrowOnInvalid(true, () => {
          for (const op of ["plus", "minus"]) {
            for (const dur of [invDur, invDurNoExpl, invDurFromIso]) {
              let caught = null;
              try {
                base[op](dur);
              } catch (err) {
                caught = err;
              }
              expect(caught).toBeInstanceOf(InvalidDateTimeError);
              expect(caught).not.toBeInstanceOf(InvalidArgumentError);
              expect(caught.message).toContain(dur.invalidReason);
              if (dur.invalidExplanation) {
                expect(caught.message).toContain(dur.invalidExplanation);
              }
            }

            // Pre-existing invalid DateTime returns itself without throwing
            let invRes;
            expect(() => {
              invRes = invDt[op](invDur);
            }).not.toThrow();
            expect(invRes).toBe(invDt);
            expect(invRes.isValid).toBe(false);
            expect(invRes.invalidReason).toBe("bad-dt");

            // Non-DurationLike invalid argument still throws InvalidArgumentError
            for (const badArg of [null, undefined, "123", { hours: NaN }]) {
              expect(() => base[op](badArg)).toThrow(InvalidArgumentError);
            }
          }
        });
      });
    });

    test(`Interval.after and Interval.before propagate invalid Duration under both throwOnInvalid modes (${season})`, () => {
      withFrozenNow(nowTs, () => {
        let invDur;
        let invDt;
        withThrowOnInvalid(false, () => {
          invDur = Duration.invalid("bad-dur", "invalid duration input");
          invDt = DateTime.invalid("bad-dt", "invalid datetime input");
        });

        const base = DateTime.utc(2024, 1, 1, 12, 0, 0);
        const validDtInputs = [
          base,
          { year: 2024, month: 1, day: 1 },
          new Date(Date.UTC(2024, 0, 1)),
        ];
        const cases = [
          ["after", "missing or invalid end"],
          ["before", "missing or invalid start"],
        ];

        withThrowOnInvalid(false, () => {
          for (const dtInput of validDtInputs) {
            for (const [method, expectedReason] of cases) {
              let iv;
              expect(() => {
                iv = Interval[method](dtInput, invDur);
              }).not.toThrow();
              expect(Interval.isInterval(iv)).toBe(true);
              expect(iv.isValid).toBe(false);
              expect(iv.invalidReason).toBe(expectedReason);
            }
          }

          for (const [method] of cases) {
            const iv = Interval[method](invDt, invDur);
            expect(Interval.isInterval(iv)).toBe(true);
            expect(iv.isValid).toBe(false);
            expect(iv.invalidReason).toBe("missing or invalid start");
          }
        });

        withThrowOnInvalid(true, () => {
          for (const dtInput of validDtInputs) {
            for (const [method, expectedReason] of cases) {
              let caught = null;
              try {
                Interval[method](dtInput, invDur);
              } catch (err) {
                caught = err;
              }
              expect(caught).toBeInstanceOf(InvalidIntervalError);
              expect(caught).not.toBeInstanceOf(InvalidDateTimeError);
              expect(caught).not.toBeInstanceOf(InvalidArgumentError);
              expect(caught.message).toContain(expectedReason);
            }
          }

          for (const [method] of cases) {
            let caught = null;
            try {
              Interval[method](invDt, invDur);
            } catch (err) {
              caught = err;
            }
            expect(caught).toBeInstanceOf(InvalidIntervalError);
            expect(caught).not.toBeInstanceOf(InvalidDateTimeError);
            expect(caught).not.toBeInstanceOf(InvalidArgumentError);
          }
        });
      });
    });
  }
});
