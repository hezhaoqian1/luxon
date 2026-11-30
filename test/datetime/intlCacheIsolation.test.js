/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Duration, Settings } from "../../src/luxon";

const TS_WINTER = Date.UTC(2024, 0, 15, 12, 0, 0);
const TS_SUMMER = Date.UTC(2024, 6, 15, 12, 0, 0);

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function withIsolatedEnv(fn) {
  const hadTZ = Object.prototype.hasOwnProperty.call(process.env, "TZ");
  const oldTZ = process.env.TZ;
  const oldResolvedTZ = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const oldNow = Settings.now;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
  const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
  const oldThrowOnInvalid = Settings.throwOnInvalid;
  try {
    Settings.defaultZone = "system";
    Settings.defaultLocale = null;
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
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
    Settings.throwOnInvalid = oldThrowOnInvalid;
    Settings.resetCaches();
  }
}

// Jest isolates process.env behind an in-memory Proxy, so mutating process.env.TZ
// inside a Jest VM does not invoke Node/ICU tzset(). Run a real Node ESM child
// process to exercise authentic runtime TZ=UTC vs Etc/GMT / Etc/GMT+0 / Greenwich
// switches without calling Settings.resetCaches().
function runRealRuntimeUtcAliasScript() {
  const script = `
import assert from "assert";
const { DateTime, Interval, Settings } = await import(${JSON.stringify(LUXON_ENTRY_URL)});

const TIMESTAMPS = [${TS_WINTER}, ${TS_SUMMER}];
const hadTZ = Object.prototype.hasOwnProperty.call(process.env, "TZ");
const oldTZ = process.env.TZ;
const oldResolvedTZ = new Intl.DateTimeFormat().resolvedOptions().timeZone;

try {
  Settings.defaultZone = "system";
  Settings.defaultLocale = null;
  Settings.defaultNumberingSystem = null;
  Settings.defaultOutputCalendar = null;
  Settings.throwOnInvalid = false;
  Settings.resetCaches();

  // Confirm non-vacuous distinction between UTC and Etc/GMT in this Node/ICU runtime
  process.env.TZ = "UTC";
  const resolvedUtc = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const utcLongSample = new Intl.DateTimeFormat("en-US", { timeZoneName: "long" }).format(
    new Date(TIMESTAMPS[0])
  );
  process.env.TZ = "Etc/GMT";
  const resolvedEtcGmt = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const etcGmtLongSample = new Intl.DateTimeFormat("en-US", { timeZoneName: "long" }).format(
    new Date(TIMESTAMPS[0])
  );
  assert.strictEqual(resolvedUtc, "UTC");
  assert.strictEqual(resolvedEtcGmt, "UTC");
  assert.notStrictEqual(utcLongSample, etcGmtLongSample);

  Settings.resetCaches();
  const seenDtfByZone = new Map();
  const tzSequence = ["UTC", "Etc/GMT", "UTC", "Etc/GMT+0", "Etc/UTC", "Greenwich", "UTC"];

  for (const tz of tzSequence) {
    process.env.TZ = tz;
    for (const ts of TIMESTAMPS) {
      const jsDate = new Date(ts);
      const jsEnd = new Date(ts + 2 * 3600 * 1000);
      const dt = DateTime.fromMillis(ts, { locale: "en-US" });

      for (const opts of [
        DateTime.DATETIME_FULL,
        { dateStyle: "full", timeStyle: "full" },
        { timeZoneName: "short" },
        { timeZoneName: "long" },
      ]) {
        assert.strictEqual(
          dt.toLocaleString(opts),
          new Intl.DateTimeFormat("en-US", opts).format(jsDate)
        );
      }

      assert.deepStrictEqual(
        dt.toLocaleParts(DateTime.DATETIME_FULL),
        new Intl.DateTimeFormat("en-US", DateTime.DATETIME_FULL).formatToParts(jsDate)
      );
      assert.strictEqual(
        dt.toFormat("ffff"),
        new Intl.DateTimeFormat("en-US", DateTime.DATETIME_HUGE).format(jsDate)
      );
      assert.strictEqual(
        Interval.after(dt, { hours: 2 }).toLocaleString(DateTime.DATETIME_FULL),
        new Intl.DateTimeFormat("en-US", DateTime.DATETIME_FULL).formatRange(jsDate, jsEnd)
      );

      // Verify steady-state cache hit within the same TZ
      const dtf1 = dt.loc.dtFormatter(dt, { timeZoneName: "long" }).dtf;
      const dtf2 = dt.loc.dtFormatter(dt, { timeZoneName: "long" }).dtf;
      assert.strictEqual(dtf1, dtf2);

      if (ts === TIMESTAMPS[0]) {
        if (seenDtfByZone.has(tz)) {
          assert.strictEqual(dtf1, seenDtfByZone.get(tz));
        } else {
          seenDtfByZone.set(tz, dtf1);
        }
      }
    }
  }

  // UTC vs Etc/GMT / Etc/GMT+0 / Greenwich must use distinct cached formatters
  assert.notStrictEqual(seenDtfByZone.get("UTC"), seenDtfByZone.get("Etc/GMT"));
  assert.notStrictEqual(seenDtfByZone.get("UTC"), seenDtfByZone.get("Etc/GMT+0"));
  assert.notStrictEqual(seenDtfByZone.get("UTC"), seenDtfByZone.get("Greenwich"));
} finally {
  if (hadTZ) {
    process.env.TZ = oldTZ;
  } else {
    if (oldResolvedTZ && oldResolvedTZ !== "Etc/Unknown") {
      process.env.TZ = oldResolvedTZ;
    }
    delete process.env.TZ;
  }
  Settings.resetCaches();
}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
  });
}

describe("Intl formatter cache bounds and UTC/Etc/GMT alias isolation", () => {
  test("caps intlNumCache at 500 entries, preserves cached entries on construction errors at cap, and evicts cleanly on entry #501", () => {
    withIsolatedEnv(() => {
      const dtEn = DateTime.fromMillis(TS_WINTER, { zone: "UTC", locale: "en-US" });
      const probeOpts = {
        useGrouping: false,
        minimumIntegerDigits: 3,
        maximumFractionDigits: 0,
      };

      expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");

      // Fill intlNumCache to exactly 500 distinct valid entries
      let count = 1;
      for (const useGrouping of [false, true]) {
        for (let minInt = 1; minInt <= 21 && count < 500; minInt++) {
          for (let maxFrac = 0; maxFrac <= 20 && count < 500; maxFrac++) {
            if (!useGrouping && minInt === 3 && maxFrac === 0) continue;
            const out = dtEn.loc
              .numberFormatter({
                useGrouping,
                minimumIntegerDigits: minInt,
                maximumFractionDigits: maxFrac,
              })
              .format(7.5);
            expect(typeof out).toBe("string");
            count++;
          }
        }
      }
      expect(count).toBe(500);

      // A failing Intl.NumberFormat construction at the exact 500 cap must NOT clear cached entries
      expect(() => dtEn.loc.numberFormatter({ style: "bogus" })).toThrow(RangeError);

      const nfSpy = jest.spyOn(Intl, "NumberFormat");
      try {
        expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");
        expect(nfSpy).toHaveBeenCalledTimes(0);

        // Adding entry #501 clears the 500-entry cache and caches the new formatter cleanly
        const entry501Opts = {
          useGrouping: true,
          minimumIntegerDigits: 21,
          maximumFractionDigits: 20,
        };
        expect(typeof dtEn.loc.numberFormatter(entry501Opts).format(1234.5)).toBe("string");
        expect(nfSpy).toHaveBeenCalledTimes(1);

        // Entry #501 is now cached (steady-state hit)
        expect(typeof dtEn.loc.numberFormatter(entry501Opts).format(1234.5)).toBe("string");
        expect(nfSpy).toHaveBeenCalledTimes(1);

        // Re-querying probeOpts allocates fresh because eviction occurred at entry #501
        expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");
        expect(nfSpy).toHaveBeenCalledTimes(2);
        expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");
        expect(nfSpy).toHaveBeenCalledTimes(2);

        // Settings.resetCaches() clears intlNumCache cleanly
        Settings.resetCaches();
        expect(dtEn.loc.numberFormatter(probeOpts).format(7)).toBe("007");
        expect(nfSpy).toHaveBeenCalledTimes(3);
      } finally {
        nfSpy.mockRestore();
      }

      // Duration#toHuman formatting continues working cleanly after eviction and reset
      const dur = Duration.fromObject({ hours: 2, minutes: 30 }, { locale: "en-US" });
      expect(dur.toHuman({ unitDisplay: "short" })).toContain("2");
      expect(dur.toHuman({ unitDisplay: "short" })).toContain("30");
    });
  });

  test("preserves steady-state cache hits for normal Intl formatter options", () => {
    withIsolatedEnv(() => {
      const dtUtc = DateTime.fromMillis(TS_WINTER, { zone: "UTC", locale: "en-US" });
      const dtFr = DateTime.fromMillis(TS_WINTER, { zone: "UTC", locale: "fr-FR" });
      const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");
      const nfSpy = jest.spyOn(Intl, "NumberFormat");
      try {
        dtUtc.toLocaleString({ year: "numeric", month: "short", timeZone: "UTC" });
        dtUtc.toLocaleString({ year: "numeric", month: "short", timeZone: "UTC" });
        expect(dtfSpy).toHaveBeenCalledTimes(1);

        dtUtc.loc.numberFormatter({ useGrouping: false, minimumIntegerDigits: 4 });
        dtUtc.loc.numberFormatter({ useGrouping: false, minimumIntegerDigits: 4 });
        expect(nfSpy).toHaveBeenCalledTimes(1);

        const lf1 = dtUtc.loc.listFormatter({ style: "long", type: "conjunction" });
        const lf2 = dtUtc.loc.listFormatter({ style: "long", type: "conjunction" });
        expect(lf1).toBe(lf2);

        const rtf1 = dtFr.loc.relFormatter({ style: "short", numeric: "always" }).rtf;
        const rtf2 = dtFr.loc.relFormatter({ style: "short", numeric: "always" }).rtf;
        expect(rtf1).toBe(rtf2);
      } finally {
        dtfSpy.mockRestore();
        nfSpy.mockRestore();
      }
    });
  });

  test("separates intlDTCache across runtime TZ=UTC vs Etc/GMT, Etc/GMT+0, Etc/UTC, and Greenwich switches without Settings.resetCaches()", () => {
    expect(() => runRealRuntimeUtcAliasScript()).not.toThrow();
  });

  test("separates intlDTCache keys in-process when toTimeString() distinguishes UTC vs Etc/GMT under resolvedOptions().timeZone === UTC", () => {
    withIsolatedEnv(() => {
      const origResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
      let simulatedTimeString = "00:00:00 GMT+0000 (Coordinated Universal Time)";

      const offsetSpy = jest.spyOn(Date.prototype, "getTimezoneOffset").mockImplementation(() => 0);
      const timeStrSpy = jest
        .spyOn(Date.prototype, "toTimeString")
        .mockImplementation(() => simulatedTimeString);
      const resolvedSpy = jest
        .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
        .mockImplementation(function () {
          return { ...origResolvedOptions.call(this), timeZone: "UTC" };
        });
      const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");

      try {
        Settings.resetCaches();
        const dt = DateTime.fromMillis(TS_WINTER, { locale: "en-US" });
        process.env.TZ = "UTC";
        dtfSpy.mockClear();
        timeStrSpy.mockClear();

        // First UTC call: 1 system TZ probe + 1 DTF allocation = 2; 2 toTimeString() calls on miss
        dt.toLocaleString({ timeZoneName: "long" });
        expect(dtfSpy).toHaveBeenCalledTimes(2);
        expect(timeStrSpy).toHaveBeenCalledTimes(2);
        // Steady-state hit: 0 new DTF allocations and 0 steady-state toTimeString() calls when TZ is set
        dt.toLocaleString({ timeZoneName: "long" });
        expect(dtfSpy).toHaveBeenCalledTimes(2);
        expect(timeStrSpy).toHaveBeenCalledTimes(2);

        // Switch to Etc/GMT: resolvedOptions().timeZone is still "UTC", only toTimeString() differs
        process.env.TZ = "Etc/GMT";
        simulatedTimeString = "00:00:00 GMT+0000 (Greenwich Mean Time)";
        dt.toLocaleString({ timeZoneName: "long" });
        // Must re-probe (3) and allocate a distinct cached DTF (4)
        expect(dtfSpy).toHaveBeenCalledTimes(4);
        // Steady-state hit in Etc/GMT: 0 new allocations
        dt.toLocaleString({ timeZoneName: "long" });
        expect(dtfSpy).toHaveBeenCalledTimes(4);

        // Switch back to UTC: re-probes (5) and reuses the previously cached UTC DTF (still 5)
        process.env.TZ = "UTC";
        simulatedTimeString = "00:00:00 GMT+0000 (Coordinated Universal Time)";
        dt.toLocaleString({ timeZoneName: "long" });
        expect(dtfSpy).toHaveBeenCalledTimes(5);
      } finally {
        dtfSpy.mockRestore();
        resolvedSpy.mockRestore();
        timeStrSpy.mockRestore();
        offsetSpy.mockRestore();
      }
    });
  });
});
