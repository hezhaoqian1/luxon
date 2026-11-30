/* global test expect */
import { DateTime, Zone } from "../../src/luxon";

class SkipDaysZone extends Zone {
  constructor(name, transitionAt, beforeOffset, afterOffset) {
    super();
    this._name = name;
    this._transitionAt = transitionAt;
    this._beforeOffset = beforeOffset;
    this._afterOffset = afterOffset;
  }

  get type() {
    return "custom-skip";
  }

  get name() {
    return this._name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offsetName() {
    return this._name;
  }

  formatOffset() {
    return "";
  }

  offset(ts) {
    return ts < this._transitionAt ? this._beforeOffset : this._afterOffset;
  }

  equals(otherZone) {
    return otherZone && otherZone.name === this._name;
  }
}

const DATELINE_CONTINUITY_CASES = [
  {
    label: "Pacific/Apia months+days (skips 2011-12-30)",
    zone: "Pacific/Apia",
    earlier: { year: 2011, month: 11, day: 30, hour: 12 },
    later: { year: 2011, month: 12, day: 31, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 1 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Apia sub-second boundary months+days (11:59:59.999)",
    zone: "Pacific/Apia",
    earlier: { year: 2011, month: 11, day: 30, hour: 11, minute: 59, second: 59, millisecond: 999 },
    later: { year: 2011, month: 12, day: 31, hour: 11, minute: 59, second: 59, millisecond: 999 },
    units: ["months", "days"],
    expectedMajor: { months: 1 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Apia seasonal standard-to-DST-dateline months+days (-11:00 to +14:00)",
    zone: "Pacific/Apia",
    earlier: { year: 2011, month: 8, day: 30, hour: 12 },
    later: { year: 2011, month: 12, day: 31, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 4 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Apia years+days (skips 2011-12-30)",
    zone: "Pacific/Apia",
    earlier: { year: 2010, month: 12, day: 30, hour: 12 },
    later: { year: 2011, month: 12, day: 31, hour: 12 },
    units: ["years", "days"],
    expectedMajor: { years: 1 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Apia years+months+days (skips 2011-12-30)",
    zone: "Pacific/Apia",
    earlier: { year: 2010, month: 12, day: 30, hour: 12 },
    later: { year: 2011, month: 12, day: 31, hour: 12 },
    units: ["years", "months", "days"],
    expectedMajor: { years: 1, months: 0 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Apia quarters+days (skips 2011-12-30)",
    zone: "Pacific/Apia",
    earlier: { year: 2011, month: 9, day: 30, hour: 12 },
    later: { year: 2011, month: 12, day: 31, hour: 12 },
    units: ["quarters", "days"],
    expectedMajor: { quarters: 1 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Apia weeks+days (skips 2011-12-30)",
    zone: "Pacific/Apia",
    earlier: { year: 2011, month: 12, day: 23, hour: 12 },
    later: { year: 2011, month: 12, day: 31, hour: 12 },
    units: ["weeks", "days"],
    expectedMajor: { weeks: 1 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Fakaofo months+days (skips 2011-12-30)",
    zone: "Pacific/Fakaofo",
    earlier: { year: 2011, month: 11, day: 30, hour: 12 },
    later: { year: 2011, month: 12, day: 31, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 1 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Kiritimati months+days (skips 1994-12-31)",
    zone: "Pacific/Kiritimati",
    earlier: { year: 1994, month: 10, day: 31, hour: 12 },
    later: { year: 1995, month: 1, day: 1, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 2 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Enderbury months+days (skips 1994-12-31)",
    zone: "Pacific/Enderbury",
    earlier: { year: 1994, month: 10, day: 31, hour: 12 },
    later: { year: 1995, month: 1, day: 1, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 2 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Kwajalein months+days (skips 1993-08-21)",
    zone: "Pacific/Kwajalein",
    earlier: { year: 1993, month: 7, day: 21, hour: 12 },
    later: { year: 1993, month: 8, day: 22, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 1 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Kwajalein weeks+days (skips 1993-08-21)",
    zone: "Pacific/Kwajalein",
    earlier: { year: 1993, month: 8, day: 14, hour: 12 },
    later: { year: 1993, month: 8, day: 22, hour: 12 },
    units: ["weeks", "days"],
    expectedMajor: { weeks: 1 },
    expectedDays: 1,
  },
  {
    label: "Asia/Manila months+days (skips 1844-12-31)",
    zone: "Asia/Manila",
    earlier: { year: 1844, month: 10, day: 31, hour: 12 },
    later: { year: 1845, month: 1, day: 1, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 2 },
    expectedDays: 1,
  },
  {
    label: "Pacific/Guam months+days (skips 1844-12-31)",
    zone: "Pacific/Guam",
    earlier: { year: 1844, month: 10, day: 31, hour: 12 },
    later: { year: 1845, month: 1, day: 1, hour: 12 },
    units: ["months", "days"],
    expectedMajor: { months: 2 },
    expectedDays: 1,
  },
];

test("DateTime#diff has no +1 day discontinuity when higher-order units land on a skipped dateline day", () => {
  for (const tc of DATELINE_CONTINUITY_CASES) {
    const a = DateTime.fromObject(tc.earlier, { zone: tc.zone });
    const b0 = DateTime.fromObject(tc.later, { zone: tc.zone });
    const b1 = b0.plus({ milliseconds: 1 });
    const bPreNext = b0.plus({ hours: 24, milliseconds: -1 });
    const bNext = b0.plus({ hours: 24 });

    const d0 = b0.diff(a, tc.units).toObject();
    const d1 = b1.diff(a, tc.units).toObject();
    const dPreNext = bPreNext.diff(a, tc.units).toObject();
    const dNext = bNext.diff(a, tc.units).toObject();

    expect(d0).toEqual({ ...tc.expectedMajor, days: tc.expectedDays });
    expect(d1.days - d0.days).toBeCloseTo(1 / 86400000, 12);
    expect(dPreNext.days).toBeCloseTo(tc.expectedDays + 1 - 1 / 86400000, 12);
    expect(dNext).toEqual({ ...tc.expectedMajor, days: tc.expectedDays + 1 });

    // Round-trip and anti-symmetry invariants
    expect(a.plus(b0.diff(a, tc.units)).toMillis()).toBe(b0.toMillis());
    const rev0 = a.diff(b0, tc.units).toObject();
    for (const u of tc.units) {
      expect(rev0[u] + d0[u]).toBe(0);
    }

    // Full multi-unit decomposition with exact sub-day units
    const fullUnits = tc.units.concat(["hours", "minutes", "seconds", "milliseconds"]);
    const f0 = b0.diff(a, fullUnits);
    const f1 = b1.diff(a, fullUnits);
    expect(f0.toObject()).toEqual({
      ...tc.expectedMajor,
      days: tc.expectedDays,
      hours: 0,
      minutes: 0,
      seconds: 0,
      milliseconds: 0,
    });
    expect(f1.toObject()).toEqual({
      ...tc.expectedMajor,
      days: tc.expectedDays,
      hours: 0,
      minutes: 0,
      seconds: 0,
      milliseconds: 1,
    });
    expect(a.plus(f0).toMillis()).toBe(b0.toMillis());
    expect(a.plus(f1).toMillis()).toBe(b1.toMillis());
  }
});

test("DateTime#diff maintains continuity across cross-zone dateline hole and custom 24h skip zone", () => {
  const a = DateTime.fromISO("2011-11-30T12:00:00.000-10:00", { zone: "Pacific/Apia" });
  const bUtc0 = DateTime.fromISO("2011-12-31T12:00:00.000+14:00", { zone: "Pacific/Apia" }).toUTC();
  const bUtc1 = bUtc0.plus({ milliseconds: 1 });

  expect(bUtc0.diff(a, ["months", "days"]).toObject()).toEqual({ months: 1, days: 1 });
  expect(bUtc1.diff(a, ["months", "days"]).days).toBeCloseTo(1 + 1 / 86400000, 12);

  // Custom zone skipping a full calendar day (2025-06-15, +24h forward jump)
  const T = Date.UTC(2025, 5, 15, 0, 0, 0);
  const skip1 = new SkipDaysZone("skip-1d", T, 0, 1440);
  const ca = DateTime.fromObject({ year: 2025, month: 5, day: 15, hour: 12 }, { zone: skip1 });
  const cb0 = DateTime.fromObject({ year: 2025, month: 6, day: 16, hour: 12 }, { zone: skip1 });
  const cb1 = cb0.plus({ milliseconds: 1 });
  const cbNext = cb0.plus({ hours: 24 });

  expect(cb0.diff(ca, ["months", "days"]).toObject()).toEqual({ months: 1, days: 1 });
  expect(cb1.diff(ca, ["months", "days"]).days).toBeCloseTo(1 + 1 / 86400000, 12);
  expect(cbNext.diff(ca, ["months", "days"]).toObject()).toEqual({ months: 1, days: 2 });
  expect(ca.plus(cb0.diff(ca, ["months", "days"])).toMillis()).toBe(cb0.toMillis());
});

test("DateTime#diff preserves 1h DST gap, month-end clamping, identical-instant, and single-unit days semantics", () => {
  // 1-hour DST spring-forward gap must still yield days: 0
  const nyA = DateTime.fromISO("2024-02-10T02:30:00-05:00", { zone: "America/New_York" });
  const nyB = DateTime.fromISO("2024-03-10T03:30:00-04:00", { zone: "America/New_York" });
  expect(nyB.diff(nyA, ["months", "days"]).toObject()).toEqual({ months: 1, days: 0 });
  expect(nyB.plus({ milliseconds: 1 }).diff(nyA, ["months", "days"]).days).toBeCloseTo(
    1 / (23 * 3600000),
    12
  );

  // Month-end and leap-day clamping remain unchanged
  const jan31 = DateTime.utc(2023, 1, 31, 12);
  const feb28 = DateTime.utc(2023, 2, 28, 12);
  expect(feb28.diff(jan31, ["months", "days"]).toObject()).toEqual({ months: 1, days: 0 });

  const leap = DateTime.utc(2024, 2, 29, 12);
  const nonLeap = DateTime.utc(2025, 2, 28, 12);
  expect(nonLeap.diff(leap, ["years", "months", "days"]).toObject()).toEqual({
    years: 1,
    months: 0,
    days: 0,
  });

  // Identical instant constructed via a skipped date must still diff to 0
  const holeDt = DateTime.fromObject(
    { year: 2011, month: 12, day: 30, hour: 12 },
    { zone: "Pacific/Apia" }
  );
  expect(holeDt.diff(holeDt, ["months", "days"]).toObject()).toEqual({ months: 0, days: 0 });

  // Single-unit days across dateline skip matches Temporal (P2D)
  const d0 = DateTime.fromISO("2011-12-29T00:00:00-10:00", { zone: "Pacific/Apia" });
  const d2 = DateTime.fromISO("2011-12-31T00:00:00+14:00", { zone: "Pacific/Apia" });
  expect(d2.diff(d0, "days").toObject()).toEqual({ days: 2 });
});
