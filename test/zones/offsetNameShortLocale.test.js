/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, IANAZone, Interval, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

class WrappedIANAZone extends Zone {
  constructor(ianaName) {
    super();
    this.inner = IANAZone.create(ianaName);
  }

  get type() {
    return "wrapped-iana";
  }

  get name() {
    return `wrapped:${this.inner.name}`;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  offsetName(ts, opts) {
    return this.inner.offsetName(ts, opts);
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  equals(other) {
    return other instanceof WrappedIANAZone && other.inner.equals(this.inner);
  }
}

function nativeTimeZoneName(ts, timeZoneName, locale, timeZone) {
  const opts = { timeZoneName };
  if (timeZone) {
    opts.timeZone = timeZone;
  }
  const part = new Intl.DateTimeFormat(locale, opts)
    .formatToParts(new Date(ts))
    .find((p) => p.type.toLowerCase() === "timezonename");
  return part ? part.value : null;
}

describe("parseZoneInfo preserves requested short/shortOffset/shortGeneric timeZoneName styles", () => {
  test("Greek locales (el, el-GR, el-CY) return short offset names instead of upgrading to long names", () => {
    const cases = [
      // Athens summer, winter, and fall-back fold (1st vs 2nd occurrence)
      { iso: "2024-07-15T12:00:00Z", zone: "Europe/Athens" },
      { iso: "2024-01-15T12:00:00Z", zone: "Europe/Athens" },
      { iso: "2024-10-27T03:30:00+03:00", zone: "Europe/Athens" },
      { iso: "2024-10-27T03:30:00+02:00", zone: "Europe/Athens" },
      // Southern Hemisphere DST folds and fractional offsets
      { iso: "2024-04-07T02:30:00+11:00", zone: "Australia/Sydney" },
      { iso: "2024-04-07T02:30:00+10:00", zone: "Australia/Sydney" },
      { iso: "2024-04-07T01:45:00+11:00", zone: "Australia/Lord_Howe" },
      { iso: "2024-04-07T01:45:00+10:30", zone: "Australia/Lord_Howe" },
      { iso: "2024-04-07T03:15:00+13:45", zone: "Pacific/Chatham" },
      { iso: "2024-04-07T03:15:00+12:45", zone: "Pacific/Chatham" },
      // Northern Hemisphere and IANA UTC
      { iso: "2024-07-15T12:00:00Z", zone: "Europe/Berlin" },
      { iso: "2024-07-15T12:00:00Z", zone: "America/New_York" },
      { iso: "2024-07-15T12:00:00Z", zone: "Asia/Tokyo" },
      { iso: "2024-07-15T12:00:00Z", zone: "Etc/UTC" },
    ];

    for (const locale of ["el", "el-GR", "el-CY"]) {
      for (const { iso, zone } of cases) {
        const dt = DateTime.fromISO(iso, { zone, locale });
        const expectedShort = nativeTimeZoneName(dt.ts, "short", locale, zone);
        const expectedLong = nativeTimeZoneName(dt.ts, "long", locale, zone);

        expect(expectedShort).not.toBe(expectedLong);
        expect(dt.offsetNameShort).toBe(expectedShort);
        expect(dt.offsetNameLong).toBe(expectedLong);
        expect(dt.toFormat("ZZZZ")).toBe(expectedShort);
        expect(dt.toFormat("ZZZZZ")).toBe(expectedLong);
      }
    }

    // Athens fall-back fold produces distinct short names (EEST vs EET)
    const athensFold1 = DateTime.fromISO("2024-10-27T03:30:00+03:00", {
      zone: "Europe/Athens",
      locale: "el-GR",
    });
    const athensFold2 = DateTime.fromISO("2024-10-27T03:30:00+02:00", {
      zone: "Europe/Athens",
      locale: "el-GR",
    });
    expect(athensFold1.offsetNameShort).toBe("EEST");
    expect(athensFold2.offsetNameShort).toBe("EET");
    expect(athensFold1.offsetNameShort).not.toBe(athensFold1.offsetNameLong);
    expect(athensFold2.offsetNameShort).not.toBe(athensFold2.offsetNameLong);

    // Sydney fall-back fold produces distinct short names (GMT+11 vs GMT+10)
    const sydneyFold1 = DateTime.fromISO("2024-04-07T02:30:00+11:00", {
      zone: "Australia/Sydney",
      locale: "el-GR",
    });
    const sydneyFold2 = DateTime.fromISO("2024-04-07T02:30:00+10:00", {
      zone: "Australia/Sydney",
      locale: "el-GR",
    });
    expect(sydneyFold1.offsetNameShort).toBe("GMT+11");
    expect(sydneyFold2.offsetNameShort).toBe("GMT+10");
  });

  test("IANAZone#offsetName matches Intl.DateTimeFormat across all 6 timeZoneName styles in el-GR", () => {
    const styles = ["short", "long", "shortOffset", "longOffset", "shortGeneric", "longGeneric"];
    const ts = Date.UTC(2024, 6, 15, 12, 0, 0);

    for (const zoneName of ["Europe/Athens", "Australia/Sydney", "America/New_York"]) {
      const zone = IANAZone.create(zoneName);
      for (const format of styles) {
        const expected = nativeTimeZoneName(ts, format, "el-GR", zoneName);
        expect(zone.offsetName(ts, { format, locale: "el-GR" })).toBe(expected);
      }

      // shortOffset must stay compact (e.g. GMT+3 / GMT+10 / GMT-4), not longOffset (GMT+03:00)
      const shortOff = zone.offsetName(ts, { format: "shortOffset", locale: "el-GR" });
      const longOff = zone.offsetName(ts, { format: "longOffset", locale: "el-GR" });
      expect(shortOff).not.toBe(longOff);
    }
  });

  test("SystemZone#offsetName honors short/shortOffset/shortGeneric in el-GR across dynamic TZ switches", () => {
    const script = `
import assert from "assert";
const { DateTime, Settings, SystemZone } = await import(${JSON.stringify(LUXON_ENTRY_URL)});
function nativeTz(ts, timeZoneName, locale, timeZone) {
  const part = new Intl.DateTimeFormat(locale, { timeZoneName, timeZone })
    .formatToParts(new Date(ts))
    .find((p) => p.type.toLowerCase() === "timezonename");
  return part ? part.value : null;
}
const ts = Date.UTC(2024, 6, 15, 12, 0, 0);
for (const tz of ["Europe/Athens", "Australia/Sydney", "America/New_York"]) {
  process.env.TZ = tz;
  Settings.resetCaches();
  const dt = DateTime.fromMillis(ts, { zone: "local", locale: "el-GR" });
  const expectedShort = nativeTz(ts, "short", "el-GR", tz);
  const expectedLong = nativeTz(ts, "long", "el-GR", tz);
  const expectedShortOff = nativeTz(ts, "shortOffset", "el-GR", tz);
  const expectedShortGen = nativeTz(ts, "shortGeneric", "el-GR", tz);

  assert.strictEqual(dt.offsetNameShort, expectedShort, tz + " short");
  assert.strictEqual(dt.offsetNameLong, expectedLong, tz + " long");
  assert.strictEqual(dt.toFormat("ZZZZ"), expectedShort, tz + " ZZZZ");
  assert.strictEqual(
    SystemZone.instance.offsetName(ts, { format: "shortOffset", locale: "el-GR" }),
    expectedShortOff,
    tz + " shortOffset"
  );
  assert.strictEqual(
    SystemZone.instance.offsetName(ts, { format: "shortGeneric", locale: "el-GR" }),
    expectedShortGen,
    tz + " shortGeneric"
  );
}
`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], { stdio: "pipe" });
  });

  test("custom Zone subclasses match IANAZone in DateTime#toLocaleString and Interval#toLocaleString for el-GR", () => {
    const sIana = DateTime.fromISO("2024-03-20T12:00:00+11:00", {
      zone: "Australia/Sydney",
      locale: "el-GR",
    });
    const eIana = DateTime.fromISO("2024-04-20T12:00:00+10:00", {
      zone: "Australia/Sydney",
      locale: "el-GR",
    });
    const wrapped = new WrappedIANAZone("Australia/Sydney");
    const sCustom = DateTime.fromMillis(sIana.ts, { zone: wrapped, locale: "el-GR" });
    const eCustom = DateTime.fromMillis(eIana.ts, { zone: wrapped, locale: "el-GR" });

    for (const opts of [
      { timeStyle: "long" },
      { timeStyle: "full" },
      { hour: "numeric", minute: "2-digit", timeZoneName: "short" },
      { hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset" },
      { hour: "numeric", minute: "2-digit", timeZoneName: "longOffset" },
    ]) {
      expect(sCustom.toLocaleString(opts)).toBe(sIana.toLocaleString(opts));
      expect(Interval.fromDateTimes(sCustom, eCustom).toLocaleString(opts)).toBe(
        Interval.fromDateTimes(sIana, eIana).toLocaleString(opts)
      );
    }
  });

  test("preserves existing behavior for non-Greek locales and undefined format", () => {
    const ts = Date.UTC(2024, 6, 15, 12, 0, 0);
    for (const locale of ["en-US", "fr-FR", "de-DE", "ja-JP", "zh-CN", "ar-EG"]) {
      for (const zone of ["America/New_York", "Australia/Sydney", "Europe/Berlin"]) {
        const dt = DateTime.fromMillis(ts, { zone, locale });
        expect(dt.offsetNameShort).toBe(nativeTimeZoneName(ts, "short", locale, zone));
        expect(dt.offsetNameLong).toBe(nativeTimeZoneName(ts, "long", locale, zone));
      }
    }

    const iana = IANAZone.create("Europe/Athens");
    expect(iana.offsetName(ts, { format: undefined, locale: "el-GR" })).toBeNull();
  });
});
