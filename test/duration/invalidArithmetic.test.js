/* global test expect describe */

import vm from "vm";
import { Duration, Settings } from "../../src/luxon";
import { InvalidArgumentError, InvalidDurationError } from "../../src/errors";
import Invalid from "../../src/impl/invalid";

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

function makeCrossRealmInvalidDuration(reason, explanation = null) {
  return vm.runInNewContext(
    `
    class Invalid {
      constructor(r, e) {
        this.reason = r;
        this.explanation = e;
      }
      toMessage() {
        return this.explanation ? this.reason + ": " + this.explanation : this.reason;
      }
    }
    class Duration {
      constructor(invalid) {
        this.invalid = invalid;
        this.isLuxonDuration = true;
      }
      get isValid() {
        return this.invalid === null;
      }
      get invalidReason() {
        return this.invalid ? this.invalid.reason : null;
      }
      get invalidExplanation() {
        return this.invalid ? this.invalid.explanation : null;
      }
    }
    new Duration(new Invalid(reason, explanation));
    `,
    { reason, explanation }
  );
}

describe("Duration#plus and Duration#minus invalid operand propagation", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    test(`valid.plus(invalid) and valid.minus(invalid) honor Settings.throwOnInvalid while invalid receivers stay non-throwing (${season})`, () => {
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
                if (throwMode) {
                  let caught = null;
                  try {
                    valid[op](invalidRhs);
                  } catch (err) {
                    caught = err;
                  }
                  expect(caught).toBeInstanceOf(InvalidDurationError);
                  expect(caught.message).toContain(invalidRhs.invalidReason);
                  if (invalidRhs.invalidExplanation) {
                    expect(caught.message).toContain(invalidRhs.invalidExplanation);
                  }
                } else {
                  let resRhs;
                  expect(() => {
                    resRhs = valid[op](invalidRhs);
                  }).not.toThrow();
                  expect(Duration.isDuration(resRhs)).toBe(true);
                  expect(resRhs.isValid).toBe(false);
                  expect(resRhs.invalid).toBe(invalidRhs.invalid);
                  expect(resRhs.invalidReason).toBe(invalidRhs.invalidReason);
                  expect(resRhs.invalidExplanation).toBe(invalidRhs.invalidExplanation);
                }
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

  test("valid.plus(invalid) and valid.minus(invalid) preserve string reason and explanation for cross-realm Duration operands", () => {
    const valid = Duration.fromObject({ hours: 2, minutes: 30 });
    const cases = [
      {
        rhs: makeCrossRealmInvalidDuration("bad-cross-rhs", "cross-realm explanation"),
        expectedReason: "bad-cross-rhs",
        expectedExplanation: "cross-realm explanation",
      },
      {
        rhs: makeCrossRealmInvalidDuration("bad-cross-no-expl"),
        expectedReason: "bad-cross-no-expl",
        expectedExplanation: null,
      },
      {
        rhs: makeCrossRealmInvalidDuration("", null),
        expectedReason: "invalid duration",
        expectedExplanation: null,
      },
    ];

    for (const { rhs, expectedReason, expectedExplanation } of cases) {
      expect(rhs).not.toBeInstanceOf(Object);
      expect(rhs).not.toBeInstanceOf(Duration);
      expect(rhs.invalid).not.toBeInstanceOf(Invalid);
      expect(Duration.isDuration(rhs)).toBe(true);
      expect(rhs.isValid).toBe(false);

      withThrowOnInvalid(false, () => {
        for (const op of ["plus", "minus"]) {
          const res = valid[op](rhs);
          expect(res).toBeInstanceOf(Duration);
          expect(Duration.isDuration(res)).toBe(true);
          expect(res.isValid).toBe(false);
          expect(res.invalid).toBeInstanceOf(Invalid);
          expect(typeof res.invalidReason).toBe("string");
          expect(res.invalidReason).toBe(expectedReason);
          expect(res.invalidExplanation).toBe(expectedExplanation);
        }
      });

      withThrowOnInvalid(true, () => {
        for (const op of ["plus", "minus"]) {
          let caught = null;
          try {
            valid[op](rhs);
          } catch (err) {
            caught = err;
          }
          expect(caught).toBeInstanceOf(InvalidDurationError);
          expect(caught.message).toContain(expectedReason);
          expect(caught.message).not.toContain("[object Object]");
          if (expectedExplanation) {
            expect(caught.message).toContain(expectedExplanation);
          }
        }
      });
    }
  });
});
