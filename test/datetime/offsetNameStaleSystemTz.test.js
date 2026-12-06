/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, SystemZone, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, SystemZone } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
${body}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("DateTime#offsetNameShort and offsetNameLong after live process.env.TZ switches", () => {
  test("matches snapshot offset and toFormat(ZZZZ/ZZZZZ) across Southern/Northern Hemisphere DST days", () => {
    runTzSubprocess(`
// Australia/Sydney fall-back fold (2026-04-05 02:30 +11:00 vs +10:00)
const tsFold1 = Date.UTC(2026, 3, 4, 15, 30, 0);
const tsFold2 = Date.UTC(2026, 3, 4, 16, 30, 0);
process.env.TZ = "Australia/Sydney";
const dtFold1 = DateTime.fromMillis(tsFold1, { zone: "system", locale: "en-US" });
const dtFold2 = DateTime.fromMillis(tsFold2, { zone: "system", locale: "en-US" });
const origShort1 = dtFold1.offsetNameShort;
const origLong1 = dtFold1.offsetNameLong;
const origShort2 = dtFold2.offsetNameShort;
const origLong2 = dtFold2.offsetNameLong;

// Switch to America/New_York (-04:00 EDT)
process.env.TZ = "America/New_York";
assert.strictEqual(dtFold1.offset, 660);
assert.strictEqual(dtFold1.offsetNameShort, "UTC+11");
assert.strictEqual(dtFold1.offsetNameLong, "UTC+11");
assert.strictEqual(dtFold1.offsetNameShort, dtFold1.toFormat("ZZZZ"));
assert.strictEqual(dtFold1.offsetNameLong, dtFold1.toFormat("ZZZZZ"));

assert.strictEqual(dtFold2.offset, 600);
assert.strictEqual(dtFold2.offsetNameShort, "UTC+10");
assert.strictEqual(dtFold2.offsetNameLong, "UTC+10");
assert.strictEqual(dtFold2.offsetNameShort, dtFold2.toFormat("ZZZZ"));
assert.strictEqual(dtFold2.offsetNameLong, dtFold2.toFormat("ZZZZZ"));

// Fresh DateTime under America/New_York reports live EDT
const dtNy = DateTime.fromMillis(tsFold1, { zone: "system", locale: "en-US" });
assert.strictEqual(dtNy.offsetNameShort, "EDT");
assert.strictEqual(dtNy.offsetNameLong, "Eastern Daylight Time");

// Switching back restores Australia/Sydney localized offset names
process.env.TZ = "Australia/Sydney";
assert.strictEqual(dtFold1.offsetNameShort, origShort1);
assert.strictEqual(dtFold1.offsetNameLong, origLong1);
assert.strictEqual(dtFold2.offsetNameShort, origShort2);
assert.strictEqual(dtFold2.offsetNameLong, origLong2);

// And dtNy is now stale in Australia/Sydney
assert.strictEqual(dtNy.offsetNameShort, "UTC-4");
assert.strictEqual(dtNy.offsetNameLong, "UTC-4");
`);
  });

  test("handles UTC, fractional offsets (Lord Howe, Chatham), Santiago, and pre-1973 sub-minute LMT", () => {
    runTzSubprocess(`
const tsApr = Date.UTC(2026, 3, 4, 15, 30, 0);
process.env.TZ = "UTC";
const dtUtc = DateTime.fromMillis(tsApr, { zone: "system", locale: "en-US" });

process.env.TZ = "Australia/Lord_Howe";
const dtLh = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 15, 0), { zone: "system", locale: "en-US" });

process.env.TZ = "Pacific/Chatham";
const dtCh = DateTime.fromMillis(Date.UTC(2026, 3, 4, 14, 15, 0), { zone: "system", locale: "en-US" });

process.env.TZ = "America/Santiago";
const dtScl = DateTime.fromMillis(Date.UTC(2026, 3, 5, 2, 30, 0), { zone: "system", locale: "es-CL" });

process.env.TZ = "Europe/Paris";
const dtParis = DateTime.fromMillis(Date.UTC(1900, 0, 1, 0, 0, 0), { zone: "system", locale: "fr-FR" });

process.env.TZ = "Africa/Monrovia";
const dtMonrovia = DateTime.fromMillis(Date.UTC(1970, 0, 1, 0, 0, 0), { zone: "system", locale: "en-US" });

process.env.TZ = "Europe/London";
assert.strictEqual(dtUtc.offsetNameShort, "UTC");
assert.strictEqual(dtUtc.offsetNameLong, "UTC");
assert.strictEqual(dtLh.offsetNameShort, "UTC+10:30");
assert.strictEqual(dtLh.offsetNameLong, "UTC+10:30");
assert.strictEqual(dtCh.offsetNameShort, "UTC+12:45");
assert.strictEqual(dtCh.offsetNameLong, "UTC+12:45");
assert.strictEqual(dtScl.offsetNameShort, "UTC-3");
assert.strictEqual(dtScl.offsetNameLong, "UTC-3");
assert.strictEqual(dtParis.offsetNameShort, "UTC+0:09");
assert.strictEqual(dtParis.offsetNameLong, "UTC+0:09");
assert.strictEqual(dtMonrovia.offsetNameShort, "UTC-0:44");
assert.strictEqual(dtMonrovia.offsetNameLong, "UTC-0:44");
`);
  });

  test("preserves custom Zone subclasses, invalid DateTime null result, and SystemZone#offsetName spies", () => {
    expect(DateTime.invalid("bad").offsetNameShort).toBeNull();
    expect(DateTime.invalid("bad").offsetNameLong).toBeNull();

    class CustomSystemLikeZone extends Zone {
      get type() {
        return "system";
      }
      get name() {
        return "Custom/SystemLike";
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
      offsetName(ts, { format }) {
        return format === "short" ? "CSL" : "Custom System Long";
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
    expect(dtCustom.offsetNameShort).toBe("CSL");
    expect(dtCustom.offsetNameLong).toBe("Custom System Long");

    const dtSys = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 30, 0), { zone: "system" });
    const spy = jest.spyOn(SystemZone.prototype, "offsetName").mockReturnValue("SPIED_NAME");
    try {
      expect(dtSys.offsetNameShort).toBe("SPIED_NAME");
      expect(dtSys.offsetNameLong).toBe("SPIED_NAME");
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }

    runTzSubprocess(`
process.env.TZ = "Australia/Sydney";
const dt = DateTime.fromMillis(Date.UTC(2026, 3, 4, 15, 30, 0), { zone: "system", locale: "en-US" });
process.env.TZ = "America/New_York";
const orig = SystemZone.prototype.offsetName;
SystemZone.prototype.offsetName = () => "PATCHED_NAME";
try {
  assert.strictEqual(dt.offsetNameShort, "PATCHED_NAME");
  assert.strictEqual(dt.offsetNameLong, "PATCHED_NAME");
} finally {
  SystemZone.prototype.offsetName = orig;
}
assert.strictEqual(dt.offsetNameShort, "UTC+11");
assert.strictEqual(dt.offsetNameLong, "UTC+11");
`);
  });
});
