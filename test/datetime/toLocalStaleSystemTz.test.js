/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, FixedOffsetZone, IANAZone, Settings, SystemZone, Zone } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;
const ERRORS_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/errors.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, Settings, SystemZone } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
const { InvalidDateTimeError } = await import(${JSON.stringify(ERRORS_ENTRY_URL)});
${body}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "system";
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

describe("DateTime#toLocal / setZone('local') refresh stale SystemZone after host TZ changes", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("preserves === fast-path with at most 1 offset() call on SystemZone and 0 on IANA/fixed/reconfigure", () => {
        withFrozenSettings(nowTs, () => {
          const dt = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: "local" });
          const sysSpy = jest.spyOn(SystemZone.instance, "offset");
          try {
            expect(dt.toLocal()).toBe(dt);
            expect(sysSpy).toHaveBeenCalledTimes(1);

            sysSpy.mockClear();
            expect(dt.setZone("local")).toBe(dt);
            expect(sysSpy).toHaveBeenCalledTimes(1);

            sysSpy.mockClear();
            expect(dt.setZone("system")).toBe(dt);
            expect(sysSpy).toHaveBeenCalledTimes(1);

            sysSpy.mockClear();
            expect(dt.setZone(SystemZone.instance)).toBe(dt);
            expect(sysSpy).toHaveBeenCalledTimes(1);

            sysSpy.mockClear();
            expect(dt.setZone("local", { keepLocalTime: true })).toBe(dt);
            expect(sysSpy).toHaveBeenCalledTimes(1);

            sysSpy.mockClear();
            expect(dt.reconfigure({ locale: "fr" }).offset).toBe(dt.offset);
            expect(dt.setLocale("de").offset).toBe(dt.offset);
            expect(sysSpy).toHaveBeenCalledTimes(0);
          } finally {
            sysSpy.mockRestore();
          }

          // Invalid DateTime remains untouched and non-throwing even when throwOnInvalid is true
          const inv = DateTime.invalid("bad");
          Settings.throwOnInvalid = true;
          expect(inv.toLocal()).toBe(inv);
          expect(inv.setZone("local")).toBe(inv);
          const invReconf = inv.reconfigure({ locale: "fr" });
          expect(invReconf.isValid).toBe(false);
          expect(invReconf.invalidReason).toBe("bad");
          const invSetLoc = inv.setLocale("fr");
          expect(invSetLoc.isValid).toBe(false);
          expect(invSetLoc.invalidReason).toBe("bad");
          Settings.throwOnInvalid = false;

          // Non-system zones never re-invoke zone.offset() on same-zone setZone, reconfigure, or setLocale
          const iana = IANAZone.create("America/New_York");
          const fixed = FixedOffsetZone.instance(330);
          const dtIana = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: iana });
          const dtFixed = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: fixed });

          const ianaSpy = jest.spyOn(iana, "offset");
          const fixedSpy = jest.spyOn(fixed, "offset");
          try {
            expect(dtIana.setZone(iana)).toBe(dtIana);
            expect(dtIana.reconfigure({ locale: "fr" }).offset).toBe(dtIana.offset);
            expect(dtIana.setLocale("de").offset).toBe(dtIana.offset);
            expect(ianaSpy).toHaveBeenCalledTimes(0);

            expect(dtFixed.setZone(fixed)).toBe(dtFixed);
            expect(dtFixed.reconfigure({ locale: "fr" }).offset).toBe(dtFixed.offset);
            expect(dtFixed.setLocale("de").offset).toBe(dtFixed.offset);
            expect(fixedSpy).toHaveBeenCalledTimes(0);
          } finally {
            ianaSpy.mockRestore();
            fixedSpy.mockRestore();
          }
        });
      });
    });
  }

  test("handles custom type='system' zone returning NaN offset safely with single offset() call and Settings.throwOnInvalid", () => {
    withFrozenSettings(NOW_SAMPLES.summer, () => {
      let currentOffset = -240;
      let calls = 0;

      class MutableSystemZone extends Zone {
        get type() {
          return "system";
        }
        get name() {
          return "custom-system";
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
          calls += 1;
          return currentOffset;
        }
        equals(other) {
          return other === this;
        }
      }

      const zone = new MutableSystemZone();
      const dt = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone });
      expect(dt.isValid).toBe(true);
      expect(dt.offset).toBe(-240);

      // Unchanged offset: 1 offset() call, === fast-path
      calls = 0;
      expect(dt.setZone(zone)).toBe(dt);
      expect(calls).toBe(1);

      // Changed offset: 1 offset() call, refreshed
      currentOffset = 120;
      calls = 0;
      const refreshed = dt.setZone(zone);
      expect(calls).toBe(1);
      expect(refreshed.isValid).toBe(true);
      expect(refreshed.offset).toBe(120);
      expect(refreshed.hour).toBe(14);

      // NaN offset: 1 offset() call, invalid DateTime (and throws when throwOnInvalid is true)
      currentOffset = NaN;
      calls = 0;
      const invalidDt = dt.setZone(zone);
      expect(calls).toBe(1);
      expect(invalidDt.isValid).toBe(false);
      expect(invalidDt.invalidReason).toBe("invalid input");

      Settings.throwOnInvalid = true;
      calls = 0;
      expect(() => dt.setZone(zone)).toThrow();
      expect(calls).toBe(1);
      Settings.throwOnInvalid = false;

      // keepLocalTime with NaN offset returns invalid cleanly
      const invalidKept = dt.setZone(zone, { keepLocalTime: true });
      expect(invalidKept.isValid).toBe(false);
      expect(invalidKept.invalidReason).toBe("invalid input");
    });
  });

  test("refreshes c and o across mid-process process.env.TZ switches, DST folds/gaps, fractional zones, LMT, keepLocalTime, and +-MAX_DATE", () => {
    runTzSubprocess(`
const MAX_DATE = 8.64e15;

// 1. America/New_York (-04:00) -> Australia/Sydney (+10:00) -> back to America/New_York
process.env.TZ = "America/New_York";
const ts = Date.UTC(2024, 6, 15, 12, 0, 0);
const dtNY = DateTime.fromMillis(ts, { zone: "local", locale: "en-US" });
assert.strictEqual(dtNY.offset, -240);
assert.strictEqual(dtNY.hour, 8);
assert.strictEqual(dtNY.toLocal(), dtNY);

process.env.TZ = "Australia/Sydney";
const expectedSyd = DateTime.fromMillis(ts, { zone: "Australia/Sydney", locale: "en-US" });

// Count SystemZone.instance.offset() calls on refresh: must be at most 1x without keepLocalTime
const origOffset = SystemZone.instance.offset;
let offsetCalls = 0;
SystemZone.instance.offset = function (t) {
  offsetCalls += 1;
  return origOffset.call(this, t);
};
try {
  for (const fn of [
    () => dtNY.toLocal(),
    () => dtNY.setZone("local"),
    () => dtNY.setZone("system"),
    () => dtNY.setZone("default"),
    () => dtNY.setZone(SystemZone.instance),
  ]) {
    offsetCalls = 0;
    const refreshed = fn();
    assert.strictEqual(offsetCalls, 1);
    assert.notStrictEqual(refreshed, dtNY);
    assert.strictEqual(refreshed.isValid, true);
    assert.strictEqual(refreshed.toMillis(), ts);
    assert.strictEqual(refreshed.offset, 600);
    assert.strictEqual(refreshed.hour, 22);
    assert.strictEqual(refreshed.toISO(), expectedSyd.toISO());
    // Already refreshed in current TZ -> fast-path returns exact same reference with 1 offset() call
    offsetCalls = 0;
    assert.strictEqual(refreshed.toLocal(), refreshed);
    assert.strictEqual(offsetCalls, 1);
  }
} finally {
  SystemZone.instance.offset = origOffset;
}

// Original snapshot stays immutable
assert.strictEqual(dtNY.offset, -240);
assert.strictEqual(dtNY.hour, 8);

// keepLocalTime / keepCalendarTime preserve wall-clock 08:00 and re-anchor in Australia/Sydney
for (const opt of [{ keepLocalTime: true }, { keepCalendarTime: true }]) {
  const kept = dtNY.setZone("local", opt);
  assert.strictEqual(kept.isValid, true);
  assert.strictEqual(kept.offset, 600);
  assert.strictEqual(kept.offset, kept.zone.offset(kept.ts));
  assert.deepStrictEqual(kept.toObject(), dtNY.toObject());
  assert.strictEqual(kept.toMillis(), Date.UTC(2024, 6, 14, 22, 0, 0));
  assert.strictEqual(kept.toISO(), "2024-07-15T08:00:00.000+10:00");
}

// Switch back to America/New_York: refreshed Sydney instance refreshes back, dtNY hits === fast-path
const dtSyd = dtNY.toLocal();
process.env.TZ = "America/New_York";
assert.strictEqual(dtNY.toLocal(), dtNY);
const backToNy = dtSyd.toLocal();
assert.strictEqual(backToNy.offset, -240);
assert.strictEqual(backToNy.hour, 8);
assert.strictEqual(backToNy.toMillis(), ts);

// 2. DST fall-back fold in Australia/Sydney (2024-04-07 02:30+11 vs 02:30+10)
const foldTs1 = Date.UTC(2024, 3, 6, 15, 30, 0);
const foldTs2 = Date.UTC(2024, 3, 6, 16, 30, 0);
const foldNy1 = DateTime.fromMillis(foldTs1, { zone: "local" });
const foldNy2 = DateTime.fromMillis(foldTs2, { zone: "local" });

process.env.TZ = "Australia/Sydney";
const foldSyd1 = foldNy1.toLocal();
const foldSyd2 = foldNy2.toLocal();
assert.strictEqual(foldSyd1.offset, 660);
assert.strictEqual(foldSyd2.offset, 600);
assert.strictEqual(foldSyd1.toISO(), "2024-04-07T02:30:00.000+11:00");
assert.strictEqual(foldSyd2.toISO(), "2024-04-07T02:30:00.000+10:00");
assert.strictEqual(foldSyd1.toLocal(), foldSyd1);
assert.strictEqual(foldSyd2.toLocal(), foldSyd2);
assert.deepStrictEqual(
  foldSyd1.getPossibleOffsets().map((d) => [d.toMillis(), d.offset]),
  [[foldTs1, 660], [foldTs2, 600]]
);

// 3. DST spring-forward gap: keepLocalTime into Sydney gap & clearing NY wasHole on toLocal()
process.env.TZ = "America/New_York";
const nyGap = DateTime.fromObject({ year: 2024, month: 3, day: 10, hour: 2, minute: 30 }, { zone: "local" });
assert.strictEqual(nyGap.wasHole, true);
const nyWallAtSydGap = DateTime.fromObject(
  { year: 2024, month: 10, day: 6, hour: 2, minute: 30 },
  { zone: "local" }
);

process.env.TZ = "Australia/Sydney";
const nyGapInSyd = nyGap.toLocal();
assert.strictEqual(nyGapInSyd.wasHole, false);
assert.strictEqual(nyGapInSyd.offset, 660);
assert.strictEqual(nyGapInSyd.toMillis(), nyGap.toMillis());

const keptIntoSydGap = nyWallAtSydGap.setZone("local", { keepLocalTime: true });
const ianaGap = nyWallAtSydGap.setZone("Australia/Sydney", { keepLocalTime: true });
assert.strictEqual(keptIntoSydGap.toISO(), ianaGap.toISO());
assert.strictEqual(keptIntoSydGap.wasHole, true);

// 4. Fractional-hour & zero-offset zones (Asia/Kathmandu +05:45, Australia/Lord_Howe +10:30, UTC +00:00)
for (const [tz, expectedOffset] of [
  ["Asia/Kathmandu", 345],
  ["Australia/Lord_Howe", 630],
  ["America/St_Johns", -150],
  ["UTC", 0],
]) {
  process.env.TZ = tz;
  const r = dtNY.toLocal();
  assert.strictEqual(r.offset, expectedOffset);
  assert.strictEqual(r.offset, r.zone.offset(r.ts));
  assert.strictEqual(r.toMillis(), ts);
  assert.strictEqual(r.toLocal(), r);
}

// 5. Pre-1973 LMT consistency
process.env.TZ = "America/New_York";
const lmtTs = Date.UTC(1883, 10, 18, 16, 58, 0);
const lmtNy = DateTime.fromMillis(lmtTs, { zone: "local" });
assert.strictEqual(lmtNy.offset, SystemZone.instance.offset(lmtTs));
assert.strictEqual(lmtNy.toLocal(), lmtNy);

process.env.TZ = "Europe/Paris";
const lmtParis = lmtNy.toLocal();
assert.strictEqual(lmtParis.toMillis(), lmtTs);
assert.strictEqual(lmtParis.offset, SystemZone.instance.offset(lmtTs));
assert.strictEqual(lmtParis.toLocal(), lmtParis);

// 6. +-MAX_DATE boundary overflow handling under TZ switch and Settings.throwOnInvalid
process.env.TZ = "America/New_York";
const maxNy = DateTime.fromMillis(MAX_DATE, { zone: "local" });
assert.strictEqual(maxNy.isValid, true);
assert.strictEqual(maxNy.toLocal(), maxNy);

process.env.TZ = "Australia/Sydney";
Settings.throwOnInvalid = false;
const maxOverflow = maxNy.toLocal();
assert.strictEqual(maxOverflow.isValid, false);
assert.strictEqual(maxOverflow.invalidReason, "invalid input");

const maxKeepLocal = maxNy.setZone("local", { keepLocalTime: true });
assert.strictEqual(maxKeepLocal.isValid, true);
assert.deepStrictEqual(maxKeepLocal.toObject(), maxNy.toObject());
assert.strictEqual(maxKeepLocal.offset, 600);

Settings.throwOnInvalid = true;
assert.throws(() => maxNy.toLocal(), InvalidDateTimeError);
Settings.throwOnInvalid = false;

// -MAX_DATE: Australia/Sydney (+600) -> America/New_York (-300/-240) overflows on toLocal()
process.env.TZ = "Australia/Sydney";
const minSyd = DateTime.fromMillis(-MAX_DATE, { zone: "local" });
assert.strictEqual(minSyd.isValid, true);
assert.strictEqual(minSyd.toLocal(), minSyd);

process.env.TZ = "America/New_York";
Settings.throwOnInvalid = false;
const minToLocalInvalid = minSyd.toLocal();
assert.strictEqual(minToLocalInvalid.isValid, false);
assert.strictEqual(minToLocalInvalid.invalidReason, "invalid input");

Settings.throwOnInvalid = true;
assert.throws(() => minSyd.toLocal(), InvalidDateTimeError);
Settings.throwOnInvalid = false;
`);
  });

  test("reconfigure() and setLocale() do NOT silently rezone stale SystemZone instances and preserve diffRelative antisymmetry", () => {
    runTzSubprocess(`
const MAX_DATE = 8.64e15;

// 1. reconfigure() / setLocale() preserve snapshot c, o, wasHole and make 0 zone.offset() calls
process.env.TZ = "America/New_York";
const nyGap = DateTime.fromObject(
  { year: 2024, month: 3, day: 10, hour: 2, minute: 30 },
  { zone: "local", locale: "en-US" }
);
assert.strictEqual(nyGap.wasHole, true);
assert.strictEqual(nyGap.offset, -240);
assert.strictEqual(nyGap.hour, 3);

const maxNy = DateTime.fromMillis(MAX_DATE, { zone: "local" });
assert.strictEqual(maxNy.isValid, true);

process.env.TZ = "Australia/Sydney";
const origOffset = SystemZone.instance.offset;
let offsetCalls = 0;
SystemZone.instance.offset = function (t) {
  offsetCalls += 1;
  return origOffset.call(this, t);
};
try {
  const reconf = nyGap.reconfigure({ locale: "fr" });
  assert.strictEqual(offsetCalls, 0);
  assert.strictEqual(reconf.isValid, true);
  assert.strictEqual(reconf.locale, "fr");
  assert.strictEqual(reconf.toMillis(), nyGap.toMillis());
  assert.strictEqual(reconf.offset, -240);
  assert.strictEqual(reconf.hour, 3);
  assert.strictEqual(reconf.wasHole, true);

  const setLoc = nyGap.setLocale("de");
  assert.strictEqual(offsetCalls, 0);
  assert.strictEqual(setLoc.isValid, true);
  assert.strictEqual(setLoc.locale, "de");
  assert.strictEqual(setLoc.toMillis(), nyGap.toMillis());
  assert.strictEqual(setLoc.offset, -240);
  assert.strictEqual(setLoc.hour, 3);
  assert.strictEqual(setLoc.wasHole, true);

  // Even at +MAX_DATE with throwOnInvalid=true, reconfigure()/setLocale() do not rezone or throw
  Settings.throwOnInvalid = true;
  const maxReconf = maxNy.reconfigure({ locale: "fr" });
  const maxSetLoc = maxNy.setLocale("fr");
  assert.strictEqual(offsetCalls, 0);
  assert.strictEqual(maxReconf.isValid, true);
  assert.strictEqual(maxReconf.offset, maxNy.offset);
  assert.strictEqual(maxSetLoc.isValid, true);
  assert.strictEqual(maxSetLoc.offset, maxNy.offset);
  Settings.throwOnInvalid = false;
} finally {
  SystemZone.instance.offset = origOffset;
}

// 2. Regression: diffRelative / toRelativeCalendar antisymmetry on stale SystemZone (NY -> Honolulu)
process.env.TZ = "America/New_York";
// 2024-07-07T20:00 NY (Sun wk 27 in fr) vs 2024-07-08T01:00 NY (Mon wk 28 in fr; Sun wk 27 in Honolulu!)
const sunNy = DateTime.fromObject(
  { year: 2024, month: 7, day: 7, hour: 20, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const monNy = DateTime.fromObject(
  { year: 2024, month: 7, day: 8, hour: 1, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const opts = { unit: "weeks", useLocaleWeeks: true, locale: "fr" };
const expectedForward = monNy.toRelativeCalendar({ ...opts, base: sunNy });
const expectedBackward = sunNy.toRelativeCalendar({ ...opts, base: monNy });
assert.strictEqual(expectedForward, "la semaine prochaine");
assert.strictEqual(expectedBackward, "la semaine derni\\u00e8re");

process.env.TZ = "Pacific/Honolulu";
// Co-stale SystemZone pairs refresh atomically to the live zone (aligning with Audit B19,
// Wave 30-1, and Interval#hasSame): in Pacific/Honolulu both instants fall on Sunday Jul 7 (wk 27),
// so both directions are antisymmetrically "cette semaine".
const afterSwitchForward = monNy.toRelativeCalendar({ ...opts, base: sunNy });
const afterSwitchBackward = sunNy.toRelativeCalendar({ ...opts, base: monNy });
assert.strictEqual(afterSwitchForward, "cette semaine");
assert.strictEqual(afterSwitchBackward, "cette semaine");
`);
  });
});
