/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, IANAZone, Settings, Zone } from "../../src/luxon";

const DAY_MS = 86400000;
const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

describe("DateTime#isInDST multi-year continuous DST domes", () => {
  test("returns true throughout Southern Hemisphere and historical multi-year continuous DST domes across cold, warm-forward, and warm-reverse cache orders", () => {
    const cases = [
      [
        "America/Santiago",
        Date.UTC(2014, 8, 7, 4, 0, 0),
        Date.UTC(2016, 4, 15, 3, 0, 0),
        [
          ["2014-08-15T12:00:00", false],
          ["2014-10-15T12:00:00", true],
          ["2015-01-15T12:00:00", true],
          ["2015-07-15T12:00:00", true],
          ["2016-01-15T12:00:00", true],
          ["2016-05-01T12:00:00", true],
          ["2016-06-15T12:00:00", false],
        ],
      ],
      [
        "America/Coyhaique",
        Date.UTC(2014, 8, 7, 4, 0, 0),
        Date.UTC(2016, 4, 15, 3, 0, 0),
        [
          ["2014-08-15T12:00:00", false],
          ["2015-01-15T12:00:00", true],
          ["2015-07-15T12:00:00", true],
          ["2016-01-15T12:00:00", true],
          ["2016-06-15T12:00:00", false],
        ],
      ],
      [
        "America/Punta_Arenas",
        Date.UTC(2014, 8, 7, 4, 0, 0),
        Date.UTC(2016, 4, 15, 3, 0, 0),
        [
          ["2014-08-15T12:00:00", false],
          ["2015-01-15T12:00:00", true],
          ["2015-07-15T12:00:00", true],
          ["2016-01-15T12:00:00", true],
          ["2016-06-15T12:00:00", false],
        ],
      ],
      [
        "Antarctica/Palmer",
        Date.UTC(2014, 8, 7, 4, 0, 0),
        Date.UTC(2016, 4, 15, 3, 0, 0),
        [
          ["2014-08-15T12:00:00", false],
          ["2015-01-15T12:00:00", true],
          ["2015-07-15T12:00:00", true],
          ["2016-01-15T12:00:00", true],
          ["2016-06-15T12:00:00", false],
        ],
      ],
      [
        "Pacific/Easter",
        Date.UTC(2014, 8, 7, 4, 0, 0),
        Date.UTC(2016, 4, 15, 3, 0, 0),
        [
          ["2014-08-15T12:00:00", false],
          ["2015-01-15T12:00:00", true],
          ["2015-07-15T12:00:00", true],
          ["2016-01-15T12:00:00", true],
          ["2016-06-15T12:00:00", false],
        ],
      ],
      [
        "Antarctica/Macquarie",
        Date.UTC(2009, 9, 3, 16, 0, 0),
        Date.UTC(2011, 3, 2, 16, 0, 0),
        [
          ["2009-08-15T12:00:00", false],
          ["2009-12-15T12:00:00", true],
          ["2010-07-15T12:00:00", true],
          ["2011-01-15T12:00:00", true],
          ["2011-06-15T12:00:00", false],
        ],
      ],
      [
        "America/Havana",
        Date.UTC(2004, 2, 28, 5, 0, 0),
        Date.UTC(2006, 9, 29, 5, 0, 0),
        [
          ["2004-02-15T12:00:00", false],
          ["2004-05-15T12:00:00", true],
          ["2005-01-15T12:00:00", true],
          ["2005-07-15T12:00:00", true], // >400d after start AND >350d before end
          ["2006-01-15T12:00:00", true],
          ["2006-09-15T12:00:00", true],
          ["2006-12-15T12:00:00", false],
        ],
      ],
      [
        "Asia/Amman",
        Date.UTC(2012, 2, 29, 22, 0, 0),
        Date.UTC(2013, 11, 19, 21, 0, 0),
        [
          ["2012-02-15T12:00:00", false],
          ["2012-07-15T12:00:00", true],
          ["2013-01-15T12:00:00", true],
          ["2013-11-15T12:00:00", true],
          ["2014-01-15T12:00:00", false],
        ],
      ],
      [
        "Asia/Tbilisi",
        Date.UTC(1996, 2, 30, 20, 0, 0),
        Date.UTC(1997, 9, 25, 19, 0, 0),
        [
          ["1996-02-15T12:00:00", false],
          ["1996-07-15T12:00:00", true],
          ["1997-01-15T12:00:00", true],
          ["1997-09-15T12:00:00", true],
          ["1997-12-15T12:00:00", false],
        ],
      ],
    ];

    for (const [zone, startTs, endTs, checks] of cases) {
      if (!IANAZone.isValidZone(zone)) continue;

      // Cold queries on every date and exact transition boundaries
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      for (const [ts, expected] of [
        [startTs - 1, false],
        [startTs, true],
        [endTs - 1, true],
        [endTs, false],
      ]) {
        Settings.resetCaches();
        expect(DateTime.fromMillis(ts, { zone }).isInDST).toBe(expected);
      }

      // Warm forward order
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      expect(DateTime.fromMillis(startTs - 1, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(startTs, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(endTs - 1, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(endTs, { zone }).isInDST).toBe(false);

      // Warm reverse order
      Settings.resetCaches();
      expect(DateTime.fromMillis(endTs, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(endTs - 1, { zone }).isInDST).toBe(true);
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      expect(DateTime.fromMillis(startTs, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(startTs - 1, { zone }).isInDST).toBe(false);
    }
  });

  test("preserves false for permanent shifts, open-ended abolition, and mid-plateau standard winters without cache poisoning", () => {
    // Permanent standard-offset shifts & open-ended permanent DST (no future fall-back)
    for (const [zone, isos] of [
      ["Europe/Moscow", ["2011-12-15T12:00:00", "2012-07-15T12:00:00", "2014-07-15T12:00:00"]],
      ["Europe/London", ["1941-01-15T12:00:00", "1969-07-15T12:00:00", "1970-07-15T12:00:00"]],
      ["America/Asuncion", ["2024-12-15T12:00:00", "2025-07-15T12:00:00"]],
      ["America/Punta_Arenas", ["2016-12-15T12:00:00", "2017-07-15T12:00:00"]],
      ["America/Vancouver", ["2026-07-15T12:00:00", "2027-07-15T12:00:00"]],
      ["America/Edmonton", ["2026-07-15T12:00:00", "2027-07-15T12:00:00"]],
    ]) {
      if (!IANAZone.isValidZone(zone)) continue;
      for (const iso of isos) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(false);
      }
    }

    // Multi-summer zero-offset plateaus with Standard winter in the middle (must NOT become true in winter)
    for (const [zone, checks] of [
      [
        "America/Resolute",
        [
          ["2000-07-15T12:00:00", true],
          ["2000-11-15T12:00:00", false],
          ["2001-01-15T12:00:00", false],
          ["2001-07-15T12:00:00", true],
        ],
      ],
      [
        "America/Rankin_Inlet",
        [
          ["2000-07-15T12:00:00", true],
          ["2000-11-15T12:00:00", false],
          ["2001-01-15T12:00:00", false],
          ["2001-07-15T12:00:00", true],
        ],
      ],
      [
        "Asia/Famagusta",
        [
          ["2016-07-15T12:00:00", true],
          ["2016-12-15T12:00:00", false],
          ["2017-07-15T12:00:00", false],
        ],
      ],
    ]) {
      if (!IANAZone.isValidZone(zone)) continue;
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
    }
  });

  test("handles custom Zone subclasses safely and works under SystemZone TZ=America/Santiago", () => {
    const baseT = Date.UTC(2020, 0, 1, 0, 0, 0);

    class CustomMultiYearZone extends Zone {
      constructor(nameFn) {
        super();
        this._nameFn = nameFn;
      }
      get type() {
        return "custom-multiyear";
      }
      get name() {
        return "Custom/MultiYear";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      formatOffset() {
        return "+00:00";
      }
      offset(ts) {
        return ts >= baseT && ts < baseT + 600 * DAY_MS ? 60 : 0;
      }
      offsetName(ts) {
        return this._nameFn(ts);
      }
      equals(other) {
        return other === this;
      }
    }

    const continuousDstZone = new CustomMultiYearZone(() => "Custom Daylight Time");
    expect(DateTime.fromMillis(baseT - 1, { zone: continuousDstZone }).isInDST).toBe(false);
    expect(DateTime.fromMillis(baseT, { zone: continuousDstZone }).isInDST).toBe(true);
    expect(DateTime.fromMillis(baseT + 300 * DAY_MS, { zone: continuousDstZone }).isInDST).toBe(
      true
    );
    expect(DateTime.fromMillis(baseT + 600 * DAY_MS - 1, { zone: continuousDstZone }).isInDST).toBe(
      true
    );
    expect(DateTime.fromMillis(baseT + 600 * DAY_MS, { zone: continuousDstZone }).isInDST).toBe(
      false
    );

    const standardZone = new CustomMultiYearZone(() => "Custom Standard Time");
    expect(DateTime.fromMillis(baseT + 300 * DAY_MS, { zone: standardZone }).isInDST).toBe(false);

    const splitMiddleZone = new CustomMultiYearZone((ts) =>
      ts >= baseT + 200 * DAY_MS && ts < baseT + 400 * DAY_MS
        ? "Custom Standard Time"
        : "Custom Daylight Time"
    );
    expect(DateTime.fromMillis(baseT + 300 * DAY_MS, { zone: splitMiddleZone }).isInDST).toBe(
      false
    );

    // 900d dome with interior Standard gap [290d, 390d) queried at Daylight points outside
    // both 270d abolition and 350d fall-ending windows exercises the 90-day interior sampling loop
    class CustomSpanMultiYearZone extends CustomMultiYearZone {
      constructor(spanMs, nameFn) {
        super(nameFn);
        this._spanMs = spanMs;
      }
      offset(ts) {
        return ts >= baseT && ts < baseT + this._spanMs ? 60 : 0;
      }
    }

    const interiorGap900d = new CustomSpanMultiYearZone(900 * DAY_MS, (ts) =>
      ts >= baseT + 290 * DAY_MS && ts < baseT + 390 * DAY_MS
        ? "Custom Standard Time"
        : "Custom Daylight Time"
    );
    expect(DateTime.fromMillis(baseT + 50 * DAY_MS, { zone: interiorGap900d }).isInDST).toBe(false);
    expect(DateTime.fromMillis(baseT + 500 * DAY_MS, { zone: interiorGap900d }).isInDST).toBe(
      false
    );

    // Exact DST_MULTIYEAR_SPAN_MS (1200d) boundary must be uniform across the entire dome
    const exact1200d = new CustomSpanMultiYearZone(1200 * DAY_MS, () => "Custom Daylight Time");
    for (const offsetMs of [0, 850 * DAY_MS - 1, 850 * DAY_MS, 1100 * DAY_MS]) {
      expect(DateTime.fromMillis(baseT + offsetMs, { zone: exact1200d }).isInDST).toBe(false);
    }

    const below1200d = new CustomSpanMultiYearZone(1200 * DAY_MS - 1, () => "Custom Daylight Time");
    for (const offsetMs of [0, 850 * DAY_MS - 1, 850 * DAY_MS, 1100 * DAY_MS]) {
      expect(DateTime.fromMillis(baseT + offsetMs, { zone: below1200d }).isInDST).toBe(true);
    }

    // Abstract Zone omitting offsetName() must not throw on a 600-day dome
    class AbstractMultiYearZone extends Zone {
      get type() {
        return "custom-abstract-multiyear";
      }
      get name() {
        return "Custom/AbstractMultiYear";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      formatOffset() {
        return "+00:00";
      }
      offset(ts) {
        return ts >= baseT && ts < baseT + 600 * DAY_MS ? 60 : 0;
      }
      equals(other) {
        return other === this;
      }
    }
    const abstractZone = new AbstractMultiYearZone();
    expect(
      () => DateTime.fromMillis(baseT + 300 * DAY_MS, { zone: abstractZone }).isInDST
    ).not.toThrow();
    expect(DateTime.fromMillis(baseT + 300 * DAY_MS, { zone: abstractZone }).isInDST).toBe(false);

    // SystemZone subprocess under TZ=America/Santiago during 2014-2016 continuous DST
    const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
assert.strictEqual(DateTime.fromISO("2014-08-15T12:00:00", { zone: "system" }).isInDST, false);
assert.strictEqual(DateTime.fromISO("2015-01-15T12:00:00", { zone: "system" }).isInDST, true);
assert.strictEqual(DateTime.fromISO("2015-07-15T12:00:00", { zone: "system" }).isInDST, true);
assert.strictEqual(DateTime.fromISO("2016-01-15T12:00:00", { zone: "system" }).isInDST, true);
assert.strictEqual(DateTime.fromISO("2016-06-15T12:00:00", { zone: "system" }).isInDST, false);
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "America/Santiago" },
    });
  });
});
