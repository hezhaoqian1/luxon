/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import {
  DateTime,
  FixedOffsetZone,
  IANAZone,
  Interval,
  Settings,
  SystemZone,
  Zone,
} from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;
const ERRORS_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/errors.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, Duration, Interval, Settings, SystemZone } = await import(${JSON.stringify(
    LUXON_ENTRY_URL
  )});
const { InvalidDateTimeError, InvalidDurationError } = await import(${JSON.stringify(
    ERRORS_ENTRY_URL
  )});
${body}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("DateTime math, diff, set, startOf/endOf, and Interval ops after live process.env.TZ switches", () => {
  test("plus and minus preserve instant and evaluate live zone across Southern/Northern/special/historical TZ switches", () => {
    runTzSubprocess(`
// 1. Australia/Sydney (+11:00) -> America/New_York (-04:00): 15-hour offset swing
process.env.TZ = "Australia/Sydney";
const ts = Date.UTC(2024, 9, 5, 16, 30, 0); // 2024-10-06T03:30+11:00 in Sydney; 2024-10-05T12:30-04:00 in NY
const dt = DateTime.fromMillis(ts, { zone: "local", locale: "en-US" });
assert.strictEqual(dt.toISO(), "2024-10-06T03:30:00.000+11:00");

process.env.TZ = "America/New_York";
const refNy = DateTime.fromMillis(ts, { zone: "America/New_York", locale: "en-US" });

// Pure time-unit additions/subtractions must shift exact epoch ms (never jump +15h)
const p1ms = dt.plus({ milliseconds: 1 });
assert.strictEqual(p1ms.ts, ts + 1);
assert.strictEqual(p1ms.toISO(), refNy.plus({ milliseconds: 1 }).toISO());

const p1h = dt.plus({ hours: 1 });
assert.strictEqual(p1h.ts, ts + 3600000);
assert.strictEqual(p1h.toISO(), refNy.plus({ hours: 1 }).toISO());

const m1h = dt.minus({ hours: 1 });
assert.strictEqual(m1h.ts, ts - 3600000);
assert.strictEqual(m1h.toISO(), refNy.minus({ hours: 1 }).toISO());

// Zero duration refreshes stale offset/wall-clock without jumping ts
const p0 = dt.plus(0);
assert.strictEqual(p0.ts, ts);
assert.strictEqual(p0.toISO(), refNy.toISO());

const p0d = dt.plus({ days: 0 });
assert.strictEqual(p0d.ts, ts);
assert.strictEqual(p0d.toISO(), refNy.toISO());

// Calendar-unit plus/minus evaluates in live America/New_York (not stale Sydney wall clock)
const p1d = dt.plus({ days: 1 });
assert.strictEqual(p1d.ts, refNy.plus({ days: 1 }).ts);
assert.strictEqual(p1d.toISO(), refNy.plus({ days: 1 }).toISO());

const p1m = dt.plus({ months: 1 }); // crosses NY fall-back Nov 3!
assert.strictEqual(p1m.ts, refNy.plus({ months: 1 }).ts);
assert.strictEqual(p1m.toISO(), refNy.plus({ months: 1 }).toISO());

// Calendar + time cancelling back to exact inst.ts must still refresh stale offset/wall-clock
const pCancel = dt.plus({ days: 1, hours: -24 });
assert.strictEqual(pCancel.ts, ts);
assert.strictEqual(pCancel.offset, -240);
assert.strictEqual(pCancel.toISO(), refNy.toISO());

// 2. UTC -> Southern Hemisphere DST fold/gap, half-hour/45-min zones, midnight DST, dateline skip, pre-1973 LMT
const zones = [
  ["Australia/Sydney", Date.UTC(2024, 3, 6, 15, 30, 0)],   // 1st fold occurrence (02:30+11)
  ["Australia/Sydney", Date.UTC(2024, 3, 6, 16, 30, 0)],   // 2nd fold occurrence (02:30+10)
  ["Australia/Lord_Howe", Date.UTC(2024, 3, 6, 14, 45, 0)], // 30-min fold 1st occurrence
  ["Australia/Lord_Howe", Date.UTC(2024, 3, 6, 15, 15, 0)], // 30-min fold 2nd occurrence
  ["Pacific/Chatham", Date.UTC(2024, 3, 6, 13, 30, 0)],     // +13:45 -> +12:45 fold
  ["America/Havana", Date.UTC(2024, 2, 10, 4, 30, 0)],      // midnight spring-forward
  ["Pacific/Apia", Date.UTC(2011, 11, 29, 22, 0, 0)],       // dateline skip Dec 29 -> Dec 31
  ["Europe/Paris", Date.UTC(1911, 2, 10, 23, 0, 0)],        // pre-1973 sub-minute LMT (+00:09:21)
];

for (const [tz, sampleTs] of zones) {
  process.env.TZ = "UTC";
  const stale = DateTime.fromMillis(sampleTs, { zone: "local", locale: "en-US" });
  process.env.TZ = tz;
  const iana = DateTime.fromMillis(sampleTs, { zone: tz, locale: "en-US" });

  for (const dur of [{ minutes: 15 }, { hours: 1 }, { days: 1 }, { days: -1 }, { months: 1 }]) {
    const got = stale.plus(dur);
    const exp = iana.plus(dur);
    assert.strictEqual(got.ts, exp.ts, tz + " plus " + JSON.stringify(dur));
    assert.strictEqual(got.toISO(), exp.toISO(), tz + " plus ISO " + JSON.stringify(dur));
  }
}
`);
  });

  test("diff, toRelative, and Interval length/splitBy/divideEqually stay consistent after TZ switches", () => {
    runTzSubprocess(`
// Reproduce NY -> Honolulu 5-hour span cascade
process.env.TZ = "America/New_York";
const sunNy = DateTime.fromObject(
  { year: 2024, month: 7, day: 7, hour: 20, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const monNy = DateTime.fromObject(
  { year: 2024, month: 7, day: 8, hour: 1, minute: 0 },
  { zone: "local", locale: "en-US" }
);

process.env.TZ = "Pacific/Honolulu";
const sunRef = DateTime.fromMillis(sunNy.ts, { zone: "Pacific/Honolulu", locale: "en-US" });
const monRef = DateTime.fromMillis(monNy.ts, { zone: "Pacific/Honolulu", locale: "en-US" });

// Self-diff must be exact zero (previously { days: 0, hours: -6 })
assert.deepStrictEqual(sunNy.diff(sunNy, ["days", "hours"]).toObject(), { days: 0, hours: 0 });

// Positive span must stay positive and match live zone reference
assert.deepStrictEqual(
  monNy.diff(sunNy, ["days", "hours"]).toObject(),
  monRef.diff(sunRef, ["days", "hours"]).toObject()
);
assert.strictEqual(monNy.diff(sunNy, "days").days, monRef.diff(sunRef, "days").days);
assert.strictEqual(monNy.diff(sunNy, "days").days > 0, true);

// Antisymmetry & reconstruction
const fwd = monNy.diff(sunNy, ["days", "hours", "minutes", "seconds", "milliseconds"]);
const bwd = sunNy.diff(monNy, ["days", "hours", "minutes", "seconds", "milliseconds"]);
assert.deepStrictEqual(fwd.toObject(), bwd.negate().toObject());
assert.strictEqual(sunNy.plus(fwd).ts, monNy.ts);

// toRelative must not flip sign on unit: "days"
assert.strictEqual(
  monNy.toRelative({ base: sunNy, unit: "days", round: false }),
  monRef.toRelative({ base: sunRef, unit: "days", round: false })
);
assert.strictEqual(
  sunNy.toRelative({ base: monNy, unit: "days", round: false }),
  sunRef.toRelative({ base: monRef, unit: "days", round: false })
);

// Interval length, toDuration, splitBy, divideEqually
const iv = Interval.fromDateTimes(sunNy, monNy);
assert.strictEqual(iv.length("days"), monRef.diff(sunRef, "days").days);
assert.deepStrictEqual(
  iv.toDuration(["days", "hours"]).toObject(),
  { days: 0, hours: 5 }
);
const chunks = iv.splitBy({ hours: 2 });
assert.strictEqual(chunks.length, 3);
assert.strictEqual(chunks[0].length("hours"), 2);
assert.strictEqual(chunks[1].length("hours"), 2);
assert.strictEqual(chunks[2].length("hours"), 1);

const halves = iv.divideEqually(2);
assert.strictEqual(halves.length, 2);
assert.strictEqual(halves[0].length("minutes"), 150);
assert.strictEqual(halves[1].length("minutes"), 150);

// Mixed stale + live SystemZone DateTimes across Sydney -> NY (including 25h fall-back day)
process.env.TZ = "UTC";
const fold1 = DateTime.fromMillis(Date.UTC(2024, 3, 6, 15, 30, 0), { zone: "local", locale: "en-US" });
process.env.TZ = "Australia/Sydney";
const fold2 = DateTime.fromMillis(Date.UTC(2024, 3, 6, 16, 30, 0), { zone: "local", locale: "en-US" });
const fold1Ref = DateTime.fromMillis(fold1.ts, { zone: "Australia/Sydney", locale: "en-US" });
const fold2Ref = DateTime.fromMillis(fold2.ts, { zone: "Australia/Sydney", locale: "en-US" });

assert.deepStrictEqual(
  fold2.diff(fold1, ["days", "hours"]).toObject(),
  fold2Ref.diff(fold1Ref, ["days", "hours"]).toObject()
);
assert.strictEqual(fold2.diff(fold1, "days").days, fold2Ref.diff(fold1Ref, "days").days);
assert.strictEqual(fold1.plus(fold2.diff(fold1, ["days", "hours", "milliseconds"])).ts, fold2.ts);
`);
  });

  test("startOf, endOf, and set operate in the live SystemZone and preserve DST fold occurrences", () => {
    runTzSubprocess(`
// 1. Sydney (+11:00) -> NY (-04:00)
process.env.TZ = "Australia/Sydney";
const ts = Date.UTC(2024, 9, 5, 16, 30, 45, 500); // 2024-10-06T03:30:45.500+11:00 in Sydney; 2024-10-05T12:30:45.500-04:00 in NY
const dt = DateTime.fromMillis(ts, { zone: "local", locale: "en-US" });

process.env.TZ = "America/New_York";
const refNy = DateTime.fromMillis(ts, { zone: "America/New_York", locale: "en-US" });

for (const unit of ["year", "quarter", "month", "week", "day", "hour", "minute", "second", "millisecond"]) {
  const so = dt.startOf(unit);
  const eo = dt.endOf(unit);
  const expSo = refNy.startOf(unit);
  const expEo = refNy.endOf(unit);

  assert.strictEqual(so.ts, expSo.ts, "startOf " + unit);
  assert.strictEqual(so.toISO(), expSo.toISO(), "startOf ISO " + unit);
  assert.strictEqual(eo.ts, expEo.ts, "endOf " + unit);
  assert.strictEqual(eo.toISO(), expEo.toISO(), "endOf ISO " + unit);
  assert.strictEqual(so.ts <= dt.ts, true, "startOf <= dt for " + unit);
  assert.strictEqual(eo.ts >= dt.ts, true, "endOf >= dt for " + unit);
  assert.strictEqual(so.startOf(unit).ts, so.ts, "startOf idempotent " + unit);
  assert.strictEqual(eo.endOf(unit).ts, eo.ts, "endOf idempotent " + unit);
}

// useLocaleWeeks: true
assert.strictEqual(
  dt.startOf("week", { useLocaleWeeks: true }).toISO(),
  refNy.startOf("week", { useLocaleWeeks: true }).toISO()
);
assert.strictEqual(
  dt.endOf("week", { useLocaleWeeks: true }).toISO(),
  refNy.endOf("week", { useLocaleWeeks: true }).toISO()
);

// Reverse direction: NY -> Sydney (previously dt.endOf("day") < dt!)
process.env.TZ = "America/New_York";
const dtNy = DateTime.fromMillis(ts, { zone: "local", locale: "en-US" });
process.env.TZ = "Australia/Sydney";
const refSyd = DateTime.fromMillis(ts, { zone: "Australia/Sydney", locale: "en-US" });
assert.strictEqual(dtNy.startOf("day").toISO(), refSyd.startOf("day").toISO());
assert.strictEqual(dtNy.endOf("day").toISO(), refSyd.endOf("day").toISO());
assert.strictEqual(dtNy.startOf("day").ts <= dtNy.ts, true);
assert.strictEqual(dtNy.endOf("day").ts >= dtNy.ts, true);

// 2. DateTime#set on stale SystemZone + DST fold occurrence preservation
process.env.TZ = "Australia/Sydney";
const staleSyd = DateTime.fromMillis(ts, { zone: "local", locale: "en-US" });
process.env.TZ = "America/New_York";
assert.strictEqual(staleSyd.set({}).ts, ts);
assert.strictEqual(staleSyd.set({}).toISO(), refNy.toISO());
assert.strictEqual(staleSyd.set({ minute: 45 }).toISO(), refNy.set({ minute: 45 }).toISO());
assert.strictEqual(staleSyd.set({ weekday: 6 }).toISO(), refNy.set({ weekday: 6 }).toISO());
assert.strictEqual(staleSyd.set({ localWeekday: 7 }).toISO(), refNy.set({ localWeekday: 7 }).toISO());
assert.strictEqual(staleSyd.set({ ordinal: 279 }).toISO(), refNy.set({ ordinal: 279 }).toISO());

// UTC -> Sydney fall-back fold 1st vs 2nd occurrence preserved across set/startOf/endOf
process.env.TZ = "UTC";
const f1 = DateTime.fromMillis(Date.UTC(2024, 3, 6, 15, 30, 0), { zone: "local", locale: "en-US" });
const f2 = DateTime.fromMillis(Date.UTC(2024, 3, 6, 16, 30, 0), { zone: "local", locale: "en-US" });
process.env.TZ = "Australia/Sydney";
assert.strictEqual(f1.set({ minute: 45 }).toISO(), "2024-04-07T02:45:00.000+11:00");
assert.strictEqual(f2.set({ minute: 45 }).toISO(), "2024-04-07T02:45:00.000+10:00");
assert.strictEqual(f1.startOf("hour").toISO(), "2024-04-07T02:00:00.000+11:00");
assert.strictEqual(f1.endOf("hour").toISO(), "2024-04-07T02:59:59.999+11:00");
assert.strictEqual(f2.startOf("hour").toISO(), "2024-04-07T02:00:00.000+10:00");
assert.strictEqual(f2.endOf("hour").toISO(), "2024-04-07T02:59:59.999+10:00");
`);
  });

  test("handles +-MAX_DATE overflow, throwOnInvalid, custom type='system' NaN offsets, and zero extra calls on IANA/fixed zones", () => {
    runTzSubprocess(`
const MAX_DATE = 8.64e15;

// +MAX_DATE in America/New_York (-240) -> Australia/Sydney (+600) overflows live wall clock
process.env.TZ = "America/New_York";
const maxNy = DateTime.fromMillis(MAX_DATE, { zone: "local", locale: "en-US" });
assert.strictEqual(maxNy.isValid, true);

process.env.TZ = "Australia/Sydney";
Settings.throwOnInvalid = false;

// Subtracting 12h recovers cleanly inside +-MAX_DATE in Sydney!
const recovered = maxNy.minus({ hours: 12 });
assert.strictEqual(recovered.isValid, true);
assert.strictEqual(recovered.ts, MAX_DATE - 12 * 3600000);
assert.strictEqual(recovered.offset, 600);

// Operations requiring live representation at +MAX_DATE return invalid cleanly
assert.strictEqual(maxNy.plus(0).isValid, false);
assert.strictEqual(maxNy.plus({ days: 1 }).isValid, false);
assert.strictEqual(maxNy.startOf("day").isValid, false);
assert.strictEqual(maxNy.endOf("day").isValid, false);
assert.strictEqual(maxNy.set({ minute: 0 }).isValid, false);
assert.strictEqual(maxNy.diff(maxNy, "days").isValid, false);
// Pure sub-day diff still succeeds since elapsed ms is 0
assert.strictEqual(maxNy.diff(maxNy, "hours").hours, 0);

Settings.throwOnInvalid = true;
assert.throws(() => maxNy.plus(0), InvalidDateTimeError);
assert.throws(() => maxNy.plus({ days: 1 }), InvalidDateTimeError);
assert.throws(() => maxNy.startOf("day"), InvalidDateTimeError);
assert.throws(() => maxNy.endOf("day"), InvalidDateTimeError);
assert.throws(() => maxNy.set({ minute: 0 }), InvalidDateTimeError);
assert.throws(() => maxNy.diff(maxNy, "days"), InvalidDurationError);
Settings.throwOnInvalid = false;
`);

    // Custom type="system" zone returning NaN offset
    let currentOffset = -240;
    class MutableSystemZone extends Zone {
      get type() {
        return "system";
      }
      get name() {
        return "mutable-system";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      offsetName() {
        return "";
      }
      formatOffset() {
        return "";
      }
      offset() {
        return currentOffset;
      }
      equals(other) {
        return other === this;
      }
    }

    const zone = new MutableSystemZone();
    const dt = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone });
    currentOffset = NaN;
    expect(dt.plus(0).isValid).toBe(false);
    expect(dt.plus({ hours: 1 }).isValid).toBe(false);
    expect(dt.plus({ days: 1 }).isValid).toBe(false);
    expect(dt.startOf("day").isValid).toBe(false);
    expect(dt.endOf("day").isValid).toBe(false);
    expect(dt.set({ minute: 30 }).isValid).toBe(false);
    expect(dt.diff(dt, "days").isValid).toBe(false);

    // Validation errors still throw before any zone refresh
    expect(() => dt.startOf("blorp")).toThrow();
    expect(() => dt.endOf("blorp")).toThrow();
    expect(() => dt.set({ year: 2024, weekYear: 2024 })).toThrow();

    // Non-system zones (IANA / FixedOffsetZone) make zero extra offset() calls on startOf("millisecond")/endOf("millisecond")/diff("hours")
    const iana = IANAZone.create("Australia/Sydney");
    const fixed = FixedOffsetZone.instance(330);
    const dtIana = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: iana });
    const dtFixed = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: fixed });

    const ianaSpy = jest.spyOn(iana, "offset");
    const fixedSpy = jest.spyOn(fixed, "offset");
    try {
      expect(dtIana.startOf("millisecond")).toBe(dtIana);
      expect(dtIana.endOf("millisecond")).toBe(dtIana);
      expect(dtIana.diff(dtIana, "hours").hours).toBe(0);
      expect(ianaSpy).toHaveBeenCalledTimes(0);

      expect(dtFixed.startOf("millisecond")).toBe(dtFixed);
      expect(dtFixed.endOf("millisecond")).toBe(dtFixed);
      expect(dtFixed.diff(dtFixed, "hours").hours).toBe(0);
      expect(fixedSpy).toHaveBeenCalledTimes(0);
    } finally {
      ianaSpy.mockRestore();
      fixedSpy.mockRestore();
    }

    // SystemZone steady-state sanity check
    const sysDt = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 30, 0), {
      zone: SystemZone.instance,
    });
    expect(sysDt.plus({ hours: 1 }).ts).toBe(sysDt.ts + 3600000);
    expect(sysDt.startOf("hour").minute).toBe(0);
    expect(sysDt.endOf("hour").minute).toBe(59);
  });

  test("toRelative and toRelativeCalendar never throw or emit NaN/hours-fallback at +-MAX_DATE or custom NaN-offset system zones", () => {
    runTzSubprocess(`
const MAX_DATE = 8.64e15;

// Create boundary DateTimes in their original zones
process.env.TZ = "America/New_York";
const maxNy = DateTime.fromMillis(MAX_DATE, { zone: "local", locale: "en-US" });
const beforeMaxNy = DateTime.fromMillis(MAX_DATE - 1000, { zone: "local", locale: "en-US" });

process.env.TZ = "Australia/Sydney";
const minSyd = DateTime.fromMillis(-MAX_DATE, { zone: "local", locale: "en-US" });
const afterMinSyd = DateTime.fromMillis(-MAX_DATE + 1000, { zone: "local", locale: "en-US" });

// +MAX_DATE (NY) under live Sydney (+600) overflows live wall clock
process.env.TZ = "Australia/Sydney";
for (const throwOnInvalid of [false, true]) {
  Settings.throwOnInvalid = throwOnInvalid;
  assert.strictEqual(maxNy.toRelative({ base: beforeMaxNy }), "in 1 second");
  assert.strictEqual(beforeMaxNy.toRelative({ base: maxNy }), "1 second ago");
  assert.strictEqual(maxNy.toRelative({ base: beforeMaxNy, unit: "days" }), "in 0 days");
  assert.strictEqual(beforeMaxNy.toRelative({ base: maxNy, unit: "days" }), "0 days ago");
  assert.strictEqual(maxNy.toRelative({ base: maxNy }), "in 0 seconds");
  assert.strictEqual(maxNy.toRelative({ base: maxNy, unit: "days" }), "in 0 days");
  assert.strictEqual(maxNy.toRelativeCalendar({ base: beforeMaxNy }), "today");
}

// -MAX_DATE (Sydney) under live America/New_York (-240) overflows live wall clock
process.env.TZ = "America/New_York";
const now = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: "local", locale: "en-US" });
for (const throwOnInvalid of [false, true]) {
  Settings.throwOnInvalid = throwOnInvalid;
  assert.strictEqual(minSyd.toRelative({ base: afterMinSyd }), "1 second ago");
  assert.strictEqual(afterMinSyd.toRelative({ base: minSyd }), "in 1 second");
  assert.strictEqual(minSyd.toRelative({ base: afterMinSyd, unit: "days" }), "0 days ago");
  assert.strictEqual(minSyd.toRelative({ base: minSyd }), "in 0 seconds");
  assert.strictEqual(now.toRelative({ base: minSyd }), "in 273845 years");
  assert.strictEqual(minSyd.toRelative({ base: now }), "273845 years ago");
  assert.strictEqual(now.toRelative({ base: minSyd, round: false }), "in 273845.23 years");
  assert.strictEqual(minSyd.toRelative({ base: now, round: false }), "273845.23 years ago");
  assert.strictEqual(now.toRelativeCalendar({ base: minSyd }), "in 273845 years");
  assert.strictEqual(minSyd.toRelativeCalendar({ base: now }), "273845 years ago");
}
Settings.throwOnInvalid = false;
`);

    // Custom type="system" zone returning NaN offset (both integer and fractional snapshot offsets)
    let currentOffset = -240;
    class MutableSystemZone extends Zone {
      get type() {
        return "system";
      }
      get name() {
        return "mutable-system";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      offsetName() {
        return "";
      }
      formatOffset() {
        return "";
      }
      offset() {
        return currentOffset;
      }
      equals(other) {
        return other === this;
      }
    }

    const zone = new MutableSystemZone();
    const a = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone, locale: "en-US" });
    const b = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 1, 0), { zone, locale: "en-US" });
    const c = DateTime.fromMillis(Date.UTC(2025, 6, 15, 12, 0, 0), { zone, locale: "en-US" });

    // Also cover non-integer snapshot offset (where FixedOffsetZone.instance(o) is invalid -> longterm fallback)
    currentOffset = 9.35;
    const subA = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone, locale: "en-US" });
    const subB = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 1, 0), { zone, locale: "en-US" });

    currentOffset = NaN;
    const prevThrow = Settings.throwOnInvalid;
    try {
      for (const throwOnInvalid of [false, true]) {
        Settings.throwOnInvalid = throwOnInvalid;
        expect(b.toRelative({ base: a })).toBe("in 1 minute");
        expect(a.toRelative({ base: b })).toBe("1 minute ago");
        expect(b.toRelative({ base: a, unit: "days" })).toBe("in 0 days");
        expect(c.toRelative({ base: a })).toBe("in 1 year");
        expect(a.toRelative({ base: c })).toBe("1 year ago");
        expect(b.toRelativeCalendar({ base: a })).toBe("today");
        expect(c.toRelativeCalendar({ base: a })).toBe("next year");

        expect(subB.toRelative({ base: subA })).toBe("in 1 minute");
        expect(subB.toRelative({ base: subA, unit: "days" })).toBe("in 0 days");
      }
    } finally {
      Settings.throwOnInvalid = prevThrow;
    }
  });
});
