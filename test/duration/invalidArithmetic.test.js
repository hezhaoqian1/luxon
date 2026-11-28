/* global test expect describe */

import { Duration, Settings } from "../../src/luxon";
import { InvalidArgumentError } from "../../src/errors";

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

describe("Duration#plus and Duration#minus invalid operand propagation", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    test(`valid.plus(invalid) and valid.minus(invalid) return the invalid Duration under both throwOnInvalid modes (${season})`, () => {
      withFrozenNow(nowTs, () => {
        let inv;
        let invOther;
        let invFromIso;
        withThrowOnInvalid(false, () => {
          inv = Duration.invalid("bad-rhs", "rhs explanation");
          invOther = Duration.invalid("bad-other");
          invFromIso = Duration.fromISO("not-an-iso-duration");
        });

        for (const throwMode of [false, true]) {
          withThrowOnInvalid(throwMode, () => {
            const valid = Duration.fromObject({ hours: 2, minutes: 30 });

            for (const op of ["plus", "minus"]) {
              for (const invalidRhs of [inv, invOther, invFromIso]) {
                let resRhs;
                expect(() => {
                  resRhs = valid[op](invalidRhs);
                }).not.toThrow();
                expect(resRhs).toBe(invalidRhs);
                expect(Duration.isDuration(resRhs)).toBe(true);
                expect(resRhs.isValid).toBe(false);
                expect(resRhs.invalidReason).toBe(invalidRhs.invalidReason);
                expect(resRhs.invalidExplanation).toBe(invalidRhs.invalidExplanation);
              }

              // Invalid receiver with valid rhs returns receiver without throwing
              let resLhs;
              expect(() => {
                resLhs = inv[op](valid);
              }).not.toThrow();
              expect(resLhs).toBe(inv);
              expect(resLhs.isValid).toBe(false);
              expect(resLhs.invalidReason).toBe("bad-rhs");

              // Invalid receiver with invalid rhs: receiver wins without throwing
              expect(inv[op](invOther)).toBe(inv);

              // Non-DurationLike invalid arguments still throw InvalidArgumentError
              for (const badArg of [null, undefined, "123", { hours: NaN }]) {
                expect(() => valid[op](badArg)).toThrow(InvalidArgumentError);
              }
            }

            // Sanity check: valid arithmetic remains unchanged
            expect(valid.plus({ minutes: 45 }).toObject()).toEqual({ hours: 2, minutes: 75 });
            expect(valid.minus({ minutes: 15 }).toObject()).toEqual({ hours: 2, minutes: 15 });
          });
        }
      });
    });
  }
});
