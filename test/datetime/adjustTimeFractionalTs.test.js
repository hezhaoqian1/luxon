/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Settings, SystemZone, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;
const ERRORS_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/errors.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, Interval, Settings } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
const { InvalidDateTimeError } = await import(${JSON.stringify(ERRORS_ENTRY_URL)});
${body}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("DateTime#plus/minus preserves sub-millisecond fractional timestamps in adjustTime", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("preserves fractional milliseconds across repeated sub-day and zero additions", () => {
        withFrozenSettings(nowTs, () => {
          const base = DateTime.utc(2024, 6, 15, 12, 0, 0, 0);
          const half = base.plus({ milliseconds: 0.5 });
          expect(half.toMillis()).toBe(base.toMillis() + 0.5);

          const whole = half.plus({ milliseconds: 0.5 });
          expect(whole.toMillis()).toBe(base.toMillis() + 1);

          expect(half.plus(0).toMillis()).toBe(base.toMillis() + 0.5);
          expect(half.plus({ seconds: 1 }).toMillis()).toBe(base.toMillis() + 1000.5);
          expect(half.plus({ hours: 2 }).toMillis()).toBe(base.toMillis() + 7200000.5);
          expect(half.minus({ milliseconds: 0.5 }).toMillis()).toBe(base.toMillis());

          // High-precision Unix seconds (positive and pre-1970 negative)
          const posSec = DateTime.fromSeconds(1000.0005, { zone: "UTC" });
          expect(posSec.plus({ seconds: 1 }).toMillis()).toBe(1001000.5);
          expect(posSec.minus({ seconds: 1 }).toMillis()).toBe(999000.5);

          const negMs = DateTime.fromMillis(-1000.5, { zone: "UTC" });
          expect(negMs.plus(0).toMillis()).toBe(-1000.5);
          expect(negMs.plus({ seconds: 1 }).toMillis()).toBe(-0.5);
          expect(negMs.plus({ milliseconds: 0.5 }).toMillis()).toBe(-1000);
        });
      });

      test("preserves fractional milliseconds across calendar shifts and DST boundaries", () => {
        withFrozenSettings(nowTs, () => {
          // UTC positive & negative epoch calendar shift
          const utcFrac = DateTime.utc(2024, 6, 15, 12, 0, 0, 0).plus({ milliseconds: 0.5 });
          expect(utcFrac.plus({ days: 1 }).toMillis()).toBe(utcFrac.toMillis() + 86400000);
          expect(utcFrac.plus({ months: 1 }).toMillis()).toBe(
            DateTime.utc(2024, 7, 15, 12, 0, 0, 0).toMillis() + 0.5
          );

          const negFrac = DateTime.fromMillis(-1000.5, { zone: "UTC" });
          expect(negFrac.plus({ days: 1 }).toMillis()).toBe(86398999.5);
          expect(negFrac.plus({ days: 1 }).minus({ days: 1 }).toMillis()).toBe(-1000.5);

          // Negative-offset and positive-offset IANA zones (including DST spring-forward and fall-back)
          const nyPreSpring = DateTime.fromISO("2024-03-09T12:00:00-05:00", {
            zone: "America/New_York",
          }).plus({ milliseconds: 0.25 });
          const nyPostSpring = nyPreSpring.plus({ days: 1 });
          expect(nyPostSpring.offset).toBe(-240);
          expect(nyPostSpring.toMillis()).toBe(
            DateTime.fromISO("2024-03-10T12:00:00-04:00", { zone: "America/New_York" }).toMillis() +
              0.25
          );

          const nyPreFall = DateTime.fromISO("2024-11-02T12:00:00-04:00", {
            zone: "America/New_York",
          }).plus({ milliseconds: 0.75 });
          const nyPostFall = nyPreFall.plus({ days: 1 });
          expect(nyPostFall.offset).toBe(-300);
          expect(nyPostFall.toMillis()).toBe(
            DateTime.fromISO("2024-11-03T12:00:00-05:00", { zone: "America/New_York" }).toMillis() +
              0.75
          );

          // Pre-1970 negative local timestamp with non-UTC offset
          const nyPre1970 = DateTime.fromMillis(1000.5, { zone: "America/New_York" });
          expect(nyPre1970.plus({ days: 1 }).toMillis()).toBe(86401000.5);

          const tokyoFrac = DateTime.fromMillis(-1000.5, { zone: "Asia/Tokyo" });
          expect(tokyoFrac.plus({ days: 1 }).toMillis()).toBe(86398999.5);
        });
      });

      test("keeps DST hole clearing, sub-day DST offset transitions, and Interval#divideEqually accurate", () => {
        withFrozenSettings(nowTs, () => {
          const hole = DateTime.fromISO("2024-03-10T02:30:00", { zone: "America/New_York" });
          expect(hole.wasHole).toBe(true);
          const afterHole = hole.plus({ minutes: 10 });
          expect(afterHole.wasHole).toBe(false);
          expect(afterHole.hour).toBe(3);
          expect(afterHole.minute).toBe(40);
          expect(hole.plus(0).wasHole).toBe(false);

          // Mixed calendar+time shift on a fractional timestamp landing on a DST gap clears wasHole
          const preGapFrac = DateTime.fromISO("2024-03-09T02:30:00-05:00", {
            zone: "America/New_York",
          }).plus({ milliseconds: 0.25 });
          const pureGapFrac = preGapFrac.plus({ days: 1 });
          expect(pureGapFrac.wasHole).toBe(true);
          expect(pureGapFrac.offset).toBe(-240);
          expect(pureGapFrac.toMillis()).toBe(
            DateTime.fromISO("2024-03-10T03:30:00-04:00", { zone: "America/New_York" }).toMillis() +
              0.25
          );
          const mixedGapFrac = preGapFrac.plus({ days: 1, minutes: 10 });
          expect(mixedGapFrac.wasHole).toBe(false);
          expect(mixedGapFrac.hour).toBe(3);
          expect(mixedGapFrac.minute).toBe(40);

          // Negative subMs stepping backward off a DST spring-forward boundary clears wasHole
          const pre1970At2 = DateTime.fromMillis(Date.UTC(1969, 11, 31, 7, 0, 0) - 0.5, {
            zone: "America/New_York",
          });
          expect(pre1970At2.hour).toBe(2);
          expect(pre1970At2.minute).toBe(0);
          const shiftedToSpringBoundary = pre1970At2.plus({ years: 54, months: 2, days: 10 });
          expect(shiftedToSpringBoundary.offset).toBe(-300);
          expect(shiftedToSpringBoundary.hour).toBe(1);
          expect(shiftedToSpringBoundary.minute).toBe(59);
          expect(shiftedToSpringBoundary.second).toBe(59);
          expect(shiftedToSpringBoundary.millisecond).toBe(999);
          expect(shiftedToSpringBoundary.wasHole).toBe(false);

          // Sub-day crossing DST fold updates offset accurately
          const preFold = DateTime.fromISO("2024-11-03T01:30:00-04:00", {
            zone: "America/New_York",
          });
          const postFold = preFold.plus({ hours: 1 });
          expect(postFold.offset).toBe(-300);
          expect(postFold.hour).toBe(1);
          expect(postFold.minute).toBe(30);

          // Interval#divideEqually with fractional start and fractional step
          const fracStart = DateTime.utc(2024, 6, 15, 0, 0, 0, 0).plus({ milliseconds: 0.25 });
          const fracEnd = fracStart.plus({ milliseconds: 10 });
          const iv = Interval.fromDateTimes(fracStart, fracEnd);
          const parts = iv.divideEqually(4);
          expect(parts).toHaveLength(4);
          expect(parts[0].start.toMillis()).toBe(fracStart.toMillis());
          expect(parts[0].end.toMillis()).toBe(fracStart.toMillis() + 2.5);
          expect(parts[1].start.toMillis()).toBe(parts[0].end.toMillis());
          expect(parts[1].end.toMillis()).toBe(fracStart.toMillis() + 5);
          expect(parts[2].end.toMillis()).toBe(fracStart.toMillis() + 7.5);
          expect(parts[3].end.toMillis()).toBe(fracEnd.toMillis());

          // Interval#divideEqually(7) sub-ms timestamps interact cleanly with startOf/endOf & DST shifts
          const dstStart = DateTime.fromISO("2024-03-09T12:00:00-05:00", {
            zone: "America/New_York",
          });
          const sevenParts = Interval.fromDateTimes(
            dstStart,
            dstStart.plus({ milliseconds: 10 })
          ).divideEqually(7);
          expect(sevenParts).toHaveLength(7);
          const fracDt = sevenParts[1].start;
          expect(Number.isInteger(fracDt.toMillis())).toBe(false);
          expect(fracDt.plus(0).toMillis()).toBe(fracDt.toMillis());
          expect(Number.isInteger(fracDt.startOf("millisecond").toMillis())).toBe(true);
          expect(fracDt.startOf("millisecond").toMillis()).toBe(
            fracDt.endOf("millisecond").toMillis()
          );
          const shiftedSeven = fracDt.plus({ days: 1 });
          expect(shiftedSeven.offset).toBe(-240);
          expect(shiftedSeven.toMillis() - fracDt.toMillis()).toBe(23 * 3600 * 1000);
          const subSeven = sevenParts[1].divideEqually(2);
          expect(subSeven).toHaveLength(2);
          expect(subSeven[0].start.toMillis()).toBe(sevenParts[1].start.toMillis());
          expect(subSeven[1].end.toMillis()).toBe(sevenParts[1].end.toMillis());

          // ±MAX_DATE boundaries remain sound
          const MAX_DATE = 8.64e15;
          const maxDt = DateTime.fromMillis(MAX_DATE, { zone: "UTC" });
          const minDt = DateTime.fromMillis(-MAX_DATE, { zone: "UTC" });
          expect(maxDt.plus(0).toMillis()).toBe(MAX_DATE);
          expect(minDt.plus(0).toMillis()).toBe(-MAX_DATE);
          expect(maxDt.plus({ milliseconds: 1 }).isValid).toBe(false);
          expect(minDt.minus({ milliseconds: 1 }).isValid).toBe(false);
          expect(fracDt.plus({ years: 300000 }).isValid).toBe(false);
        });
      });
    });
  }

  test("preserves fractional milliseconds on SystemZone across live TZ switches, DST gaps/folds, +-MAX_DATE, and NaN offsets", () => {
    // Steady-state SystemZone fractional arithmetic
    const sysBase = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0) + 0.5, {
      zone: SystemZone.instance,
    });
    expect(sysBase.plus(0).toMillis()).toBe(sysBase.toMillis());
    expect(sysBase.plus({ milliseconds: 0.5 }).toMillis()).toBe(sysBase.toMillis() + 0.5);
    expect(sysBase.plus({ seconds: 1 }).toMillis()).toBe(sysBase.toMillis() + 1000);
    expect(sysBase.plus({ days: 1 }).toMillis() - sysBase.toMillis()).toBeGreaterThan(0);
    expect(sysBase.plus({ days: 1 }).toMillis() % 1).toBe(0.5);

    runTzSubprocess(`
// 1. Live TZ switch Australia/Sydney (+11:00) -> America/New_York (-04:00) with fractional ts
process.env.TZ = "Australia/Sydney";
const baseTs = Date.UTC(2024, 9, 5, 16, 30, 0) + 0.25;
const dt = DateTime.fromMillis(baseTs, { zone: "local", locale: "en-US" });
assert.strictEqual(dt.toMillis(), baseTs);

process.env.TZ = "America/New_York";
const refNy = DateTime.fromMillis(baseTs, { zone: "America/New_York", locale: "en-US" });

// Zero duration & sub-day shifts preserve fractional ts AND refresh live NY offset/wall-clock
for (const dur of [0, { days: 0 }, { milliseconds: 0.5 }, { seconds: 1 }, { hours: 1 }, { hours: -1 }]) {
  const got = dt.plus(dur);
  const exp = refNy.plus(dur);
  assert.strictEqual(got.toMillis(), exp.toMillis(), "subday " + JSON.stringify(dur));
  assert.strictEqual(got.offset, exp.offset, "subday offset " + JSON.stringify(dur));
  assert.strictEqual(got.toISO(), exp.toISO(), "subday ISO " + JSON.stringify(dur));
}

// Calendar shifts (including crossing NY fall-back Nov 3) and cancelling calendar+time shifts
for (const dur of [{ days: 1 }, { months: 1 }, { days: 1, hours: -24 }]) {
  const got = dt.plus(dur);
  const exp = refNy.plus(dur);
  assert.strictEqual(got.toMillis(), exp.toMillis(), "calendar " + JSON.stringify(dur));
  assert.strictEqual(got.offset, exp.offset, "calendar offset " + JSON.stringify(dur));
  assert.strictEqual(got.toISO(), exp.toISO(), "calendar ISO " + JSON.stringify(dur));
}

// 2. Pre-1970 localBase sign flip across live TZ switch: Asia/Tokyo (+09) -> America/New_York (-05)
process.env.TZ = "Asia/Tokyo";
const signFlip = DateTime.fromMillis(1000.25, { zone: "local", locale: "en-US" });
process.env.TZ = "America/New_York";
assert.strictEqual(signFlip.plus({ days: 1 }).toMillis(), 86401000.25);

// 3. DST spring-forward gap and backward boundary crossing across live TZ switch
process.env.TZ = "UTC";
const preGap = DateTime.fromMillis(Date.UTC(2024, 2, 9, 7, 30, 0) + 0.25, { zone: "local" });
process.env.TZ = "America/New_York";
const gapDay = preGap.plus({ days: 1 });
assert.strictEqual(gapDay.wasHole, true);
assert.strictEqual(gapDay.offset, -240);
assert.strictEqual(gapDay.toMillis(), Date.UTC(2024, 2, 10, 7, 30, 0) + 0.25);
const gapMixed = preGap.plus({ days: 1, minutes: 10 });
assert.strictEqual(gapMixed.wasHole, false);
assert.strictEqual(gapMixed.toMillis(), Date.UTC(2024, 2, 10, 7, 40, 0) + 0.25);
assert.strictEqual(gapDay.plus(0).wasHole, false);
assert.strictEqual(gapDay.plus(0).toMillis(), gapDay.toMillis());

process.env.TZ = "Australia/Sydney";
const pre1970At2 = DateTime.fromMillis(Date.UTC(1969, 11, 31, 7, 0, 0) - 0.5, { zone: "local" });
process.env.TZ = "America/New_York";
const backOffHole = pre1970At2.plus({ years: 54, months: 2, days: 10 });
assert.strictEqual(backOffHole.offset, -300);
assert.strictEqual(backOffHole.wasHole, false);
assert.strictEqual(backOffHole.toMillis(), Date.UTC(2024, 2, 10, 7, 0, 0) - 0.5);

// 4. DST fall-back fold occurrences preserve fractional ts across live TZ switch
process.env.TZ = "UTC";
const f1 = DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0) + 0.25, { zone: "local" });
const f2 = DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0) + 0.25, { zone: "local" });
process.env.TZ = "America/New_York";
assert.strictEqual(f1.plus(0).offset, -240);
assert.strictEqual(f1.plus(0).toMillis(), f1.toMillis());
assert.strictEqual(f2.plus(0).offset, -300);
assert.strictEqual(f2.plus(0).toMillis(), f2.toMillis());
assert.strictEqual(f1.plus({ minutes: 10 }).toMillis(), f1.toMillis() + 600000);
assert.strictEqual(f2.plus({ minutes: 10 }).toMillis(), f2.toMillis() + 600000);

// 5. +-MAX_DATE overflow and Settings.throwOnInvalid on SystemZone after TZ switch
const MAX_DATE = 8.64e15;
process.env.TZ = "America/New_York";
const maxNy = DateTime.fromMillis(MAX_DATE, { zone: "local" });
process.env.TZ = "Australia/Sydney";
Settings.throwOnInvalid = false;
const recovered = maxNy.minus({ hours: 12 });
assert.strictEqual(recovered.isValid, true);
assert.strictEqual(recovered.toMillis(), MAX_DATE - 12 * 3600000);
assert.strictEqual(recovered.offset, 600);
assert.strictEqual(maxNy.plus(0).isValid, false);
assert.strictEqual(maxNy.plus({ days: 1 }).isValid, false);
Settings.throwOnInvalid = true;
assert.throws(() => maxNy.plus(0), InvalidDateTimeError);
assert.throws(() => maxNy.plus({ days: 1 }), InvalidDateTimeError);
Settings.throwOnInvalid = false;
`);

    // 6. Custom type="system" zone returning NaN offset on fractional ts + throwOnInvalid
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

    const savedThrow = Settings.throwOnInvalid;
    try {
      const zone = new MutableSystemZone();
      const fracCustom = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0) + 0.5, { zone });
      currentOffset = NaN;
      Settings.throwOnInvalid = false;
      expect(fracCustom.plus(0).isValid).toBe(false);
      expect(fracCustom.plus({ hours: 1 }).isValid).toBe(false);
      expect(fracCustom.plus({ days: 1 }).isValid).toBe(false);
      Settings.throwOnInvalid = true;
      expect(() => fracCustom.plus(0)).toThrow();
      expect(() => fracCustom.plus({ hours: 1 })).toThrow();
      expect(() => fracCustom.plus({ days: 1 })).toThrow();
    } finally {
      Settings.throwOnInvalid = savedThrow;
    }
  });
});
