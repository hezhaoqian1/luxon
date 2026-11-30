/* global test expect */
import { DateTime, Interval, Settings, Zone } from "../../src/luxon";

class TableZone extends Zone {
  constructor(name, transitions, initialOffset) {
    super();
    this._name = name;
    this._transitions = transitions;
    this._initialOffset = initialOffset;
  }

  get type() {
    return "custom-table";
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
    let o = this._initialOffset;
    for (let i = 0; i < this._transitions.length; i++) {
      if (ts >= this._transitions[i].at) {
        o = this._transitions[i].offset;
      } else {
        break;
      }
    }
    return o;
  }

  equals(otherZone) {
    return otherZone && otherZone.name === this._name;
  }
}

const TZDB_DATELINE_SKIPS = [
  {
    zone: "Pacific/Apia",
    transitionMs: Date.UTC(2011, 11, 30, 10, 0, 0),
    beforeIso: "2011-12-29T00:00:00-10:00",
    afterEndIso: "2012-01-01T00:00:00+14:00",
    yearStartIso: "2011-01-01T00:00:00-10:00",
    yearEndIso: "2012-01-01T00:00:00+14:00",
    expectedYearDays: 364,
  },
  {
    zone: "Pacific/Fakaofo",
    transitionMs: Date.UTC(2011, 11, 30, 11, 0, 0),
    beforeIso: "2011-12-29T00:00:00-11:00",
    afterEndIso: "2012-01-01T00:00:00+13:00",
    yearStartIso: "2011-01-01T00:00:00-11:00",
    yearEndIso: "2012-01-01T00:00:00+13:00",
    expectedYearDays: 364,
  },
  {
    zone: "Pacific/Kiritimati",
    transitionMs: Date.UTC(1994, 11, 31, 10, 0, 0),
    beforeIso: "1994-12-30T00:00:00-10:00",
    afterEndIso: "1995-01-02T00:00:00+14:00",
    yearStartIso: "1994-01-01T00:00:00-10:00",
    yearEndIso: "1995-01-02T00:00:00+14:00",
    expectedYearDays: 365,
  },
  {
    zone: "Pacific/Enderbury",
    transitionMs: Date.UTC(1994, 11, 31, 11, 0, 0),
    beforeIso: "1994-12-30T00:00:00-11:00",
    afterEndIso: "1995-01-02T00:00:00+13:00",
    yearStartIso: "1994-01-01T00:00:00-11:00",
    yearEndIso: "1995-01-02T00:00:00+13:00",
    expectedYearDays: 365,
  },
  {
    zone: "Pacific/Kwajalein",
    transitionMs: Date.UTC(1993, 7, 21, 12, 0, 0),
    beforeIso: "1993-08-20T00:00:00-12:00",
    afterEndIso: "1993-08-23T00:00:00+12:00",
    yearStartIso: "1993-01-01T00:00:00-12:00",
    yearEndIso: "1994-01-01T00:00:00+12:00",
    expectedYearDays: 364,
  },
  {
    zone: "Asia/Manila",
    transitionMs: -3944621032000,
    beforeIso: null,
    afterEndIso: null,
    yearStartIso: null,
    yearEndIso: null,
    expectedYearDays: null,
  },
  {
    zone: "Pacific/Guam",
    transitionMs: -3944626740000,
    beforeIso: null,
    afterEndIso: null,
    yearStartIso: null,
    yearEndIso: null,
    expectedYearDays: null,
  },
  {
    zone: "Pacific/Kosrae",
    transitionMs: -3944631116000,
    beforeIso: null,
    afterEndIso: null,
    yearStartIso: null,
    yearEndIso: null,
    expectedYearDays: null,
  },
  {
    zone: "Pacific/Palau",
    transitionMs: -3944624276000,
    beforeIso: null,
    afterEndIso: null,
    yearStartIso: null,
    yearEndIso: null,
    expectedYearDays: null,
  },
  {
    zone: "Pacific/Saipan",
    transitionMs: -3944626740000,
    beforeIso: null,
    afterEndIso: null,
    yearStartIso: null,
    yearEndIso: null,
    expectedYearDays: null,
  },
];

