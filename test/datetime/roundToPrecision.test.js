/* global test expect */
import { DateTime, Duration } from "../../src/luxon";
import { roundTo } from "../../src/impl/util";

const ROUNDINGS = ["trunc", "floor", "ceil", "expand", "round"];

test("DateTime#toRelative formats exact fractional hours and minutes without IEEE-754 scaling drift", () => {
  const base = DateTime.utc(2024, 6, 1, 0, 0, 0, { locale: "en-US" });

  for (const rounding of ROUNDINGS) {
    // 69 min = exact 1.15 hours (1.15 * 100 === 114.99999999999999)
    expect(base.plus({ minutes: 69 }).toRelative({ base, round: false, rounding })).toBe(
      "in 1.15 hours"
    );
    expect(base.minus({ minutes: 69 }).toRelative({ base, round: false, rounding })).toBe(
      "1.15 hours ago"
    );

    // 123 min = exact 2.05 hours (2.05 * 100 === 204.99999999999997)
    expect(base.plus({ minutes: 123 }).toRelative({ base, round: false, rounding })).toBe(
      "in 2.05 hours"
    );
    expect(base.minus({ minutes: 123 }).toRelative({ base, round: false, rounding })).toBe(
      "2.05 hours ago"
    );

    // 66 min = exact 1.1 hours (1.1 * 100 === 110.00000000000001)
    expect(base.plus({ minutes: 66 }).toRelative({ base, round: false, rounding })).toBe(
      "in 1.1 hours"
    );
    expect(base.minus({ minutes: 66 }).toRelative({ base, round: false, rounding })).toBe(
      "1.1 hours ago"
    );
  }

  // Exact halfway fraction: 60 min + 18 sec = exact 1.005 hours (1.005 * 100 === 100.49999999999999)
  expect(
    base.plus({ minutes: 60, seconds: 18 }).toRelative({ base, round: false, rounding: "round" })
  ).toBe("in 1.01 hours");
});

test("DateTime#toRelative preserves all exact 0.05-hour and 0.05-minute fractions across rounding modes", () => {
  const base = DateTime.utc(2024, 6, 1, 0, 0, 0, { locale: "en-US" });

  for (let m = 60; m <= 1437; m += 9) {
    const exactHundredths = (m / 3) * 5;
    const exactStr = String(exactHundredths / 100);
    const unitWord = exactHundredths === 100 ? "hour" : "hours";
    for (const sign of [1, -1]) {
      const dt = base.plus({ minutes: sign * m });
      const expected = sign > 0 ? `in ${exactStr} ${unitWord}` : `${exactStr} ${unitWord} ago`;
      for (const rounding of ROUNDINGS) {
        expect(dt.toRelative({ base, round: false, rounding })).toBe(expected);
      }
    }
  }

  for (let s = 63; s <= 1197; s += 9) {
    const exactHundredths = (s / 3) * 5;
    const exactStr = String(exactHundredths / 100);
    for (const sign of [1, -1]) {
      const dt = base.plus({ seconds: sign * s });
      const expected = sign > 0 ? `in ${exactStr} minutes` : `${exactStr} minutes ago`;
      for (const rounding of ROUNDINGS) {
        expect(dt.toRelative({ base, round: false, rounding })).toBe(expected);
      }
    }
  }
});

