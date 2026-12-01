/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

describe("Interval#toLocaleString across DST transitions", () => {
  test("does not collapse non-empty same-wall-clock DST fall-back intervals with time formats", () => {
    // 1-hour interval across America/New_York fall-back fold: 01:30 EDT -> 01:30 EST
    const nyFold = Interval.fromDateTimes(
      DateTime.fromISO("2024-11-03T01:30:00-04:00", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York", locale: "en-US" })
    );

    expect(nyFold.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM EDT – November 3, 2024 at 1:30 AM EST"
    );
    expect(nyFold.toLocaleString(DateTime.TIME_WITH_SHORT_OFFSET)).toMatchIgnoringWeirdSpaces(
      "1:30:00 AM EDT – 1:30:00 AM EST"
    );
    expect(nyFold.toLocaleString(DateTime.DATETIME_SHORT)).toMatchIgnoringWeirdSpaces(
      "11/3/2024, 1:30 AM – 11/3/2024, 1:30 AM"
    );
    expect(nyFold.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
      "1:30 AM – 1:30 AM"
    );
    expect(nyFold.toLocaleString({ timeStyle: "long" })).toMatchIgnoringWeirdSpaces(
      "1:30:00 AM EDT – 1:30:00 AM EST"
    );
    expect(nyFold.toLocaleString({ timeStyle: "full" })).toMatchIgnoringWeirdSpaces(
      "1:30:00 AM Eastern Daylight Time – 1:30:00 AM Eastern Standard Time"
    );

    // Date-only formats on the same calendar day still intentionally collapse to one date
    expect(nyFold.toLocaleString(DateTime.DATE_SHORT)).toBe("11/3/2024");
    expect(nyFold.toLocaleString({ dateStyle: "short" })).toBe("11/3/24");

    // Date + timeZoneName preserves both EDT and EST
    expect(nyFold.toLocaleString({ timeZoneName: "short" })).toMatchIgnoringWeirdSpaces(
      "11/3/2024, EDT – 11/3/2024, EST"
    );

    // Australia/Lord_Howe 30-minute Southern Hemisphere fall-back fold: 01:45 +11 -> 01:45 +10:30
    const lhFold = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-07T01:45:00+11:00", {
        zone: "Australia/Lord_Howe",
        locale: "en-US",
      }),
      DateTime.fromISO("2024-04-07T01:45:00+10:30", {
        zone: "Australia/Lord_Howe",
        locale: "en-US",
      })
    );
    expect(lhFold.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "April 7, 2024 at 1:45 AM GMT+11 – April 7, 2024 at 1:45 AM GMT+10:30"
    );
  });

  test("preserves both start and end timezone names on cross-DST intervals when timeZoneName is displayed", () => {
    // Backwards wall-clock across fall-back: 01:45 EDT -> 01:15 EST (30 minutes)
    const nyBackWall = Interval.fromDateTimes(
      DateTime.fromISO("2024-11-03T01:45:00-04:00", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-11-03T01:15:00-05:00", { zone: "America/New_York", locale: "en-US" })
    );
    expect(nyBackWall.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:45 AM EDT – November 3, 2024 at 1:15 AM EST"
    );

    // Forward wall-clock across fall-back: 00:30 EDT -> 02:30 EST (3 hours)
    const nySpanFall = Interval.fromDateTimes(
      DateTime.fromISO("2024-11-03T00:30:00-04:00", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-11-03T02:30:00-05:00", { zone: "America/New_York", locale: "en-US" })
    );
    expect(nySpanFall.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 12:30 AM EDT – November 3, 2024 at 2:30 AM EST"
    );

    // Spring-forward cross-DST: 01:30 EST -> 03:30 EDT (1 hour)
    const nySpring = Interval.fromDateTimes(
      DateTime.fromISO("2024-03-10T01:30:00-05:00", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-03-10T03:30:00-04:00", { zone: "America/New_York", locale: "en-US" })
    );
    expect(nySpring.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "March 10, 2024 at 1:30 AM EST – March 10, 2024 at 3:30 AM EDT"
    );

    // Explicit timeZone option overriding a UTC interval still preserves both offsets
    const utcBacked = Interval.fromDateTimes(
      DateTime.fromISO("2024-11-03T05:30:00Z", { zone: "UTC", locale: "en-US" }),
      DateTime.fromISO("2024-11-03T06:30:00Z", { zone: "UTC", locale: "en-US" })
    );
    expect(
      utcBacked.toLocaleString({ ...DateTime.DATETIME_FULL, timeZone: "America/New_York" })
    ).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM EDT – November 3, 2024 at 1:30 AM EST"
    );

    // Mixed endpoint zones (start in America/New_York, end in UTC) across fall-back
    const mixedZone = Interval.fromDateTimes(
      DateTime.fromISO("2024-11-03T05:30:00Z", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-11-03T06:30:00Z", { zone: "UTC", locale: "en-US" })
    );
    expect(mixedZone.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM EDT – November 3, 2024 at 1:30 AM EST"
    );
  });

  test("uses locale-native range separators, preserves empty intervals, and handles custom zones cleanly", () => {
    const startUtc = DateTime.fromISO("2024-11-03T05:30:00Z", { zone: "America/New_York" });
    const endUtc = DateTime.fromISO("2024-11-03T06:30:00Z", { zone: "America/New_York" });

    // ja-JP uses wave dash "～"
    const jaStr = Interval.fromDateTimes(
      startUtc.reconfigure({ locale: "ja-JP" }),
      endUtc.reconfigure({ locale: "ja-JP" })
    ).toLocaleString(DateTime.DATETIME_FULL);
    expect(jaStr).toContain("～");
    expect(jaStr).toContain("GMT-4");
    expect(jaStr).toContain("GMT-5");

    // ko-KR uses " ~ "
    const koStr = Interval.fromDateTimes(
      startUtc.reconfigure({ locale: "ko-KR" }),
      endUtc.reconfigure({ locale: "ko-KR" })
    ).toLocaleString(DateTime.DATETIME_FULL);
    expect(koStr).toContain(" ~ ");
    expect(koStr).toContain("GMT-4");
    expect(koStr).toContain("GMT-5");

    // Empty interval stays collapsed to a single instant
    const emptyIv = Interval.fromDateTimes(
      DateTime.fromISO("2024-11-03T01:30:00-04:00", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-11-03T01:30:00-04:00", { zone: "America/New_York", locale: "en-US" })
    );
    expect(emptyIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM EDT"
    );

    // Custom Zone subclass does not throw
    class CustomDstZone extends Zone {
      get type() {
        return "custom-fmt";
      }
      get name() {
        return "Custom/Fmt";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      offsetName(ts) {
        return ts < Date.UTC(2024, 10, 3, 6, 0, 0) ? "CDT" : "CST";
      }
      formatOffset(ts) {
        return ts < Date.UTC(2024, 10, 3, 6, 0, 0) ? "-04:00" : "-05:00";
      }
      offset(ts) {
        return ts < Date.UTC(2024, 10, 3, 6, 0, 0) ? -240 : -300;
      }
      equals(other) {
        return other === this;
      }
    }
    const cz = new CustomDstZone();
    const customIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), { zone: cz, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), { zone: cz, locale: "en-US" })
    );
    expect(() => customIv.toLocaleString(DateTime.DATETIME_FULL)).not.toThrow();
  });

  test("evaluates live SystemZone offsets after dynamic process.env.TZ changes", () => {
    const script = `
import assert from "assert";
const { DateTime, Interval } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
const norm = (s) => s.replace(/[\\u202F\\u00A0\\u2009]/g, " ");

// 1. Created under TZ=UTC (both offsets 0), formatted after switching to America/New_York fall-back fold
process.env.TZ = "UTC";
const nyIv = Interval.fromDateTimes(
  DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), { zone: "system", locale: "en-US" }),
  DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), { zone: "system", locale: "en-US" })
);
process.env.TZ = "America/New_York";
assert.strictEqual(
  norm(nyIv.toLocaleString(DateTime.DATETIME_FULL)),
  "November 3, 2024 at 1:30 AM EDT – November 3, 2024 at 1:30 AM EST"
);
assert.strictEqual(norm(nyIv.toLocaleString(DateTime.TIME_SIMPLE)), "1:30 AM – 1:30 AM");

// 2. Created under TZ=UTC, formatted after switching to Southern Hemisphere Australia/Sydney fall-back fold
process.env.TZ = "UTC";
const sydIv = Interval.fromDateTimes(
  DateTime.fromMillis(Date.UTC(2024, 3, 6, 15, 30, 0), { zone: "system", locale: "en-US" }),
  DateTime.fromMillis(Date.UTC(2024, 3, 6, 16, 30, 0), { zone: "system", locale: "en-US" })
);
process.env.TZ = "Australia/Sydney";
const sydFull = norm(sydIv.toLocaleString(DateTime.DATETIME_FULL));
assert.strictEqual(sydFull.includes("GMT+11"), true, sydFull);
assert.strictEqual(sydFull.includes("GMT+10"), true, sydFull);
assert.strictEqual(norm(sydIv.toLocaleString(DateTime.TIME_SIMPLE)), "2:30 AM – 2:30 AM");

// 3. Created under TZ=America/New_York fall-back (distinct cached offsets), formatted after switching to TZ=UTC
process.env.TZ = "America/New_York";
const revIv = Interval.fromDateTimes(
  DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), { zone: "system", locale: "en-US" }),
  DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), { zone: "system", locale: "en-US" })
);
process.env.TZ = "UTC";
assert.strictEqual(
  norm(revIv.toLocaleString(DateTime.DATETIME_FULL)),
  "November 3, 2024, 5:30 – 6:30 AM UTC"
);
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });
});