test("Interval#count('days') excludes skipped calendar days across all TZDB dateline jumps", () => {
  // Explicit 2ms ISO interval straddling Pacific/Apia's skipped 2011-12-30
  const apia2ms = Interval.fromISO("2011-12-29T23:59:59.999-10:00/2011-12-31T00:00:00.001+14:00", {
    zone: "Pacific/Apia",
  });
  expect(apia2ms.count("days")).toBe(2);
  expect(apia2ms.hasSame("day")).toBe(false);

  // Cross-zone interval evaluated in start DateTime's Pacific/Apia zone
  const apiaCrossZone = Interval.fromDateTimes(
    DateTime.fromISO("2011-12-29T23:59:59.999-10:00", { zone: "Pacific/Apia" }),
    DateTime.fromISO("2011-12-31T00:00:00.001+14:00", { zone: "Pacific/Apia" }).toUTC()
  );
  expect(apiaCrossZone.count("days")).toBe(2);

  for (const spec of TZDB_DATELINE_SKIPS) {
    const t = spec.transitionMs;
    const s2ms = DateTime.fromMillis(t - 1, { zone: spec.zone });
    const e2ms = DateTime.fromMillis(t + 1, { zone: spec.zone });
    const iv2ms = Interval.fromDateTimes(s2ms, e2ms);
    expect(iv2ms.count("days")).toBe(2);
    expect(iv2ms.hasSame("day")).toBe(false);

    const sNoon = DateTime.fromMillis(t - 12 * 3600000, { zone: spec.zone });
    const eNoon = DateTime.fromMillis(t + 12 * 3600000, { zone: spec.zone });
    expect(Interval.fromDateTimes(sNoon, eNoon).count("days")).toBe(2);

    const sFullDayBefore = DateTime.fromMillis(t - 24 * 3600000, { zone: spec.zone });
    const eAtTransition = DateTime.fromMillis(t, { zone: spec.zone });
    const ivBeforeOnly = Interval.fromDateTimes(sFullDayBefore, eAtTransition);
    expect(ivBeforeOnly.count("days")).toBe(1);
    expect(ivBeforeOnly.hasSame("day")).toBe(true);

    const eTwoDays = DateTime.fromMillis(t + 24 * 3600000, { zone: spec.zone });
    expect(Interval.fromDateTimes(sFullDayBefore, eTwoDays).count("days")).toBe(2);

    if (spec.beforeIso && spec.afterEndIso) {
      const s = DateTime.fromISO(spec.beforeIso, { zone: spec.zone });
      const e = DateTime.fromISO(spec.afterEndIso, { zone: spec.zone });
      expect(Interval.fromDateTimes(s, e).count("days")).toBe(2);
    }
    if (spec.yearStartIso && spec.yearEndIso) {
      const ys = DateTime.fromISO(spec.yearStartIso, { zone: spec.zone });
      const ye = DateTime.fromISO(spec.yearEndIso, { zone: spec.zone });
      expect(Interval.fromDateTimes(ys, ye).count("days")).toBe(spec.expectedYearDays);
    }
  }
});

test("Interval#count('days') excludes skipped day even across multi-century spans with earlier backward dateline fold", () => {
  // Pacific/Apia flipped -24h in 1892 (repeated 1892-07-04) and +24h in 2011 (skipped 2011-12-30),
  // so net offset change from 1890 to 2012 is only +27 minutes (< 720 min), yet 2011-12-30 never existed.
  const apiaStart = DateTime.fromObject({ year: 1890, month: 1, day: 1 }, { zone: "Pacific/Apia" });
  const apiaEnd = DateTime.fromObject({ year: 2012, month: 6, day: 1 }, { zone: "Pacific/Apia" });
  const apiaProleptic = Math.floor((Date.UTC(2012, 5, 1) - Date.UTC(1890, 0, 1)) / 86400000);
  expect(Interval.fromDateTimes(apiaStart, apiaEnd).count("days")).toBe(apiaProleptic - 1);

  // Pacific/Kwajalein flipped -24h in 1969 and +24h in 1993 (skipped 1993-08-21).
  const kwajStart = DateTime.fromObject(
    { year: 1900, month: 1, day: 1 },
    { zone: "Pacific/Kwajalein" }
  );
  const kwajEnd = DateTime.fromObject(
    { year: 1994, month: 1, day: 1 },
    { zone: "Pacific/Kwajalein" }
  );
  const kwajProleptic = Math.floor((Date.UTC(1994, 0, 1) - Date.UTC(1900, 0, 1)) / 86400000);
  expect(Interval.fromDateTimes(kwajStart, kwajEnd).count("days")).toBe(kwajProleptic - 1);

  // Asia/Manila spanning pre-1840 LMT through 1844-12-31 skip past post-2100 periodic boundary.
  const manilaStart = DateTime.fromObject(
    { year: 1800, month: 1, day: 1 },
    { zone: "Asia/Manila" }
  );
  const manilaEnd = DateTime.fromObject({ year: 2150, month: 1, day: 1 }, { zone: "Asia/Manila" });
  const manilaProleptic = Math.floor((Date.UTC(2150, 0, 1) - Date.UTC(1800, 0, 1)) / 86400000);
  expect(Interval.fromDateTimes(manilaStart, manilaEnd).count("days")).toBe(manilaProleptic - 1);
});

