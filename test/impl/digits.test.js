/* global test expect */
import { DateTime } from "../../src/luxon";
import { parseDigits, digitRegex } from "../../src/impl/digits";

test("parseDigits parses all fullwide digits including 8 (U+FF18) and 9 (U+FF19)", () => {
  expect(parseDigits("０１２３４５６７８９")).toBe(123456789);
  expect(parseDigits("８")).toBe(8);
  expect(parseDigits("９")).toBe(9);
  expect(parseDigits("２０２８")).toBe(2028);
  expect(parseDigits("１９９８")).toBe(1998);
});

test("DateTime.fromFormat parses fullwide dates containing digits 8 and 9", () => {
  const dt = DateTime.fromFormat("２０２８-０９-１８ １９:４８:５９", "yyyy-MM-dd HH:mm:ss", {
    numberingSystem: "fullwide",
    zone: "utc",
  });

  expect(dt.isValid).toBe(true);
  expect(dt.year).toBe(2028);
  expect(dt.month).toBe(9);
  expect(dt.day).toBe(18);
  expect(dt.hour).toBe(19);
  expect(dt.minute).toBe(48);
  expect(dt.second).toBe(59);

  // Round-trip through toFormat with fullwide numberingSystem
  const formatted = dt.toFormat("yyyy-MM-dd HH:mm:ss");
  expect(formatted).toBe("２０２８-０９-１８ １９:４８:５９");
  const roundTripped = DateTime.fromFormat(formatted, "yyyy-MM-dd HH:mm:ss", {
    numberingSystem: "fullwide",
    zone: "utc",
  });
  expect(roundTripped.toMillis()).toBe(dt.toMillis());
});

test("parseDigits parses all hanidec digits and rejects literal pipe '|'", () => {
  expect(parseDigits("〇一二三四五六七八九")).toBe(123456789);
  expect(parseDigits("二〇二八")).toBe(2028);
  expect(parseDigits("|")).toBeNaN();
  expect(parseDigits("二|二四")).toBeNaN();
});

test("digitRegex for hanidec matches Chinese decimal digits and does not match '|'", () => {
  const re = digitRegex({ numberingSystem: "hanidec" });
  for (const ch of "〇一二三四五六七八九") {
    expect(re.test(ch)).toBe(true);
  }
  expect(re.test("|")).toBe(false);
});

test("DateTime.fromFormat parses valid hanidec dates and rejects inputs containing '|'", () => {
  const valid = DateTime.fromFormat("二〇二八-〇九-一八", "yyyy-MM-dd", {
    numberingSystem: "hanidec",
    zone: "utc",
  });
  expect(valid.isValid).toBe(true);
  expect(valid.year).toBe(2028);
  expect(valid.month).toBe(9);
  expect(valid.day).toBe(18);

  const withPipe = DateTime.fromFormat("二|二八-〇九-一八", "yyyy-MM-dd", {
    numberingSystem: "hanidec",
    zone: "utc",
  });
  expect(withPipe.isValid).toBe(false);
});

test("parseDigits returns NaN when non-digit characters are mixed into non-Latin digits", () => {
  expect(parseDigits("２０x８")).toBeNaN();
  expect(parseDigits("二〇x八")).toBeNaN();
});
