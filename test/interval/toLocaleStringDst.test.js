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

// 4. SystemZone with shortOffset / longOffset across Southern Hemisphere fall-back fold
process.env.TZ = "Australia/Sydney";
const sysBackFold = Interval.fromDateTimes(
  DateTime.fromMillis(Date.UTC(2024, 3, 6, 15, 45, 0), { zone: "system", locale: "en-US" }),
  DateTime.fromMillis(Date.UTC(2024, 3, 6, 16, 15, 0), { zone: "system", locale: "en-US" })
);
assert.strictEqual(
  norm(
    sysBackFold.toLocaleString({
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "shortOffset",
    })
  ),
  "02:45 AM GMT+11 – 02:15 AM GMT+10"
);
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      stdio: "pipe",
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
  });

  test("preserves distinct shortOffset and longOffset timezone offsets across DST transitions", () => {
    // Southern Hemisphere backwards wall-clock fold: Australia/Sydney 02:45 +11 -> 02:15 +10
    const sydBack = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-07T02:45:00+11:00", { zone: "Australia/Sydney", locale: "en-US" }),
      DateTime.fromISO("2024-04-07T02:15:00+10:00", { zone: "Australia/Sydney", locale: "en-US" })
    );
    expect(
      sydBack.toLocaleString({ hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("02:45 AM GMT+11 – 02:15 AM GMT+10");
    expect(
      sydBack.toLocaleString({ hour: "2-digit", minute: "2-digit", timeZoneName: "longOffset" })
    ).toMatchIgnoringWeirdSpaces("02:45 AM GMT+11:00 – 02:15 AM GMT+10:00");
    expect(
      sydBack.toLocaleString({ ...DateTime.DATETIME_SHORT, timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("4/7/2024, 2:45 AM GMT+11 – 4/7/2024, 2:15 AM GMT+10");
    expect(
      sydBack.toLocaleString({ ...DateTime.DATETIME_MED, timeZoneName: "longOffset" })
    ).toMatchIgnoringWeirdSpaces("Apr 7, 2024, 2:45 AM GMT+11:00 – Apr 7, 2024, 2:15 AM GMT+10:00");

    // Forward wall-clock across fold & multi-day DST transition
    const sydFwd = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-07T02:15:00+11:00", { zone: "Australia/Sydney", locale: "en-US" }),
      DateTime.fromISO("2024-04-07T02:45:00+10:00", { zone: "Australia/Sydney", locale: "en-US" })
    );
    expect(
      sydFwd.toLocaleString({ ...DateTime.TIME_SIMPLE, timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("2:15 AM GMT+11 – 2:45 AM GMT+10");

    const sydMultiDay = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-06T12:00:00+11:00", { zone: "Australia/Sydney", locale: "en-US" }),
      DateTime.fromISO("2024-04-08T12:00:00+10:00", { zone: "Australia/Sydney", locale: "en-US" })
    );
    expect(
      sydMultiDay.toLocaleString({
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("4/6/2024, 12:00 PM GMT+11 – 4/8/2024, 12:00 PM GMT+10");

    // 30-minute Southern Hemisphere fold (Australia/Lord_Howe) & Northern Hemisphere spring-forward
    const lhBack = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-07T01:50:00+11:00", {
        zone: "Australia/Lord_Howe",
        locale: "en-US",
      }),
      DateTime.fromISO("2024-04-07T01:35:00+10:30", {
        zone: "Australia/Lord_Howe",
        locale: "en-US",
      })
    );
    expect(
      lhBack.toLocaleString({ ...DateTime.TIME_SIMPLE, timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("1:50 AM GMT+11 – 1:35 AM GMT+10:30");

    const nySpring = Interval.fromDateTimes(
      DateTime.fromISO("2024-03-10T01:30:00-05:00", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-03-10T03:30:00-04:00", { zone: "America/New_York", locale: "en-US" })
    );
    expect(
      nySpring.toLocaleString({ ...DateTime.TIME_SIMPLE, timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("1:30 AM GMT-5 – 3:30 AM GMT-4");

    // Explicit timeZone option & mixed endpoint zones preserve both offsets
    const utcBacked = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-06T15:45:00Z", { zone: "UTC", locale: "en-US" }),
      DateTime.fromISO("2024-04-06T16:15:00Z", { zone: "UTC", locale: "en-US" })
    );
    expect(
      utcBacked.toLocaleString({
        ...DateTime.TIME_SIMPLE,
        timeZoneName: "shortOffset",
        timeZone: "Australia/Sydney",
      })
    ).toMatchIgnoringWeirdSpaces("2:45 AM GMT+11 – 2:15 AM GMT+10");

    // Multi-locale check across 8 locales: both distinct start & end offsets appear
    for (const loc of ["en-US", "fr-FR", "de-DE", "es-CL", "pt-BR", "ar-EG", "ja-JP", "zh-CN"]) {
      const s = DateTime.fromISO("2024-04-07T02:45:00+11:00", {
        zone: "Australia/Sydney",
        locale: loc,
      });
      const e = DateTime.fromISO("2024-04-07T02:15:00+10:00", {
        zone: "Australia/Sydney",
        locale: loc,
      });
      for (const tzName of ["shortOffset", "longOffset"]) {
        const opts = { hour: "2-digit", minute: "2-digit", timeZoneName: tzName };
        const out = Interval.fromDateTimes(s, e).toLocaleString(opts);
        const sTz = s.toLocaleParts(opts).find((p) => p.type === "timeZoneName").value;
        const eTz = e.toLocaleParts(opts).find((p) => p.type === "timeZoneName").value;
        expect(out).toContain(sTz);
        expect(out).toContain(eTz);
      }
    }

    // Generic timezone names remain identical before & after DST and stay compact
    const nySpanFall = Interval.fromDateTimes(
      DateTime.fromISO("2024-11-03T00:30:00-04:00", { zone: "America/New_York", locale: "en-US" }),
      DateTime.fromISO("2024-11-03T02:30:00-05:00", { zone: "America/New_York", locale: "en-US" })
    );
    const genericOut = nySpanFall.toLocaleString({
      ...DateTime.TIME_SIMPLE,
      timeZoneName: "shortGeneric",
    });
    expect(genericOut).toMatchIgnoringWeirdSpaces("12:30 – 2:30 AM ET");
  });

  test("preserves promoted date fields for partial date formats with shortOffset/longOffset across DST boundaries", () => {
    const sydCrossYear = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-06T12:00:00+11:00", { zone: "Australia/Sydney", locale: "en-US" }),
      DateTime.fromISO("2025-04-06T12:00:00+10:00", { zone: "Australia/Sydney", locale: "en-US" })
    );
    expect(
      sydCrossYear.toLocaleString({
        month: "short",
        day: "numeric",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("Apr 6, 2024, GMT+11 – Apr 6, 2025, GMT+10");

    expect(
      sydCrossYear.toLocaleString({
        year: "2-digit",
        month: "short",
        day: "numeric",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("Apr 6, 24, GMT+11 – Apr 6, 25, GMT+10");

    expect(
      sydCrossYear.toLocaleString({
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZoneName: "longOffset",
      })
    ).toMatchIgnoringWeirdSpaces("Sat, Apr 6, 2024, GMT+11:00 – Sun, Apr 6, 2025, GMT+10:00");

    const sydCrossMonth = Interval.fromDateTimes(
      DateTime.fromISO("2024-03-20T12:00:00+11:00", { zone: "Australia/Sydney", locale: "en-US" }),
      DateTime.fromISO("2024-04-20T12:00:00+10:00", { zone: "Australia/Sydney", locale: "en-US" })
    );
    expect(
      sydCrossMonth.toLocaleString({
        day: "numeric",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("3/20, GMT+11 – 4/20, GMT+10");

    const jaCrossYear = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-06T12:00:00+11:00", { zone: "Australia/Sydney", locale: "ja-JP" }),
      DateTime.fromISO("2025-04-06T12:00:00+10:00", { zone: "Australia/Sydney", locale: "ja-JP" })
    );
    const jaMonthOut = jaCrossYear.toLocaleString({
      month: "short",
      timeZoneName: "shortOffset",
    });
    expect(jaMonthOut).toContain("2024");
    expect(jaMonthOut).toContain("2025");
    expect(jaMonthOut).toContain("4月");
    expect(jaMonthOut).toContain("GMT+11");
    expect(jaMonthOut).toContain("GMT+10");

    // Multi-locale partial-date cross-year check: promoted localized years and distinct offsets both appear
    for (const loc of ["en-US", "fr-FR", "de-DE", "es-CL", "pt-BR", "ar-EG", "ja-JP", "zh-CN"]) {
      const s = DateTime.fromISO("2024-04-06T12:00:00+11:00", {
        zone: "Australia/Sydney",
        locale: loc,
      });
      const e = DateTime.fromISO("2025-04-06T12:00:00+10:00", {
        zone: "Australia/Sydney",
        locale: loc,
      });
      const opts = { month: "short", day: "numeric", timeZoneName: "shortOffset" };
      const out = Interval.fromDateTimes(s, e).toLocaleString(opts);
      const sYear = s.toLocaleParts({ year: "numeric" }).find((p) => p.type === "year").value;
      const eYear = e.toLocaleParts({ year: "numeric" }).find((p) => p.type === "year").value;
      const sTz = s.toLocaleParts(opts).find((p) => p.type === "timeZoneName").value;
      const eTz = e.toLocaleParts(opts).find((p) => p.type === "timeZoneName").value;
      expect(out).toContain(sYear);
      expect(out).toContain(eYear);
      expect(out).toContain(sTz);
      expect(out).toContain(eTz);
    }

    // Chinese & Dangi lunar calendars emit relatedYear/yearName instead of year
    for (const loc of ["zh-CN-u-ca-chinese", "en-US-u-ca-chinese", "ko-KR-u-ca-dangi"]) {
      const s = DateTime.fromISO("2024-04-06T12:00:00+11:00", {
        zone: "Australia/Sydney",
        locale: loc,
      });
      const e = DateTime.fromISO("2025-04-06T12:00:00+10:00", {
        zone: "Australia/Sydney",
        locale: loc,
      });
      const iv = Interval.fromDateTimes(s, e);
      for (const opts of [
        { month: "short", day: "numeric", timeZoneName: "shortOffset" },
        { hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset" },
      ]) {
        const out = iv.toLocaleString(opts);
        const promoted = opts.month
          ? { ...opts, year: "numeric" }
          : { ...opts, year: "numeric", month: "numeric", day: "numeric" };
        const sYearPart = s
          .toLocaleParts(promoted)
          .find((p) => p.type === "year" || p.type === "relatedYear" || p.type === "yearName");
        const eYearPart = e
          .toLocaleParts(promoted)
          .find((p) => p.type === "year" || p.type === "relatedYear" || p.type === "yearName");
        const sTz = s.toLocaleParts(opts).find((p) => p.type === "timeZoneName").value;
        const eTz = e.toLocaleParts(opts).find((p) => p.type === "timeZoneName").value;
        expect(sYearPart).toBeDefined();
        expect(eYearPart).toBeDefined();
        expect(sYearPart.value).not.toBe(eYearPart.value);
        expect(out).toContain(sYearPart.value);
        expect(out).toContain(eYearPart.value);
        expect(out).toContain(sTz);
        expect(out).toContain(eTz);
      }
    }
  });

  test("preserves default month and day for Chinese and Dangi calendars when no explicit date/time fields are passed", () => {
    const defaultDateOpts = [
      { timeZoneName: "short" },
      { timeZoneName: "long" },
      { timeZoneName: "shortOffset" },
      { timeZoneName: "longOffset" },
      { era: "short", timeZoneName: "shortOffset" },
    ];

    const enChineseFold = Interval.fromDateTimes(
      DateTime.fromISO("2024-04-07T02:45:00+11:00", {
        zone: "Australia/Sydney",
        locale: "en-US-u-ca-chinese",
      }),
      DateTime.fromISO("2024-04-07T02:15:00+10:00", {
        zone: "Australia/Sydney",
        locale: "en-US-u-ca-chinese",
      })
    );
    expect(enChineseFold.toLocaleString({ timeZoneName: "short" })).toMatchIgnoringWeirdSpaces(
      "2/29/2024, GMT+11 – 2/29/2024, GMT+10"
    );
    expect(
      enChineseFold.toLocaleString({ timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("2/29/2024, GMT+11 – 2/29/2024, GMT+10");
    expect(
      enChineseFold.toLocaleString({ era: "short", timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("Mo2 29, 2024, GMT+11 – Mo2 29, 2024, GMT+10");

    for (const loc of [
      "en-US-u-ca-chinese",
      "zh-CN-u-ca-chinese",
      "ko-KR-u-ca-dangi",
      "en-US-u-ca-dangi",
    ]) {
      const pairs = [
        // Same-day DST fall-back fold
        [
          DateTime.fromISO("2024-04-07T02:45:00+11:00", { zone: "Australia/Sydney", locale: loc }),
          DateTime.fromISO("2024-04-07T02:15:00+10:00", { zone: "Australia/Sydney", locale: loc }),
        ],
        // Cross-year DST interval
        [
          DateTime.fromISO("2024-04-06T12:00:00+11:00", { zone: "Australia/Sydney", locale: loc }),
          DateTime.fromISO("2025-04-06T12:00:00+10:00", { zone: "Australia/Sydney", locale: loc }),
        ],
      ];

      for (const [s, e] of pairs) {
        const iv = Interval.fromDateTimes(s, e);
        for (const opts of defaultDateOpts) {
          const out = iv.toLocaleString(opts);
          const sFormatted = s.toLocaleString(opts);
          const eFormatted = e.toLocaleString(opts);
          const sParts = s.toLocaleParts(opts);
          const eParts = e.toLocaleParts(opts);
          const sMonth = sParts.find((p) => p.type === "month");
          const sDay = sParts.find((p) => p.type === "day");
          const eMonth = eParts.find((p) => p.type === "month");
          const eDay = eParts.find((p) => p.type === "day");
          const sTz = sParts.find((p) => p.type === "timeZoneName");
          const eTz = eParts.find((p) => p.type === "timeZoneName");

          expect(sMonth).toBeDefined();
          expect(sDay).toBeDefined();
          expect(eMonth).toBeDefined();
          expect(eDay).toBeDefined();
          expect(sTz).toBeDefined();
          expect(eTz).toBeDefined();
          expect(sTz.value).not.toBe(eTz.value);
          expect(out).toContain(sFormatted);
          expect(out).toContain(eFormatted);
          expect(out).toContain(sMonth.value);
          expect(out).toContain(sDay.value);
          expect(out).toContain(eMonth.value);
          expect(out).toContain(eDay.value);
          expect(out).toContain(sTz.value);
          expect(out).toContain(eTz.value);
        }
      }
    }
  });

  test("preserves differing months and distinct offsets for dayPeriod with shortOffset/longOffset across cross-month and cross-year DST transitions", () => {
    for (const loc of ["en-US", "pt-BR"]) {
      const pairs = [
        // Cross-month DST fall-back (March -> April)
        [
          DateTime.fromISO("2024-03-20T12:00:00+11:00", { zone: "Australia/Sydney", locale: loc }),
          DateTime.fromISO("2024-04-20T12:00:00+10:00", { zone: "Australia/Sydney", locale: loc }),
          false,
        ],
        // Cross-year DST fall-back (March 2024 -> April 2025)
        [
          DateTime.fromISO("2024-03-20T12:00:00+11:00", { zone: "Australia/Sydney", locale: loc }),
          DateTime.fromISO("2025-04-20T12:00:00+10:00", { zone: "Australia/Sydney", locale: loc }),
          true,
        ],
      ];

      for (const [s, e, isCrossYear] of pairs) {
        const iv = Interval.fromDateTimes(s, e);
        for (const dayPeriod of ["short", "long", "narrow"]) {
          for (const timeZoneName of ["shortOffset", "longOffset"]) {
            const opts = { dayPeriod, timeZoneName };
            const promoted = { ...opts, year: "numeric", month: "numeric", day: "numeric" };
            const out = iv.toLocaleString(opts);
            const sParts = s.toLocaleParts(promoted);
            const eParts = e.toLocaleParts(promoted);
            const sMonth = sParts.find((p) => p.type === "month").value;
            const eMonth = eParts.find((p) => p.type === "month").value;
            const sTz = sParts.find((p) => p.type === "timeZoneName").value;
            const eTz = eParts.find((p) => p.type === "timeZoneName").value;

            expect(sMonth).not.toBe(eMonth);
            expect(sTz).not.toBe(eTz);
            expect(out).toContain(s.toLocaleString(promoted));
            expect(out).toContain(e.toLocaleString(promoted));
            expect(out).toContain(sTz);
            expect(out).toContain(eTz);

            if (loc === "en-US") {
              expect(sMonth).toBe("3");
              expect(eMonth).toBe("4");
              expect(out).toContain("3/20/2024");
              expect(out).toContain(isCrossYear ? "4/20/2025" : "4/20/2024");
              expect(out).toContain(timeZoneName === "shortOffset" ? "GMT+11" : "GMT+11:00");
              expect(out).toContain(timeZoneName === "shortOffset" ? "GMT+10" : "GMT+10:00");
            } else {
              expect(sMonth).toBe("03");
              expect(eMonth).toBe("04");
              expect(out).toContain("20/03/2024");
              expect(out).toContain(isCrossYear ? "20/04/2025" : "20/04/2024");
            }
          }
        }
      }
    }
  });
});