test("Interval#count('days') handles custom zones with single/multi-day skips and revisit jumps", () => {
  const T1 = Date.UTC(2025, 5, 2, 0, 0, 0); // 2025-06-02T00:00Z

  // +24h jump at 2025-06-02T00:00Z: 2025-06-01T23:59:59.999+00 -> 2025-06-03T00:00:00+24 (skips Jun 2)
  const skip1Zone = new TableZone("skip-1-day", [{ at: T1, offset: 1440 }], 0);
  const s1 = DateTime.fromMillis(T1 - 1, { zone: skip1Zone });
  const e1 = DateTime.fromMillis(T1 + 1, { zone: skip1Zone });
  expect(Interval.fromDateTimes(s1, e1).count("days")).toBe(2);

  // +48h jump at T1: skips Jun 2 and Jun 3 (2 days skipped)
  const skip2Zone = new TableZone("skip-2-days", [{ at: T1, offset: 2880 }], 0);
  const s2 = DateTime.fromMillis(T1 - 1, { zone: skip2Zone });
  const e2 = DateTime.fromMillis(T1 + 1, { zone: skip2Zone });
  expect(Interval.fromDateTimes(s2, e2).count("days")).toBe(2);

  // +24h jump at T1 (skips Jun 2), then -24h jump 6h later (lands on Jun 2 06:00 -> revisits Jun 2!)
  const revisitZone = new TableZone(
    "skip-and-revisit",
    [
      { at: T1, offset: 1440 },
      { at: T1 + 6 * 3600000, offset: 0 },
    ],
    0
  );
  const sr = DateTime.fromMillis(T1 - 3600000, { zone: revisitZone });
  const er = DateTime.fromMillis(T1 + 12 * 3600000, { zone: revisitZone });
  expect(Interval.fromDateTimes(sr, er).count("days")).toBe(3);

  // +24h jump at T1 (skips Jun 2), then -24h jump 5 days later (lands on Jun 7 00:00 -> Jun 2 STILL skipped, even with firstO === lastO!)
  const skipThenLaterBackZone = new TableZone(
    "skip-then-later-back",
    [
      { at: T1, offset: 1440 },
      { at: T1 + 5 * 86400000, offset: 0 },
    ],
    0
  );
  const sb = DateTime.fromMillis(T1 - 12 * 3600000, { zone: skipThenLaterBackZone });
  const eb = DateTime.fromMillis(T1 + 6 * 86400000, { zone: skipThenLaterBackZone });
  // Visited dates: Jun 1, Jun 3, Jun 4, Jun 5, Jun 6, Jun 7 (6 dates; Jun 2 never existed)
  expect(Interval.fromDateTimes(sb, eb).count("days")).toBe(6);

  // Boundary 00:01 fallback at start (Jun 2 00:00:30 -> Jun 1 23:01) + later +26h skip (Jun 2 23:00 -> Jun 4 01:00, skipping Jun 3)
  const T0 = Date.UTC(2025, 5, 1, 23, 0, 30); // Jun 2 00:00:30 at offset +60
  const fallbackAndSkipZone = new TableZone(
    "fallback-and-skip",
    [
      { at: T0 + 30000, offset: 0 }, // falls back to Jun 1 23:01:00
      { at: T0 + 24 * 3600000, offset: 1560 }, // Jun 2 23:00:30 -> Jun 4 01:00:30 (skips Jun 3)
    ],
    60
  );
  const sf = DateTime.fromMillis(T0, { zone: fallbackAndSkipZone });
  const ef = DateTime.fromMillis(T0 + 25 * 3600000, { zone: fallbackAndSkipZone });
  // Visited dates: Jun 1, Jun 2, Jun 4 (3 dates; Jun 3 skipped)
  expect(Interval.fromDateTimes(sf, ef).count("days")).toBe(3);
});

test("Interval#count('days') preserves subset monotonicity and standard DST/universal behavior", () => {
  const t = Date.UTC(2011, 11, 30, 10, 0, 0);
  const inner = Interval.fromDateTimes(
    DateTime.fromMillis(t - 1000, { zone: "Pacific/Apia" }),
    DateTime.fromMillis(t + 1000, { zone: "Pacific/Apia" })
  );
  const outer = Interval.fromDateTimes(
    DateTime.fromMillis(t - 36 * 3600000, { zone: "Pacific/Apia" }),
    DateTime.fromMillis(t + 36 * 3600000, { zone: "Pacific/Apia" })
  );
  expect(inner.count("days")).toBe(2);
  expect(outer.count("days")).toBe(4);
  expect(inner.count("days")).toBeLessThanOrEqual(outer.count("days"));

  // Normal DST spring-forward and fall-back zones remain unchanged
  const nySpring = Interval.fromDateTimes(
    DateTime.fromISO("2024-03-09T12:00:00", { zone: "America/New_York" }),
    DateTime.fromISO("2024-03-11T12:00:00", { zone: "America/New_York" })
  );
  expect(nySpring.count("days")).toBe(3);

  const utcSpan = Interval.fromDateTimes(DateTime.utc(2024, 1, 1), DateTime.utc(2025, 1, 1));
  expect(utcSpan.count("days")).toBe(366);
});

