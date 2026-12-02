/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, SystemZone, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
${body}
`;
  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("DateTime offset formatting after live process.env.TZ switches", () => {
  test("preserves snapshot offset in toRFC2822, toSQL, toSQLTime, and toFormat(Z/ZZ/ZZZ) across TZ changes", () => {
    runTzSubprocess(`
const ts = Date.UTC(2024, 6, 15, 12, 0, 0);

process.env.TZ = "America/New_York";
const dtNY = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
assert.strictEqual(dtNY.toISO(), "2024-07-15T08:00:00.000-04:00");
assert.strictEqual(dtNY.toRFC2822(), "Mon, 15 Jul 2024 08:00:00 -0400");
assert.strictEqual(dtNY.toSQL(), "2024-07-15 08:00:00.000 -04:00");
assert.strictEqual(dtNY.toSQLTime(), "08:00:00.000 -04:00");
assert.strictEqual(dtNY.toFormat("yyyy-MM-dd HH:mm:ss Z|ZZ|ZZZ"), "2024-07-15 08:00:00 -4|-04:00|-0400");

for (const nextTz of [
  "Australia/Sydney",
  "Australia/Lord_Howe",
  "Pacific/Chatham",
  "UTC",
  "America/New_York",
]) {
  process.env.TZ = nextTz;
  // Snapshot wall-clock and offset stay self-consistent and round-trip to the exact instant
  assert.strictEqual(dtNY.toISO(), "2024-07-15T08:00:00.000-04:00");
  assert.strictEqual(dtNY.toRFC2822(), "Mon, 15 Jul 2024 08:00:00 -0400");
  assert.strictEqual(dtNY.toSQL(), "2024-07-15 08:00:00.000 -04:00");
  assert.strictEqual(dtNY.toSQLTime(), "08:00:00.000 -04:00");
  assert.strictEqual(dtNY.toFormat("yyyy-MM-dd HH:mm:ss Z|ZZ|ZZZ"), "2024-07-15 08:00:00 -4|-04:00|-0400");
  assert.strictEqual(DateTime.fromRFC2822(dtNY.toRFC2822()).toMillis(), ts);
  assert.strictEqual(DateTime.fromSQL(dtNY.toSQL()).toMillis(), ts);
}

// Fractional-hour zone snapshot (Australia/Lord_Howe +10:30, Pacific/Chatham +12:45) survives TZ switch to UTC
process.env.TZ = "Australia/Lord_Howe";
const dtLH = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
process.env.TZ = "Pacific/Chatham";
const dtCH = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
process.env.TZ = "UTC";

assert.strictEqual(dtLH.toFormat("Z|ZZ|ZZZ"), "+10:30|+10:30|+1030");
assert.strictEqual(DateTime.fromRFC2822(dtLH.toRFC2822()).toMillis(), ts);
assert.strictEqual(DateTime.fromSQL(dtLH.toSQL()).toMillis(), ts);

assert.strictEqual(dtCH.toFormat("Z|ZZ|ZZZ"), "+12:45|+12:45|+1245");
assert.strictEqual(DateTime.fromRFC2822(dtCH.toRFC2822()).toMillis(), ts);
assert.strictEqual(DateTime.fromSQL(dtCH.toSQL()).toMillis(), ts);

// Freshly created DateTime after TZ switch uses the new TZ offset
const dtUTC = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
assert.strictEqual(dtUTC.toRFC2822(), "Mon, 15 Jul 2024 12:00:00 +0000");
assert.strictEqual(dtUTC.toSQL(), "2024-07-15 12:00:00.000 +00:00");
assert.strictEqual(dtUTC.toFormat("Z|ZZ|ZZZ"), "+0|+00:00|+0000");
`);
  });

  test("continues to invoke custom Zone#formatOffset implementations", () => {
    let calls = 0;
    class CustomFormatOffsetZone extends Zone {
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
        return 60;
      }
      offsetName() {
        return "CSL";
      }
      formatOffset(ts, format) {
        calls += 1;
        return `CUSTOM:${format}`;
      }
      equals(other) {
        return other === this;
      }
    }

    const dt = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), {
      zone: new CustomFormatOffsetZone(),
    });
    expect(dt.toFormat("Z|ZZ|ZZZ")).toBe("CUSTOM:narrow|CUSTOM:short|CUSTOM:techie");
    expect(calls).toBe(3);
  });

  test("honors jest.spyOn(SystemZone.prototype, 'formatOffset') while keeping snapshot offsets for unspied SystemZone", () => {
    const dt = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), { zone: "system" });
    const spy = jest.spyOn(SystemZone.prototype, "formatOffset").mockReturnValue("+09:00");
    try {
      expect(dt.toFormat("ZZ")).toBe("+09:00");
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }

    runTzSubprocess(`
const { SystemZone } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
const ts = Date.UTC(2024, 6, 15, 12, 0, 0);

// Patching SystemZone.prototype.formatOffset even before SystemZone.instance is constructed is honored
const orig = SystemZone.prototype.formatOffset;
let calls = 0;
SystemZone.prototype.formatOffset = function () {
  calls += 1;
  return "+09:00";
};
process.env.TZ = "America/New_York";
const dtNY = DateTime.fromMillis(ts, { zone: "system", locale: "en-US" });
assert.strictEqual(dtNY.toFormat("ZZ"), "+09:00");
assert.strictEqual(calls, 1);

// Restoring original method resumes snapshot dt.o formatting across live TZ switches
SystemZone.prototype.formatOffset = orig;
process.env.TZ = "Australia/Sydney";
assert.strictEqual(dtNY.toFormat("ZZ"), "-04:00");
assert.strictEqual(dtNY.toRFC2822(), "Mon, 15 Jul 2024 08:00:00 -0400");
`);
  });
});
