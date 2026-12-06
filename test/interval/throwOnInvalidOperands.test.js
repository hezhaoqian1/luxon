/* global test expect describe */

import vm from "vm";
import { DateTime, Interval, Settings } from "../../src/luxon";
import { InvalidIntervalError } from "../../src/errors";
import Invalid from "../../src/impl/invalid";

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

function makeCrossRealmInvalidInterval(reason, explanation = null) {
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
    class Interval {
      constructor(invalid) {
        this.s = null;
        this.e = null;
        this.invalid = invalid;
        this.isLuxonInterval = true;
      }
      get isValid() {
        return this.invalidReason === null;
      }
      get invalidReason() {
        return this.invalid ? this.invalid.reason : null;
      }
      get invalidExplanation() {
        return this.invalid ? this.invalid.explanation : null;
      }
    }
    new Interval(new Invalid(reason, explanation));
    `,
    { reason, explanation }
  );
}

describe("Interval#intersection and Interval#union honor Settings.throwOnInvalid on invalid RHS", () => {
  test("throws InvalidIntervalError when throwOnInvalid is true and preserves invalid details when false", () => {
    let invalidRhs;
    let invalidRhsOther;
    withThrowOnInvalid(false, () => {
      invalidRhs = Interval.invalid("bad-rhs", "rhs explanation");
      invalidRhsOther = Interval.invalid("bad-other");
    });

    const valid = Interval.fromDateTimes(DateTime.utc(2024, 5, 1), DateTime.utc(2024, 5, 10));

    withThrowOnInvalid(false, () => {
      for (const op of ["intersection", "union"]) {
        const res = valid[op](invalidRhs);
        expect(Interval.isInterval(res)).toBe(true);
        expect(res.isValid).toBe(false);
        expect(res.invalid).toBe(invalidRhs.invalid);
        expect(res.invalidReason).toBe("bad-rhs");
        expect(res.invalidExplanation).toBe("rhs explanation");
      }
    });

    withThrowOnInvalid(true, () => {
      for (const op of ["intersection", "union"]) {
        let caught = null;
        try {
          valid[op](invalidRhs);
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(InvalidIntervalError);
        expect(caught.message).toContain("bad-rhs");
        expect(caught.message).toContain("rhs explanation");

        // Invalid receiver still returns itself without throwing
        expect(invalidRhs[op](valid)).toBe(invalidRhs);
        expect(invalidRhs[op](invalidRhsOther)).toBe(invalidRhs);
      }
    });
  });

  test("preserves string reason and explanation for cross-realm Interval operands", () => {
    const valid = Interval.fromDateTimes(DateTime.utc(2024, 5, 1), DateTime.utc(2024, 5, 10));
    const cases = [
      {
        rhs: makeCrossRealmInvalidInterval("bad-cross-rhs", "cross-realm explanation"),
        expectedReason: "bad-cross-rhs",
        expectedExplanation: "cross-realm explanation",
      },
      {
        rhs: makeCrossRealmInvalidInterval("bad-cross-no-expl"),
        expectedReason: "bad-cross-no-expl",
        expectedExplanation: null,
      },
      {
        rhs: makeCrossRealmInvalidInterval("", null),
        expectedReason: "invalid interval",
        expectedExplanation: null,
      },
    ];

    for (const { rhs, expectedReason, expectedExplanation } of cases) {
      expect(rhs).not.toBeInstanceOf(Object);
      expect(rhs).not.toBeInstanceOf(Interval);
      expect(rhs.invalid).not.toBeInstanceOf(Invalid);
      expect(Interval.isInterval(rhs)).toBe(true);
      expect(rhs.isValid).toBe(false);

      withThrowOnInvalid(false, () => {
        for (const op of ["intersection", "union"]) {
          const res = valid[op](rhs);
          expect(res).toBeInstanceOf(Interval);
          expect(Interval.isInterval(res)).toBe(true);
          expect(res.isValid).toBe(false);
          expect(res.invalid).toBeInstanceOf(Invalid);
          expect(typeof res.invalidReason).toBe("string");
          expect(res.invalidReason).toBe(expectedReason);
          expect(res.invalidExplanation).toBe(expectedExplanation);
        }
      });

      withThrowOnInvalid(true, () => {
        for (const op of ["intersection", "union"]) {
          let caught = null;
          try {
            valid[op](rhs);
          } catch (err) {
            caught = err;
          }
          expect(caught).toBeInstanceOf(InvalidIntervalError);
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