test("Interval#count('days') and hasSame('day') handle backward-jump overshoots, empty/fractional boundaries, backward-only TZDB rollovers, and +-MAX_DATE", () => {
  // 1. Standard +-1h midnight fallback (0 -> +60 -> 0): visits 2025-06-02T00:15+01:00 inside [22:00Z, 23:45Z)
  const midnightBumpZone = new TableZone(
    "midnight-bump",
    [
      { at: Date.UTC(2025, 5, 1, 22, 30, 0), offset: 60 },
      { at: Date.UTC(2025, 5, 1, 23, 30, 0), offset: 0 },
    ],
    0
  );
  const bumpIv = Interval.fromDateTimes(
    DateTime.fromMillis(Date.UTC(2025, 5, 1, 22, 0, 0), { zone: midnightBumpZone }),
    DateTime.fromMillis(Date.UTC(2025, 5, 1, 23, 45, 0), { zone: midnightBumpZone })
  );
  expect(bumpIv.count("days")).toBe(2);
  expect(bumpIv.hasSame("day")).toBe(false);

  // 2. Single backward jump (+14:00 -> -12:00, -26h): visits Jun 5 -> Jun 6 -> Jun 4 -> Jun 5 (3 distinct dates)
  const Tback = Date.UTC(2025, 5, 5, 11, 0, 0);
  const backJumpZone = new TableZone("back-26h", [{ at: Tback, offset: -720 }], 840);
  const backIv = Interval.fromDateTimes(
    DateTime.fromMillis(Tback - (24 * 3600000 + 30 * 60000), { zone: backJumpZone }),
    DateTime.fromMillis(Tback + (24 * 3600000 + 30 * 60000) + 1, { zone: backJumpZone })
  );
  expect(backIv.count("days")).toBe(3);
  expect(backIv.hasSame("day")).toBe(false);

  // 3. Empty [t, t) and fractional ms boundaries at Pacific/Apia 2011-12-30 skip
  const apiaT = Date.UTC(2011, 11, 30, 10, 0, 0);
  const emptyIv = Interval.fromDateTimes(
    DateTime.fromMillis(apiaT, { zone: "Pacific/Apia" }),
    DateTime.fromMillis(apiaT, { zone: "Pacific/Apia" })
  );
  expect(emptyIv.count("days")).toBe(0);

  const fracAcross = Interval.fromDateTimes(
    DateTime.fromMillis(apiaT - 0.5, { zone: "Pacific/Apia" }),
    DateTime.fromMillis(apiaT + 0.5, { zone: "Pacific/Apia" })
  );
  expect(fracAcross.count("days")).toBe(2);

  const fracBefore = Interval.fromDateTimes(
    DateTime.fromMillis(apiaT - 0.5, { zone: "Pacific/Apia" }),
    DateTime.fromMillis(apiaT, { zone: "Pacific/Apia" })
  );
  expect(fracBefore.count("days")).toBe(1);

  // 4. Backward-only TZDB dateline rollovers (repeated calendar day counts once)
  for (const [zone, startIso, endIso, expected] of [
    ["Pacific/Kwajalein", "1969-09-29T12:00:00", "1969-10-02T12:00:00", 4],
    ["America/Adak", "1867-10-17T12:00:00", "1867-10-20T12:00:00", 4],
    ["Pacific/Apia", "1892-07-03T12:00:00", "1892-07-06T12:00:00", 4],
  ]) {
    const iv = Interval.fromDateTimes(
      DateTime.fromISO(startIso, { zone }),
      DateTime.fromISO(endIso, { zone })
    );
    expect(iv.count("days")).toBe(expected);
  }

  // 5. +-MAX_DATE near-boundary under Settings.throwOnInvalid = true
  const prevThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = true;
    const maxDate = 8.64e15;
    const dayMs = 86400000;
    const fullApia = Interval.fromDateTimes(
      DateTime.fromMillis(-maxDate + dayMs, { zone: "Pacific/Apia" }),
      DateTime.fromMillis(maxDate - dayMs, { zone: "Pacific/Apia" })
    );
    expect(fullApia.isValid).toBe(true);
    expect(fullApia.count("days")).toBe(199999998);
  } finally {
    Settings.throwOnInvalid = prevThrow;
  }
});
