/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Settings, SystemZone, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, Interval, Settings, SystemZone, Zone } = await import(${JSON.stringify(
    LUXON_ENTRY_URL
  )});
${body}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("DateTime zone serialization after live process.env.TZ switches", () => {
  test("preserves snapshot zone consistency and round-trips across Southern/Northern Hemisphere DST days", () => {
    runTzSubprocess(`
// Australia/Sydney fall-back fold (2026-04-05 02:30 +11:00 vs +10:00)
const tsFold1 = Date.UTC(2026, 3, 4, 15, 30, 0);
const tsFold2 = Date.UTC(2026, 3, 4, 16, 30, 0);
process.env.TZ = "Australia/Sydney";
const dtFold1 = DateTime.fromMillis(tsFold1, { zone: "system", locale: "en-US" });
const dtFold2 = DateTime.fromMillis(tsFold2, { zone: "system", locale: "en-US" });
const ivFold = Interval.fromDateTimes(dtFold1, dtFold2);

assert.strictEqual(dtFold1.toISO({ extendedZone: true }), "2026-04-05T02:30:00.000+11:00[Australia/Sydney]");
assert.strictEqual(dtFold1.toISOTime({ extendedZone: true }), "02:30:00.000+11:00[Australia/Sydney]");
assert.strictEqual(dtFold1.toSQL({ includeZone: true }), "2026-04-05 02:30:00.000 Australia/Sydney");
assert.strictEqual(dtFold1.toSQLTime({ includeZone: true }), "02:30:00.000 Australia/Sydney");
assert.strictEqual(dtFold1.toFormat("z"), "Australia/Sydney");

process.env.TZ = "America/New_York";
// Previously emitted +11:00[America/New_York] and "2026-04-05 02:30:00.000 America/New_York" (+15h corruption)
const iso1 = dtFold1.toISO({ extendedZone: true });
assert.strictEqual(iso1, "2026-04-05T02:30:00.000+11:00[Etc/GMT-11]");
assert.strictEqual(DateTime.fromISO(iso1, { setZone: true }).toMillis(), tsFold1);
assert.strictEqual(
  DateTime.fromISO(dtFold1.toISO({ includeOffset: false, extendedZone: true }), { setZone: true }).toMillis(),
  tsFold1
);
assert.strictEqual(dtFold1.toISO({ format: "basic", extendedZone: true }), "20260405T023000.000+1100[Etc/GMT-11]");
assert.strictEqual(dtFold1.toISOTime({ extendedZone: true }), "02:30:00.000+11:00[Etc/GMT-11]");
if (typeof Temporal !== "undefined") {
  assert.strictEqual(Temporal.ZonedDateTime.from(iso1).epochMilliseconds, tsFold1);
}

const sql1 = dtFold1.toSQL({ includeZone: true });
assert.strictEqual(sql1, "2026-04-05 02:30:00.000 UTC+11");
assert.strictEqual(DateTime.fromSQL(sql1, { setZone: true }).toMillis(), tsFold1);
assert.strictEqual(dtFold1.toSQLTime({ includeZone: true }), "02:30:00.000 UTC+11");

assert.strictEqual(dtFold1.toFormat("z"), "UTC+11");
assert.strictEqual(
  DateTime.fromFormat(
    dtFold1.toFormat("yyyy-MM-dd HH:mm:ss.SSS z"),
    "yyyy-MM-dd HH:mm:ss.SSS z",
    { setZone: true }
  ).toMillis(),
  tsFold1
);

const ivIso = ivFold.toISO({ extendedZone: true });
assert.strictEqual(
  ivIso,
  "2026-04-05T02:30:00.000+11:00[Etc/GMT-11]/2026-04-05T02:30:00.000+10:00[Etc/GMT-10]"
);
const ivRt = Interval.fromISO(ivIso, { setZone: true });
assert.strictEqual(ivRt.isValid, true);
assert.strictEqual(ivRt.start.toMillis(), tsFold1);
assert.strictEqual(ivRt.end.toMillis(), tsFold2);
assert.strictEqual(
  ivFold.toISOTime({ extendedZone: true }),
  "02:30:00.000+11:00[Etc/GMT-11]/02:30:00.000+10:00[Etc/GMT-10]"
);

// Switching back to Australia/Sydney restores the IANA zone name for both fold sides
process.env.TZ = "Australia/Sydney";
assert.strictEqual(dtFold1.toISO({ extendedZone: true }), "2026-04-05T02:30:00.000+11:00[Australia/Sydney]");
assert.strictEqual(dtFold2.toISO({ extendedZone: true }), "2026-04-05T02:30:00.000+10:00[Australia/Sydney]");
assert.strictEqual(dtFold1.toSQL({ includeZone: true }), "2026-04-05 02:30:00.000 Australia/Sydney");
assert.strictEqual(dtFold1.toFormat("z"), "Australia/Sydney");
`);
  });

  test("handles UTC, negative offsets, non-whole-hour zones, dateline +14:00, and pre-1973 sub-minute LMT", () => {
    runTzSubprocess(`
// UTC (offset 0) -> Australia/Sydney
const tsApr = Date.UTC(2026, 3, 4, 15, 30, 0);
process.env.TZ = "UTC";
const dtUtc = DateTime.fromMillis(tsApr, { zone: "system" });

// America/Santiago (-03:00 on 2026-04-04 fold 1)
const tsScl = Date.UTC(2026, 3, 5, 2, 30, 0);
process.env.TZ = "America/Santiago";
const dtScl = DateTime.fromMillis(tsScl, { zone: "system" });

// Australia/Lord_Howe (+10:30 after 30m fall-back)
const tsLh = Date.UTC(2026, 3, 4, 15, 15, 0);
process.env.TZ = "Australia/Lord_Howe";
const dtLh = DateTime.fromMillis(tsLh, { zone: "system" });

// Pacific/Chatham (+12:45 after fall-back)
const tsCh = Date.UTC(2026, 3, 4, 14, 15, 0);
process.env.TZ = "Pacific/Chatham";
const dtCh = DateTime.fromMillis(tsCh, { zone: "system" });

// Pacific/Apia (+14:00 after 2011 dateline skip)
const tsApia = Date.UTC(2011, 11, 30, 10, 30, 0);
process.env.TZ = "Pacific/Apia";
const dtApia = DateTime.fromMillis(tsApia, { zone: "system" });

// Pre-1973 sub-minute LMT: Europe/Paris (+00:09:21) and Africa/Monrovia (-00:44:30)
const tsParis = Date.UTC(1900, 0, 1, 0, 0, 0);
process.env.TZ = "Europe/Paris";
const dtParis = DateTime.fromMillis(tsParis, { zone: "system" });

const tsMonrovia = Date.UTC(1970, 0, 1, 0, 0, 0);
process.env.TZ = "Africa/Monrovia";
const dtMonrovia = DateTime.fromMillis(tsMonrovia, { zone: "system" });

// Switch host to Europe/London (+01:00 in Apr 2026 & Jan 1970 BST; +00:00 in Dec 2011 & Jan 1900)
process.env.TZ = "Europe/London";

assert.strictEqual(dtUtc.toISO({ extendedZone: true }), "2026-04-04T15:30:00.000+00:00[Etc/UTC]");
assert.strictEqual(dtUtc.toSQL({ includeZone: true }), "2026-04-04 15:30:00.000 UTC");
assert.strictEqual(dtUtc.toFormat("z"), "UTC");
assert.strictEqual(DateTime.fromISO(dtUtc.toISO({ extendedZone: true }), { setZone: true }).toMillis(), tsApr);
assert.strictEqual(DateTime.fromSQL(dtUtc.toSQL({ includeZone: true }), { setZone: true }).toMillis(), tsApr);

assert.strictEqual(dtScl.toISO({ extendedZone: true }), "2026-04-04T23:30:00.000-03:00[Etc/GMT+3]");
assert.strictEqual(dtScl.toSQL({ includeZone: true }), "2026-04-04 23:30:00.000 UTC-3");
assert.strictEqual(DateTime.fromISO(dtScl.toISO({ extendedZone: true }), { setZone: true }).toMillis(), tsScl);
assert.strictEqual(DateTime.fromSQL(dtScl.toSQL({ includeZone: true }), { setZone: true }).toMillis(), tsScl);

assert.strictEqual(dtLh.toISO({ extendedZone: true }), "2026-04-05T01:45:00.000+10:30[+10:30]");
assert.strictEqual(dtLh.toSQL({ includeZone: true }), "2026-04-05 01:45:00.000 UTC+10:30");
assert.strictEqual(DateTime.fromISO(dtLh.toISO({ extendedZone: true }), { setZone: true }).toMillis(), tsLh);
assert.strictEqual(DateTime.fromSQL(dtLh.toSQL({ includeZone: true }), { setZone: true }).toMillis(), tsLh);

assert.strictEqual(dtCh.toISO({ extendedZone: true }), "2026-04-05T03:00:00.000+12:45[+12:45]");
assert.strictEqual(dtCh.toSQL({ includeZone: true }), "2026-04-05 03:00:00.000 UTC+12:45");
assert.strictEqual(DateTime.fromISO(dtCh.toISO({ extendedZone: true }), { setZone: true }).toMillis(), tsCh);
assert.strictEqual(DateTime.fromSQL(dtCh.toSQL({ includeZone: true }), { setZone: true }).toMillis(), tsCh);

assert.strictEqual(dtApia.toISO({ extendedZone: true }), "2011-12-31T00:30:00.000+14:00[Etc/GMT-14]");
assert.strictEqual(dtApia.toSQL({ includeZone: true }), "2011-12-31 00:30:00.000 UTC+14");
assert.strictEqual(DateTime.fromISO(dtApia.toISO({ extendedZone: true }), { setZone: true }).toMillis(), tsApia);
assert.strictEqual(DateTime.fromSQL(dtApia.toSQL({ includeZone: true }), { setZone: true }).toMillis(), tsApia);

// Sub-minute LMT uses RFC 9557 numeric offset annotation and matches ZZZZ/ZZZZZ narrow UTC name
const parisIso = dtParis.toISO({ extendedZone: true });
assert.strictEqual(parisIso, "1900-01-01T00:09:21.000+00:09[+00:09]");
assert.strictEqual(DateTime.fromISO(parisIso, { setZone: true }).isValid, true);
assert.strictEqual(dtParis.toSQL({ includeZone: true }), "1900-01-01 00:09:21.000 UTC+0:09");
assert.strictEqual(dtParis.toFormat("z"), "UTC+0:09");

const monroviaIso = dtMonrovia.toISO({ extendedZone: true });
assert.strictEqual(monroviaIso, "1969-12-31T23:15:30.000-00:44[-00:44]");
assert.strictEqual(DateTime.fromISO(monroviaIso, { setZone: true }).isValid, true);
assert.strictEqual(dtMonrovia.toSQL({ includeZone: true }), "1969-12-31 23:15:30.000 UTC-0:44");
assert.strictEqual(dtMonrovia.toFormat("z"), "UTC-0:44");

if (typeof Temporal !== "undefined") {
  assert.strictEqual(Temporal.ZonedDateTime.from(dtUtc.toISO({ extendedZone: true })).epochMilliseconds, tsApr);
  assert.strictEqual(Temporal.ZonedDateTime.from(dtScl.toISO({ extendedZone: true })).epochMilliseconds, tsScl);
  assert.strictEqual(Temporal.ZonedDateTime.from(dtLh.toISO({ extendedZone: true })).epochMilliseconds, tsLh);
  assert.strictEqual(Temporal.ZonedDateTime.from(dtCh.toISO({ extendedZone: true })).epochMilliseconds, tsCh);
  assert.strictEqual(Temporal.ZonedDateTime.from(dtApia.toISO({ extendedZone: true })).epochMilliseconds, tsApia);
  assert.doesNotThrow(() => Temporal.ZonedDateTime.from(parisIso));
  assert.doesNotThrow(() => Temporal.ZonedDateTime.from(monroviaIso));
}
`);
  });

  test("preserves non-ASCII locale formatting while keeping ASCII snapshot zone names in toSQL and toISO", () => {
    runTzSubprocess(`
const ts = Date.UTC(2026, 3, 4, 15, 30, 0);
process.env.TZ = "Australia/Sydney";
const dtAr = DateTime.fromMillis(ts, { zone: "system", locale: "ar-EG" });
process.env.TZ = "America/New_York";

assert.strictEqual(dtAr.toISO({ extendedZone: true }), "2026-04-05T02:30:00.000+11:00[Etc/GMT-11]");
assert.strictEqual(dtAr.toSQL({ includeZone: true }), "2026-04-05 02:30:00.000 UTC+11");
assert.strictEqual(dtAr.toFormat("z"), "UTC+11");
`);
  });

  test("preserves custom Zone subclasses and jest.spyOn on SystemZone name/ianaName getters", () => {
    class CustomSystemLikeZone extends Zone {
      get type() {
        return "system";
      }
      get name() {
        return "Custom/SystemLike";
      }
      get ianaName() {
        return "Custom/IanaLike";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      offset() {
        return 660;
      }
      offsetName() {
        return "CSL";
      }
      formatOffset() {
        return "+11:00";
      }
      equals(other) {
        return other === this;
      }
    }

    const dtCustom = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 30, 0), {
      zone: new CustomSystemLikeZone(),
    });
    expect(dtCustom.toISO({ extendedZone: true })).toBe(
      "2026-04-05T02:30:00.000+11:00[Custom/IanaLike]"
    );
    expect(dtCustom.toSQL({ includeZone: true })).toBe("2026-04-05 02:30:00.000 Custom/SystemLike");
    expect(dtCustom.toFormat("z")).toBe("Custom/SystemLike");

    class CustomSnapshotZone extends CustomSystemLikeZone {
      get type() {
        return "snapshot";
      }
      get ianaName() {
        return "Custom/Snapshot";
      }
    }

    const dtSnapshot = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 30, 0), {
      zone: new CustomSnapshotZone(),
    });
    expect(dtSnapshot.toISO({ extendedZone: true })).toBe(
      "2026-04-05T02:30:00.000+11:00[Custom/Snapshot]"
    );
    expect(dtSnapshot.toISOTime({ extendedZone: true })).toBe(
      "02:30:00.000+11:00[Custom/Snapshot]"
    );

    const dtInvalid = DateTime.invalid("bad");
    const prevThrow = Settings.throwOnInvalid;
    Settings.throwOnInvalid = true;
    try {
      expect(dtInvalid.toISO({ extendedZone: true })).toBeNull();
      expect(dtInvalid.toISOTime({ extendedZone: true })).toBeNull();
      expect(dtInvalid.toSQL({ includeZone: true })).toBeNull();
      expect(dtInvalid.toSQLTime({ includeZone: true })).toBeNull();
      expect(dtInvalid.toFormat("z")).toBe("Invalid DateTime");
    } finally {
      Settings.throwOnInvalid = prevThrow;
    }

    const dtSys = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 30, 0), { zone: "system" });
    const spy = jest.spyOn(SystemZone.prototype, "name", "get").mockReturnValue("Spied/Zone");
    try {
      expect(dtSys.toFormat("z")).toBe("Spied/Zone");
      expect(dtSys.toISO({ extendedZone: true })).toContain("[Spied/Zone]");
      expect(dtSys.toSQL({ includeZone: true })).toContain("Spied/Zone");
    } finally {
      spy.mockRestore();
    }

    runTzSubprocess(`
process.env.TZ = "Australia/Sydney";
const dt = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 30, 0), { zone: "system" });
process.env.TZ = "America/New_York";
const origDesc = Object.getOwnPropertyDescriptor(SystemZone.prototype, "name");
Object.defineProperty(SystemZone.prototype, "name", {
  configurable: true,
  get() {
    return "Patched/Zone";
  },
});
try {
  assert.strictEqual(dt.toFormat("z"), "Patched/Zone");
  assert.strictEqual(dt.toSQL({ includeZone: true }), "2026-04-05 02:30:00.000 Patched/Zone");
  assert.strictEqual(dt.toISO({ extendedZone: true }), "2026-04-05T02:30:00.000+11:00[Patched/Zone]");
} finally {
  Object.defineProperty(SystemZone.prototype, "name", origDesc);
}
assert.strictEqual(dt.toFormat("z"), "UTC+11");
assert.strictEqual(dt.toISO({ extendedZone: true }), "2026-04-05T02:30:00.000+11:00[Etc/GMT-11]");

process.env.TZ = "UTC";
const dtMax = DateTime.fromMillis(8.64e15, { zone: "system" });
const dtMin = DateTime.fromMillis(-8.64e15, { zone: "system" });
process.env.TZ = "America/New_York";
Settings.throwOnInvalid = true;
try {
  assert.strictEqual(dtMax.toISO({ extendedZone: true }), "+275760-09-13T00:00:00.000+00:00[Etc/UTC]");
  assert.strictEqual(dtMin.toISO({ extendedZone: true }), "-271821-04-20T00:00:00.000+00:00[Etc/UTC]");
  assert.strictEqual(dtMax.toSQL({ includeZone: true }), "+275760-09-13 00:00:00.000 UTC");
  assert.strictEqual(dtMin.toSQL({ includeZone: true }), "-271821-04-20 00:00:00.000 UTC");
  assert.strictEqual(dtMax.toFormat("z"), "UTC");
  assert.strictEqual(dtMin.toFormat("z"), "UTC");
} finally {
  Settings.throwOnInvalid = false;
}
`);
  });
});