test("roundTo snaps IEEE-754 scaling dust across digits 0..6, negative numbers, and negative digits", () => {
  const exactCases = [
    { val: 0.3 / 0.1, digits: 0, expected: 3 },
    { val: -(0.3 / 0.1), digits: 0, expected: -3 },
    { val: 0.1 + 0.2, digits: 1, expected: 0.3 },
    { val: -(0.1 + 0.2), digits: 1, expected: -0.3 },
    { val: 69 / 60, digits: 2, expected: 1.15 },
    { val: -69 / 60, digits: 2, expected: -1.15 },
    { val: 123 / 60, digits: 2, expected: 2.05 },
    { val: -123 / 60, digits: 2, expected: -2.05 },
    { val: 66 / 60, digits: 2, expected: 1.1 },
    { val: -66 / 60, digits: 2, expected: -1.1 },
    { val: 0.14, digits: 2, expected: 0.14 },
    { val: 0.29, digits: 2, expected: 0.29 },
    { val: 0.58, digits: 2, expected: 0.58 },
    { val: 32.001, digits: 3, expected: 32.001 },
    { val: -32.001, digits: 3, expected: -32.001 },
    { val: 2.0001, digits: 4, expected: 2.0001 },
    { val: -2.0001, digits: 4, expected: -2.0001 },
    { val: 0.12501, digits: 5, expected: 0.12501 },
    { val: 1.000007, digits: 6, expected: 1.000007 },
    { val: -1.000007, digits: 6, expected: -1.000007 },
    { val: 700, digits: -2, expected: 700 },
    { val: -700, digits: -2, expected: -700 },
  ];

  for (const { val, digits, expected } of exactCases) {
    for (const rounding of ROUNDINGS) {
      expect(roundTo(val, digits, rounding)).toBe(expected);
    }
  }

  expect(roundTo(1.005, 2, "round")).toBe(1.01);
  expect(roundTo(-1.005, 2, "round")).toBe(-1);
  expect(roundTo(-0.055, 2, "round")).toBe(-0.05);
  expect(roundTo(23.495, 2, "round")).toBe(23.5);

  // +-MAX_DATE year-scale exact hundredths still snap cleanly
  for (const rounding of ROUNDINGS) {
    expect(roundTo(273844.15, 2, rounding)).toBe(273844.15);
    expect(roundTo(-273844.15, 2, rounding)).toBe(-273844.15);
  }
});

test("roundTo does not over-snap genuine non-dust values or tiny nonzero values", () => {
  expect(roundTo(1.149999, 2, "trunc")).toBe(1.14);
  expect(roundTo(1.149999, 2, "floor")).toBe(1.14);
  expect(roundTo(1.149999, 2, "ceil")).toBe(1.15);
  expect(roundTo(1.149999, 2, "expand")).toBe(1.15);
  expect(roundTo(1.149999, 2, "round")).toBe(1.15);

  expect(roundTo(-1.149999, 2, "trunc")).toBe(-1.14);
  expect(roundTo(-1.149999, 2, "ceil")).toBe(-1.14);
  expect(roundTo(-1.149999, 2, "floor")).toBe(-1.15);
  expect(roundTo(-1.149999, 2, "expand")).toBe(-1.15);

  expect(roundTo(1.150001, 2, "trunc")).toBe(1.15);
  expect(roundTo(1.150001, 2, "floor")).toBe(1.15);
  expect(roundTo(1.150001, 2, "ceil")).toBe(1.16);
  expect(roundTo(1.150001, 2, "expand")).toBe(1.16);

  expect(roundTo(1.15 - 1e-12, 2, "trunc")).toBe(1.14);
  expect(roundTo(1.15 - 1e-12, 2, "floor")).toBe(1.14);
  expect(roundTo(1.1 + 1e-12, 2, "expand")).toBe(1.11);
  expect(roundTo(1.1 + 1e-12, 2, "ceil")).toBe(1.11);
  expect(roundTo(1.004999, 2, "round")).toBe(1);

  // Tiny nonzero values must not be snapped down to zero
  expect(roundTo(1e-18, 0, "ceil")).toBe(1);
  expect(roundTo(1e-18, 0, "expand")).toBe(1);
  expect(roundTo(-1e-18, 0, "floor")).toBe(-1);
  expect(roundTo(-1e-18, 0, "expand")).toBe(-1);
  expect(Object.is(roundTo(-1e-18, 0, "trunc"), -0)).toBe(true);

  // Real 1ms offsets on 1 year must not be snapped away
  const base = DateTime.utc(2024, 6, 1, 0, 0, 0, { locale: "en-US" });
  expect(
    base.plus({ years: 1, milliseconds: 1 }).toRelative({ base, round: false, rounding: "expand" })
  ).toBe("in 1.01 years");
  expect(
    base
      .plus({ years: 1, milliseconds: -1 })
      .toRelative({ base, unit: "years", round: false, rounding: "trunc" })
  ).toBe("in 0.99 years");
});

