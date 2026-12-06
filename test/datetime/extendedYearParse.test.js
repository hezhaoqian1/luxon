/* global test expect describe */

import { DateTime } from "../../src/luxon";

describe("Extended 6-digit signed years in ISO week, ISO ordinal, and SQL parsing", () => {
  test("DateTime.fromISO parses extended-year ISO week dates", () => {
    const pos = DateTime.fromISO("+012000-W24-4", { zone: "utc" });
    expect(pos.isValid).toBe(true);
    expect(pos.weekYear).toBe(12000);
    expect(pos.weekNumber).toBe(24);
    expect(pos.weekday).toBe(4);

    const neg = DateTime.fromISO("-000045-W24-3T12:30:00Z", { setZone: true });
    expect(neg.isValid).toBe(true);
    expect(neg.weekYear).toBe(-45);
    expect(neg.weekNumber).toBe(24);
    expect(neg.weekday).toBe(3);
    expect(neg.hour).toBe(12);
    expect(neg.minute).toBe(30);
  });

  test("DateTime.fromISO parses extended-year ISO ordinal dates", () => {
    const pos = DateTime.fromISO("+012000-167", { zone: "utc" });
    expect(pos.isValid).toBe(true);
    expect(pos.year).toBe(12000);
    expect(pos.ordinal).toBe(167);

    const neg = DateTime.fromISO("-000045-167T08:15:00Z", { setZone: true });
    expect(neg.isValid).toBe(true);
    expect(neg.year).toBe(-45);
    expect(neg.ordinal).toBe(167);
    expect(neg.hour).toBe(8);
    expect(neg.minute).toBe(15);
  });

  test("DateTime.fromSQL round-trips extended-year toSQLDate() and toSQL() outputs", () => {
    for (const year of [-100000, -45, 12000]) {
      const dt = DateTime.utc(year, 6, 15, 12, 30, 0);

      const fromDate = DateTime.fromSQL(dt.toSQLDate(), { zone: "utc" });
      expect(fromDate.isValid).toBe(true);
      expect(fromDate.year).toBe(year);
      expect(fromDate.month).toBe(6);
      expect(fromDate.day).toBe(15);

      const fromFull = DateTime.fromSQL(dt.toSQL(), { setZone: true });
      expect(fromFull.isValid).toBe(true);
      expect(fromFull.toMillis()).toBe(dt.toMillis());
      expect(fromFull.zoneName).toBe("UTC");
    }
  });
});
