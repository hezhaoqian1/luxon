/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Settings } from "../../src/luxon";

// 2026-01-31T20:00:00Z:
// - America/New_York (UTC-5):  2026-01-31 15:00 EST (January)
// - Asia/Tokyo (UTC+9):        2026-02-01 05:00 GMT+9 (February, +14h & cross-month)
// - Pacific/Auckland (UTC+13): 2026-02-01 09:00 GMT+13 (February, +18h vs NY)
const CROSS_MONTH_NY_TYO_TS = Date.UTC(2026, 0, 31, 20, 0, 0);

// 2026-01-31T12:30:00Z:
// - America/New_York (UTC-5):  2026-01-31 07:30 EST (January)
// - Asia/Tokyo (UTC+9):        2026-01-31 21:30 GMT+9 (January)
// - Pacific/Auckland (UTC+13): 2026-02-01 01:30 GMT+13 (February, cross-month vs Tokyo)
const CROSS_MONTH_TYO_AKL_TS = Date.UTC(2026, 0, 31, 12, 30, 0);

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function withIsolatedEnv(nowTs, fn) {
  const hadTZ = Object.prototype.hasOwnProperty.call(process.env, "TZ");
  const oldTZ = process.env.TZ;
  const oldResolvedTZ = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
  const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
  const oldDefaultWeekSettings = Settings.defaultWeekSettings;
  const oldTwoDigitCutoffYear = Settings.twoDigitCutoffYear;
  const oldThrowOnInvalid = Settings.throwOnInvalid;

  try {
    Settings.now = () => nowTs;
    Settings.defaultZone = "system";
    Settings.defaultLocale = null;
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.defaultWeekSettings = null;
    Settings.twoDigitCutoffYear = 60;
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    if (hadTZ) {
      process.env.TZ = oldTZ;
    } else {
      if (oldResolvedTZ && oldResolvedTZ !== "Etc/Unknown") {
        process.env.TZ = oldResolvedTZ;
      }
      delete process.env.TZ;
    }
    Settings.now = oldNow;
    Settings.defaultZone = oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.defaultNumberingSystem = oldDefaultNumberingSystem;
    Settings.defaultOutputCalendar = oldDefaultOutputCalendar;
    Settings.defaultWeekSettings = oldDefaultWeekSettings;
    Settings.twoDigitCutoffYear = oldTwoDigitCutoffYear;
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

// Jest's jest-environment-node isolates process.env behind an in-memory Proxy
// (jest-util/createProcessObject), so mutating process.env.TZ inside a Jest VM
// does not trigger Node/ICU's tzset(). Run a real Node ESM child process to
// verify authentic runtime process.env.TZ switching without Settings.resetCaches().
function runRealRuntimeTZScript(nowTs) {
  const script = `
import assert from "assert";
const { DateTime, Interval, Settings } = await import(${JSON.stringify(LUXON_ENTRY_URL)});

const TS1 = ${CROSS_MONTH_NY_TYO_TS};
const TS2 = ${CROSS_MONTH_TYO_AKL_TS};
const NOW_TS = ${nowTs};

const hadTZ = Object.prototype.hasOwnProperty.call(process.env, "TZ");
const oldTZ = process.env.TZ;
const oldResolvedTZ = new Intl.DateTimeFormat().resolvedOptions().timeZone;
const oldNow = Settings.now;
const oldDefaultZone = Settings.defaultZone;
const oldDefaultLocale = Settings.defaultLocale;
const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
const oldDefaultWeekSettings = Settings.defaultWeekSettings;
const oldTwoDigitCutoffYear = Settings.twoDigitCutoffYear;
const oldThrowOnInvalid = Settings.throwOnInvalid;

try {
  Settings.now = () => NOW_TS;
  Settings.defaultZone = "system";
  Settings.defaultLocale = null;
  Settings.defaultNumberingSystem = null;
  Settings.defaultOutputCalendar = null;
  Settings.defaultWeekSettings = null;
  Settings.twoDigitCutoffYear = 60;
  Settings.throwOnInvalid = false;
  Settings.resetCaches();

  const sequence = [
    "America/New_York",
    "Asia/Tokyo",
    "Pacific/Auckland",
    "Asia/Seoul",
    "America/New_York",
  ];
  const macros = [
    ["f", DateTime.DATETIME_SHORT],
    ["ff", DateTime.DATETIME_MED],
    ["fff", DateTime.DATETIME_FULL],
    ["ffff", DateTime.DATETIME_HUGE],
  ];

  // 1. Full runtime TZ switch matrix WITHOUT Settings.resetCaches()
  for (const tz of sequence) {
    process.env.TZ = tz;
    for (const ts of [TS1, TS2]) {
      const jsDate = new Date(ts);
      const jsEnd = new Date(ts + 2 * 3600 * 1000);
      const dtEn = DateTime.fromMillis(ts, { locale: "en-US" });
      const dtFr = DateTime.fromMillis(ts, { locale: "fr-FR" });
      const dtJa = DateTime.fromMillis(ts, { locale: "ja-JP" });
      const dtU = DateTime.fromMillis(ts, { locale: "fr-FR-u-ca-gregory" });

      assert.strictEqual(dtEn.zone.type, "system");
      assert.strictEqual(dtEn.zoneName, tz);

      // toLocaleString
      for (const preset of [
        DateTime.DATE_SHORT,
        DateTime.DATETIME_SHORT,
        DateTime.DATETIME_MED,
        DateTime.DATETIME_FULL,
        DateTime.DATETIME_HUGE,
      ]) {
        const expected = new Intl.DateTimeFormat("en-US", {
          ...preset,
          timeZone: tz,
        }).format(jsDate);
        assert.strictEqual(dtEn.toLocaleString(preset), expected);
      }

      // toLocaleParts (default {} and DATETIME_SHORT)
      assert.deepStrictEqual(
        dtEn.toLocaleParts(),
        new Intl.DateTimeFormat("en-US", { timeZone: tz }).formatToParts(jsDate)
      );
      assert.deepStrictEqual(
        dtEn.toLocaleParts(DateTime.DATETIME_SHORT),
        new Intl.DateTimeFormat("en-US", {
          ...DateTime.DATETIME_SHORT,
          timeZone: tz,
        }).formatToParts(jsDate)
      );

      // resolvedLocaleOptions + underlying PolyDateFormatter resolvedOptions().timeZone
      assert.strictEqual(dtEn.resolvedLocaleOptions().locale, "en-US");
      assert.strictEqual(dtEn.loc.dtFormatter(dtEn).resolvedOptions().timeZone, tz);
      assert.deepStrictEqual(
        dtEn.toLocaleParts(),
        new Intl.DateTimeFormat("en-US", { timeZone: tz }).formatToParts(jsDate)
      );

      // toFormat("MMMM") across fr-FR, ja-JP, and non-gregory outputCalendar
      const expectedFrMonth = new Intl.DateTimeFormat("fr-FR", {
        month: "long",
        day: "numeric",
        timeZone: tz,
      })
        .formatToParts(jsDate)
        .find((p) => p.type === "month").value;
      assert.strictEqual(dtFr.toFormat("MMMM"), expectedFrMonth);

      const expectedJaMonth = new Intl.DateTimeFormat("ja-JP", {
        month: "long",
        timeZone: tz,
      }).format(jsDate);
      assert.strictEqual(dtJa.toFormat("MMMM"), expectedJaMonth);

      const dtIslamic = dtEn.reconfigure({ outputCalendar: "islamic" });
      const expectedIslamicMonth = new Intl.DateTimeFormat("en-US-u-ca-islamic", {
        month: "long",
        day: "numeric",
        timeZone: tz,
      })
        .formatToParts(jsDate)
        .find((p) => p.type === "month").value;
      assert.strictEqual(dtIslamic.toFormat("MMMM"), expectedIslamicMonth);

      // toFormat("f" / "ff" / "fff" / "ffff")
      for (const [token, preset] of macros) {
        const expectedMacro = new Intl.DateTimeFormat("en-US", {
          ...preset,
          timeZone: tz,
        }).format(jsDate);
        assert.strictEqual(dtEn.toFormat(token), expectedMacro);
      }

      // Interval#toLocaleString
      const interval = Interval.after(dtEn, { hours: 2 });
      for (const preset of [
        DateTime.DATE_SHORT,
        DateTime.DATETIME_SHORT,
        DateTime.DATETIME_FULL,
      ]) {
        const expectedInterval = new Intl.DateTimeFormat("en-US", {
          ...preset,
          timeZone: tz,
        }).formatRange(jsDate, jsEnd);
        assert.strictEqual(interval.toLocaleString(preset), expectedInterval);
      }

      // parseLocaleString (-u- locale) cross-TZ isolation
      assert.deepStrictEqual(
        dtU.toLocaleParts(),
        new Intl.DateTimeFormat("fr-FR-u-ca-gregory", { timeZone: tz }).formatToParts(jsDate)
      );

      // Explicit opts.timeZone remains pinned
      assert.strictEqual(
        dtEn.toLocaleString({ ...DateTime.DATETIME_SHORT, timeZone: "America/Los_Angeles" }),
        new Intl.DateTimeFormat("en-US", {
          ...DateTime.DATETIME_SHORT,
          timeZone: "America/Los_Angeles",
        }).format(jsDate)
      );
    }
  }

  // 2. Concrete 14-hour offset & cross-month assertions
  process.env.TZ = "America/New_York";
  assert.strictEqual(DateTime.fromMillis(TS1, { locale: "fr-FR" }).toFormat("MMMM"), "janvier");
  assert.strictEqual(
    DateTime.fromMillis(TS1, { locale: "en-US" })
      .toLocaleString(DateTime.DATETIME_SHORT)
      .replace(/\\s+/g, " "),
    "1/31/2026, 3:00 PM"
  );

  process.env.TZ = "Asia/Tokyo";
  assert.strictEqual(DateTime.fromMillis(TS1, { locale: "fr-FR" }).toFormat("MMMM"), "février");
  assert.strictEqual(
    DateTime.fromMillis(TS1, { locale: "en-US" })
      .toLocaleString(DateTime.DATETIME_SHORT)
      .replace(/\\s+/g, " "),
    "2/1/2026, 5:00 AM"
  );
  assert.strictEqual(DateTime.fromMillis(TS2, { locale: "fr-FR" }).toFormat("MMMM"), "janvier");
  const tokyoHuge = DateTime.fromMillis(TS1, { locale: "en-US" }).toFormat("ffff");
  assert(tokyoHuge.includes("Japan"));

  process.env.TZ = "Asia/Seoul";
  const seoulHuge = DateTime.fromMillis(TS1, { locale: "en-US" }).toFormat("ffff");
  assert(seoulHuge.includes("Korean"));
  assert.notStrictEqual(seoulHuge, tokyoHuge);

  process.env.TZ = "Pacific/Auckland";
  assert.strictEqual(
    DateTime.fromMillis(TS1, { locale: "en-US" })
      .toLocaleString(DateTime.DATETIME_SHORT)
      .replace(/\\s+/g, " "),
    "2/1/2026, 9:00 AM"
  );
  assert.strictEqual(DateTime.fromMillis(TS2, { locale: "fr-FR" }).toFormat("MMMM"), "février");

  // 3. Unrecognized TZ (resolving to Etc/Unknown) must not throw RangeError
  for (const weirdTZ of ["UTC+5", "EST+5", ""]) {
    process.env.TZ = weirdTZ;
    const dtWeird = DateTime.fromMillis(TS1, { locale: "en-US" });
    assert.strictEqual(typeof dtWeird.toLocaleString(DateTime.DATETIME_SHORT), "string");
    assert(Array.isArray(dtWeird.toLocaleParts()));
    assert.strictEqual(typeof dtWeird.toFormat("f"), "string");
  }

  // 4. Deleting TZ (envTZ === undefined) and switching back to valid TZ
  process.env.TZ = "Asia/Tokyo";
  delete process.env.TZ;
  const unsetTZ = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dtUnset = DateTime.fromMillis(TS1, { locale: "en-US" });
  assert.strictEqual(
    dtUnset.toLocaleString(DateTime.DATETIME_SHORT),
    new Intl.DateTimeFormat("en-US", DateTime.DATETIME_SHORT).format(new Date(TS1))
  );
  assert.strictEqual(dtUnset.loc.dtFormatter(dtUnset).resolvedOptions().timeZone, unsetTZ);

  process.env.TZ = "Asia/Tokyo";
  assert.strictEqual(DateTime.fromMillis(TS1, { locale: "fr-FR" }).toFormat("MMMM"), "février");

  // 5. UTC vs Etc/GMT aliases (same resolvedOptions().timeZone === "UTC", distinct zone names!)
  Settings.resetCaches();
  for (const tz of ["UTC", "Etc/GMT", "UTC", "Etc/GMT+0", "Etc/UTC", "Greenwich"]) {
    process.env.TZ = tz;
    const jsDate = new Date(TS1);
    const jsEnd = new Date(TS1 + 2 * 3600 * 1000);
    const dtAlias = DateTime.fromMillis(TS1, { locale: "en-US" });
    for (const opts of [
      DateTime.DATETIME_FULL,
      { dateStyle: "full", timeStyle: "full" },
      { timeZoneName: "short" },
      { timeZoneName: "long" },
    ]) {
      assert.strictEqual(
        dtAlias.toLocaleString(opts),
        new Intl.DateTimeFormat("en-US", opts).format(jsDate)
      );
    }
    assert.deepStrictEqual(
      dtAlias.toLocaleParts(DateTime.DATETIME_FULL),
      new Intl.DateTimeFormat("en-US", DateTime.DATETIME_FULL).formatToParts(jsDate)
    );
    assert.strictEqual(
      dtAlias.toFormat("ffff"),
      new Intl.DateTimeFormat("en-US", DateTime.DATETIME_HUGE).format(jsDate)
    );
    assert.strictEqual(
      Interval.after(dtAlias, { hours: 2 }).toLocaleString(DateTime.DATETIME_FULL),
      new Intl.DateTimeFormat("en-US", DateTime.DATETIME_FULL).formatRange(jsDate, jsEnd)
    );
  }
} finally {
  if (hadTZ) {
    process.env.TZ = oldTZ;
  } else {
    if (oldResolvedTZ && oldResolvedTZ !== "Etc/Unknown") {
      process.env.TZ = oldResolvedTZ;
    }
    delete process.env.TZ;
  }
  Settings.now = oldNow;
  Settings.defaultZone = oldDefaultZone;
  Settings.defaultLocale = oldDefaultLocale;
  Settings.defaultNumberingSystem = oldDefaultNumberingSystem;
  Settings.defaultOutputCalendar = oldDefaultOutputCalendar;
  Settings.defaultWeekSettings = oldDefaultWeekSettings;
  Settings.twoDigitCutoffYear = oldTwoDigitCutoffYear;
  Settings.throwOnInvalid = oldThrowOnInvalid;
  Settings.resetCaches();
}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
  });
}

describe("SystemZone intlDTCache isolation across runtime process.env.TZ switches", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("tracks America/New_York -> Asia/Tokyo -> Pacific/Auckland -> Asia/Seoul -> America/New_York in real Node runtime without Settings.resetCaches()", () => {
        expect(() => runRealRuntimeTZScript(nowTs)).not.toThrow();
      });

      test("re-probes system TZ on process.env.TZ changes, keeps steady-state cache hits free of Intl.DateTimeFormat allocations, and skips probing for explicit timeZone", () => {
        withIsolatedEnv(nowTs, () => {
          const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");
          try {
            // Explicit timeZone / IANAZone / FixedOffsetZone never probe system TZ
            const dtUtc = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, {
              zone: "utc",
              locale: "en-US",
            });
            dtUtc.toLocaleString(DateTime.DATETIME_SHORT);
            expect(dtfSpy).toHaveBeenCalledTimes(1);
            dtUtc.toLocaleString(DateTime.DATETIME_SHORT);
            expect(dtfSpy).toHaveBeenCalledTimes(1);

            const dtIana = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, {
              zone: "Asia/Tokyo",
              locale: "en-US",
            });
            dtfSpy.mockClear();
            dtIana.toLocaleString(DateTime.DATETIME_SHORT);
            expect(dtfSpy).toHaveBeenCalledTimes(1);
            dtIana.toLocaleString(DateTime.DATETIME_SHORT);
            expect(dtfSpy).toHaveBeenCalledTimes(1);

            // SystemZone: first call probes resolvedOptions().timeZone + creates cached DTF
            dtfSpy.mockClear();
            const dtSys = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, { locale: "en-US" });
            const expectedSys = new Intl.DateTimeFormat("en-US", DateTime.DATETIME_SHORT).format(
              new Date(CROSS_MONTH_NY_TYO_TS)
            );
            dtfSpy.mockClear();

            expect(dtSys.toLocaleString(DateTime.DATETIME_SHORT)).toBe(expectedSys);
            expect(dtfSpy).toHaveBeenCalledTimes(2);

            // Steady-state cache hit: ZERO Intl.DateTimeFormat calls
            expect(dtSys.toLocaleString(DateTime.DATETIME_SHORT)).toBe(expectedSys);
            expect(dtfSpy).toHaveBeenCalledTimes(2);

            // Mutating process.env.TZ to a distinct value triggers a fresh resolvedOptions().timeZone check
            const altTZ = process.env.TZ === "Asia/Tokyo" ? "America/New_York" : "Asia/Tokyo";
            process.env.TZ = altTZ;
            expect(dtSys.toLocaleString(DateTime.DATETIME_SHORT)).toBe(expectedSys);
            expect(dtfSpy).toHaveBeenCalledTimes(3);

            // Deleting process.env.TZ triggers a fresh system TZ check without allocating a new DTF when unchanged
            delete process.env.TZ;
            expect(dtSys.toLocaleString(DateTime.DATETIME_SHORT)).toBe(expectedSys);
            expect(dtfSpy).toHaveBeenCalledTimes(4);
            expect(dtSys.toLocaleString(DateTime.DATETIME_SHORT)).toBe(expectedSys);
            expect(dtfSpy).toHaveBeenCalledTimes(4);

            // Explicit opts.timeZone on a SystemZone DateTime bypasses system TZ probing
            const expectedLA = new Intl.DateTimeFormat("en-US", {
              ...DateTime.DATETIME_SHORT,
              timeZone: "America/Los_Angeles",
            }).format(new Date(CROSS_MONTH_NY_TYO_TS));
            dtfSpy.mockClear();
            process.env.TZ = "Europe/London";
            const dtLA = dtSys.toLocaleString({
              ...DateTime.DATETIME_SHORT,
              timeZone: "America/Los_Angeles",
            });
            expect(dtLA).toBe(expectedLA);
            expect(dtfSpy).toHaveBeenCalledTimes(1);
            expect(
              dtSys.toLocaleString({
                ...DateTime.DATETIME_SHORT,
                timeZone: "America/Los_Angeles",
              })
            ).toBe(expectedLA);
            expect(dtfSpy).toHaveBeenCalledTimes(1);
          } finally {
            dtfSpy.mockRestore();
          }
        });
      });

      test("detects July-only toTimeString() changes (e.g. Europe/London <-> Europe/Dublin) when TZ is unset and avoids fallback key collisions for Etc/Unknown", () => {
        withIsolatedEnv(nowTs, () => {
          const origResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
          const origGetOffset = Date.prototype.getTimezoneOffset;
          const origToTimeString = Date.prototype.toTimeString;

          // Case 1: Unset TZ with identical Jan/Jul offsets and identical Jan toTimeString(),
          // differing ONLY in Jul toTimeString() (Europe/London vs Europe/Dublin).
          delete process.env.TZ;
          let simulatedResolvedTZ = "Europe/London";
          let simulatedJulName = "British Summer Time";

          const offsetSpy = jest
            .spyOn(Date.prototype, "getTimezoneOffset")
            .mockImplementation(function () {
              return this.getUTCMonth() === 6 ? -60 : 0;
            });
          const timeStrSpy = jest
            .spyOn(Date.prototype, "toTimeString")
            .mockImplementation(function () {
              return this.getUTCMonth() === 6
                ? `01:00:00 GMT+0100 (${simulatedJulName})`
                : "00:00:00 GMT+0000 (Greenwich Mean Time)";
            });
          const resolvedSpy = jest
            .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
            .mockImplementation(function () {
              return { ...origResolvedOptions.call(this), timeZone: simulatedResolvedTZ };
            });
          const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");

          try {
            Settings.resetCaches();
            const dt = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, { locale: "en-US" });
            dtfSpy.mockClear();

            // Initial call in Europe/London: 1 probe + 1 DTF creation = 2
            dt.toLocaleString(DateTime.DATETIME_SHORT);
            expect(dtfSpy).toHaveBeenCalledTimes(2);
            // Steady-state hit: 0 new calls
            dt.toLocaleString(DateTime.DATETIME_SHORT);
            expect(dtfSpy).toHaveBeenCalledTimes(2);

            // Switch OS timezone to Europe/Dublin (only July toTimeString changes!)
            simulatedResolvedTZ = "Europe/Dublin";
            simulatedJulName = "Irish Standard Time";
            dt.toLocaleString(DateTime.DATETIME_SHORT);
            // Must detect change, re-probe (3), and allocate a distinct DTF for Europe/Dublin (4)
            expect(dtfSpy).toHaveBeenCalledTimes(4);

            // Case 2: Fallback key isolation when resolved === "Etc/Unknown" or undefined
            for (const fallbackResolved of ["Etc/Unknown", undefined]) {
              Settings.resetCaches();
              simulatedResolvedTZ = fallbackResolved;
              let simulatedJanName = "Japan Standard Time";
              timeStrSpy.mockImplementation(function () {
                return this.getUTCMonth() === 6
                  ? `09:00:00 GMT+0900 (${simulatedJanName})`
                  : `09:00:00 GMT+0900 (${simulatedJanName})`;
              });
              offsetSpy.mockImplementation(() => -540);
              delete process.env.TZ;
              const dtFallback = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, { locale: "en-US" });
              dtfSpy.mockClear();

              // 2a. Unset TZ: changing toTimeString() must produce a distinct fallback key
              dtFallback.toLocaleString(DateTime.DATETIME_SHORT);
              expect(dtfSpy).toHaveBeenCalledTimes(2);
              simulatedJanName = "Korean Standard Time";
              dtFallback.toLocaleString(DateTime.DATETIME_SHORT);
              // Re-probe (3) + new DTF due to distinct fallback key (4)
              expect(dtfSpy).toHaveBeenCalledTimes(4);

              // 2b. TZ="" vs delete process.env.TZ with identical offsets must NOT collide
              Settings.resetCaches();
              offsetSpy.mockImplementation(() => 0);
              process.env.TZ = "";
              const dtZero = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, { locale: "en-US" });
              dtfSpy.mockClear();
              dtZero.toLocaleString(DateTime.DATETIME_SHORT);
              expect(dtfSpy).toHaveBeenCalledTimes(2);

              delete process.env.TZ;
              dtZero.toLocaleString(DateTime.DATETIME_SHORT);
              // Re-probe (3) + new DTF because envTZ null !== "" (4)
              expect(dtfSpy).toHaveBeenCalledTimes(4);
            }
          } finally {
            dtfSpy.mockRestore();
            resolvedSpy.mockRestore();
            timeStrSpy.mockRestore();
            offsetSpy.mockRestore();
            expect(Date.prototype.getTimezoneOffset).toBe(origGetOffset);
            expect(Date.prototype.toTimeString).toBe(origToTimeString);
          }
        });
      });

      test("handles Etc/Unknown or missing resolvedOptions().timeZone without throwing RangeError", () => {
        withIsolatedEnv(nowTs, () => {
          const origResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
          for (const mockTZ of ["Etc/Unknown", undefined]) {
            Settings.resetCaches();
            const spy = jest
              .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
              .mockImplementation(function () {
                return { ...origResolvedOptions.call(this), timeZone: mockTZ };
              });
            try {
              const dt = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, { locale: "en-US" });
              expect(() => dt.toLocaleString(DateTime.DATETIME_SHORT)).not.toThrow();
              expect(() => dt.toLocaleParts()).not.toThrow();
              expect(() => dt.toFormat("f")).not.toThrow();
              expect(() =>
                Interval.after(dt, { hours: 2 }).toLocaleString(DateTime.DATETIME_SHORT)
              ).not.toThrow();
            } finally {
              spy.mockRestore();
            }
          }
        });
      });

      test("remains stable at and past the 500-entry intlDTCache cap and resets cleanly via Settings.resetCaches()", () => {
        withIsolatedEnv(nowTs, () => {
          const dt = DateTime.fromMillis(CROSS_MONTH_NY_TYO_TS, { locale: "en-US" });
          const supportedZones =
            typeof Intl.supportedValuesOf === "function"
              ? Intl.supportedValuesOf("timeZone")
              : ["UTC", "America/New_York", "Asia/Tokyo", "Europe/London", "Pacific/Auckland"];

          // Fill intlDTCache to EXACTLY 500 entries, starting with a known probe entry
          const probeOpts = { year: "numeric", month: "short", timeZone: "UTC" };
          const expectedProbe = dt.toLocaleString(probeOpts);
          let count = 1;
          for (const tz of supportedZones) {
            for (const hour of ["numeric", "2-digit"]) {
              if (count >= 500) break;
              const out = dt.toLocaleString({ year: "numeric", hour, timeZone: tz });
              expect(typeof out).toBe("string");
              count++;
            }
            if (count >= 500) break;
          }
          expect(count).toBe(500);

          // At exact cap (500), an invalid timeZone throwing RangeError must NOT clear existing entries
          expect(() => dt.toLocaleString({ timeZone: "Invalid/Not_A_Zone" })).toThrow(RangeError);
          const capSpy = jest.spyOn(Intl, "DateTimeFormat");
          try {
            expect(dt.toLocaleString(probeOpts)).toBe(expectedProbe);
            expect(capSpy).toHaveBeenCalledTimes(0);

            // Adding entry #501 clears the 500-entry cache and caches the new entry cleanly
            expect(
              typeof dt.toLocaleString({ year: "numeric", second: "2-digit", timeZone: "UTC" })
            ).toBe("string");
            expect(capSpy).toHaveBeenCalledTimes(1);
            // Re-querying probeOpts now allocates because eviction occurred on entry #501
            expect(dt.toLocaleString(probeOpts)).toBe(expectedProbe);
            expect(capSpy).toHaveBeenCalledTimes(2);
          } finally {
            capSpy.mockRestore();
          }

          // Resetting caches clears both intlDTCache and cached system TZ state
          Settings.resetCaches();
          const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");
          try {
            dt.toLocaleString(DateTime.DATETIME_SHORT);
            expect(dtfSpy).toHaveBeenCalledTimes(2);
          } finally {
            dtfSpy.mockRestore();
          }
        });
      });
    });
  }
});