test("roundTo preserves +-0, non-finite inputs, and invalid rounding error", () => {
  for (const digits of [0, 2, 6]) {
    for (const rounding of ROUNDINGS) {
      expect(Object.is(roundTo(0, digits, rounding), 0)).toBe(true);
      expect(Object.is(roundTo(-0, digits, rounding), -0)).toBe(true);
      expect(Number.isNaN(roundTo(NaN, digits, rounding))).toBe(true);
      expect(roundTo(Infinity, digits, rounding)).toBe(Infinity);
      expect(roundTo(-Infinity, digits, rounding)).toBe(-Infinity);
    }
  }

  expect(roundTo(1e308, 0, "round")).toBe(1e308);
  expect(() => roundTo(1.5, 2, "invalid")).toThrow(RangeError);
});

test("DateTime#toRelative near MAX_DATE does not round up under trunc", () => {
  const epoch = DateTime.fromMillis(0, { zone: "UTC", locale: "en-US" });
  expect(
    DateTime.fromMillis(8.64e15 - 33, { zone: "UTC", locale: "en-US" }).toRelative({
      base: epoch,
      unit: "seconds",
      round: false,
    })
  ).toBe("in 8639999999999.96 seconds");
});

test("DateTime#toRelative preserves floor <= round <= ceil ordering at large millisecond scales", () => {
  const epoch = DateTime.fromMillis(0, { zone: "UTC", locale: "en-US" });
  const largeDt = DateTime.fromMillis(7880000000000044, { zone: "UTC", locale: "en-US" });
  expect(
    largeDt.toRelative({ base: epoch, unit: "seconds", round: false, rounding: "floor" })
  ).toBe("in 7880000000000.04 seconds");
  expect(
    largeDt.toRelative({ base: epoch, unit: "seconds", round: false, rounding: "trunc" })
  ).toBe("in 7880000000000.04 seconds");
  expect(
    largeDt.toRelative({ base: epoch, unit: "seconds", round: false, rounding: "round" })
  ).toBe("in 7880000000000.04 seconds");
  expect(largeDt.toRelative({ base: epoch, unit: "seconds", round: false, rounding: "ceil" })).toBe(
    "in 7880000000000.05 seconds"
  );
  expect(
    largeDt.toRelative({ base: epoch, unit: "seconds", round: false, rounding: "expand" })
  ).toBe("in 7880000000000.05 seconds");
});

test("Duration#toISO does not snap macroscopic sub-millisecond fractions at large second counts", () => {
  expect(Duration.fromObject({ seconds: 113000000000.00044 }).toISO()).toBe("PT113000000000S");
});

test("roundTo preserves monotonicity and bounds for macroscopic fractions up to 2^52", () => {
  const x4a = 2 ** 49 + 0.25;
  expect(roundTo(x4a, 0, "ceil")).toBe(2 ** 49 + 1);
  expect(roundTo(x4a, 0, "ceil")).toBeGreaterThanOrEqual(x4a);
  expect(roundTo(x4a, 0, "floor")).toBe(2 ** 49);
  expect(roundTo(x4a, 0, "round")).toBe(2 ** 49);

  const x4b = 2 ** 50 + 0.5;
  expect(roundTo(x4b, 0, "trunc")).toBe(2 ** 50);
  expect(roundTo(x4b, 0, "trunc")).toBeLessThanOrEqual(x4b);
  expect(roundTo(x4b, 0, "floor")).toBe(2 ** 50);
  expect(roundTo(x4b, 0, "round")).toBe(2 ** 50 + 1);
  expect(roundTo(x4b, 0, "ceil")).toBe(2 ** 50 + 1);

  for (const exp of [-18, -6, 0, 10, 20, 30, 40, 48, 49, 50, 51, 52]) {
    const baseVal = exp < 0 ? 10 ** exp : 2 ** exp;
    for (const sign of [1, -1]) {
      for (const offset of [0, 0.25, 0.44, 0.5, 0.75]) {
        const x = sign * (baseVal + offset);
        const fl = roundTo(x, 0, "floor");
        const rd = roundTo(x, 0, "round");
        const cl = roundTo(x, 0, "ceil");
        const tr = roundTo(x, 0, "trunc");
        expect(fl).toBeLessThanOrEqual(rd);
        expect(rd).toBeLessThanOrEqual(cl);
        expect(fl).toBeLessThanOrEqual(tr);
        expect(tr).toBeLessThanOrEqual(cl);
      }
    }
  }
});
