/* global test expect describe jest */

import { DateTime, IANAZone, Interval, Zone } from "../../src/luxon";

class NullOffsetNameZone extends Zone {
  constructor(ianaName) {
    super();
    this.inner = IANAZone.create(ianaName);
  }

  get type() {
    return "null-offset-name";
  }

  get name() {
    return `custom/${this.inner.name}`;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offsetName() {
    return null;
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  equals(other) {
    return other instanceof NullOffsetNameZone && other.inner.equals(this.inner);
  }
}

class NamedSydneyZone extends Zone {
  constructor() {
    super();
    this.inner = IANAZone.create("Australia/Sydney");
  }

  get type() {
    return "named-sydney";
  }

  get name() {
    return "custom/Australia/Sydney";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offsetName(ts, { format } = {}) {
    const isDst = this.inner.offset(ts) === 660;
    if (format === "long") {
      return isDst ? "Australian Eastern Daylight Time" : "Australian Eastern Standard Time";
    }
    return isDst ? "AEDT" : "AEST";
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  equals(other) {
    return other instanceof NamedSydneyZone;
  }
}

class PartialNullOffsetNameZone extends Zone {
  constructor(ianaName, nullOffset) {
    super();
    this.inner = IANAZone.create(ianaName);
    this.nullOffset = nullOffset;
  }

  get type() {
    return "partial-null-offset-name";
  }

  get name() {
    return `partial/${this.inner.name}`;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offsetName(ts, { format } = {}) {
    if (this.inner.offset(ts) === this.nullOffset) {
      return null;
    }
    return format === "long" ? "Australian Eastern Standard Time" : "AEST";
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  equals(other) {
    return (
      other instanceof PartialNullOffsetNameZone &&
      other.inner.equals(this.inner) &&
      other.nullOffset === this.nullOffset
    );
  }
}

class WrappedIANAZone extends Zone {
  constructor(ianaName) {
    super();
    this.inner = IANAZone.create(ianaName);
  }

  get type() {
    return "wrapped-iana";
  }

  get name() {
    return this.inner.name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offsetName(ts, opts) {
    return this.inner.offsetName(ts, opts);
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  equals(other) {
    return other instanceof WrappedIANAZone && other.inner.equals(this.inner);
  }
}

describe("Custom Zone returning null from offsetName()", () => {
  const samples = [
    // Australia/Sydney fall-back fold (2024-04-07)
    ["2024-04-07T02:30:00+11:00", "Australia/Sydney", "2024-04-07 02:30"],
    ["2024-04-07T02:30:00+10:00", "Australia/Sydney", "2024-04-07 02:30"],
    // America/Santiago midnight fall-back (2024-04-06/07) and spring-forward (2024-09-07/08)
    ["2024-04-06T23:30:00-03:00", "America/Santiago", "2024-04-06 23:30"],
    ["2024-04-06T23:30:00-04:00", "America/Santiago", "2024-04-06 23:30"],
    ["2024-04-07T00:00:00-04:00", "America/Santiago", "2024-04-07 00:00"],
    ["2024-09-07T23:30:00-04:00", "America/Santiago", "2024-09-07 23:30"],
    ["2024-09-08T01:00:00-03:00", "America/Santiago", "2024-09-08 01:00"],
    // Normal non-transition dates
    ["2024-06-15T14:30:00+10:00", "Australia/Sydney", "2024-06-15 14:30"],
    ["2024-01-15T12:00:00-03:00", "America/Santiago", "2024-01-15 12:00"],
  ];

  test("toFormat('ZZZZ'/'ZZZZZ') emits empty string instead of 'null' while getters stay null", () => {
    for (const [iso, ianaName, expectedPrefix] of samples) {
      const zone = new NullOffsetNameZone(ianaName);
      const dt = DateTime.fromISO(iso, { zone, locale: "en-US" });

      expect(dt.isValid).toBe(true);
      expect(dt.toFormat("ZZZZ")).toBe("");
      expect(dt.toFormat("ZZZZZ")).toBe("");
      expect(dt.toFormat("yyyy-MM-dd HH:mm ZZZZ")).toBe(`${expectedPrefix} `);
      expect(dt.toFormat("yyyy-MM-dd HH:mm ZZZZZ")).toBe(`${expectedPrefix} `);
      expect(dt.toFormat("'['ZZZZ'] ['ZZZZZ']'")).toBe("[] []");

      // Direct offsetName getters continue to report null unchanged
      expect(dt.offsetNameShort).toBeNull();
      expect(dt.offsetNameLong).toBeNull();
    }
  });

  test("toLocaleParts() emits string timeZoneName values matching toLocaleString()", () => {
    const formatOptsList = [
      DateTime.DATETIME_FULL,
      { hour: "numeric", minute: "2-digit", timeZoneName: "long" },
      { dateStyle: "full", timeStyle: "full" },
      { dateStyle: "medium", timeStyle: "long" },
    ];

    for (const [iso, ianaName] of samples) {
      const zone = new NullOffsetNameZone(ianaName);
      const dt = DateTime.fromISO(iso, { zone, locale: "en-US" });

      for (const fmtOpts of formatOptsList) {
        const parts = dt.toLocaleParts(fmtOpts);
        expect(parts.length).toBeGreaterThan(0);
        for (const part of parts) {
          expect(typeof part.value).toBe("string");
        }

        const tzParts = parts.filter((p) => p.type === "timeZoneName");
        expect(tzParts).toHaveLength(1);
        expect(tzParts[0].value).toBe("");

        const formatted = dt.toLocaleString(fmtOpts);
        expect(formatted).not.toContain("null");
        expect(parts.map((p) => p.value).join("")).toBe(formatted);
      }

      // Direct getters remain null
      expect(dt.offsetNameShort).toBeNull();
      expect(dt.offsetNameLong).toBeNull();
    }
  });

  test("Interval#toLocaleString() emits no 'null' across DST transitions and normal ranges", () => {
    const sydneyNull = new NullOffsetNameZone("Australia/Sydney");
    const santiagoNull = new NullOffsetNameZone("America/Santiago");
    const sydneyPartial = new PartialNullOffsetNameZone("Australia/Sydney", 660);

    const intervals = [
      // Australia/Sydney fold same wall time (forces split)
      Interval.fromDateTimes(
        DateTime.fromISO("2024-04-07T02:30:00+11:00", { zone: sydneyNull, locale: "en-US" }),
        DateTime.fromISO("2024-04-07T02:30:00+10:00", { zone: sydneyNull, locale: "en-US" })
      ),
      // Australia/Sydney fold backward shifted wall time (RangeError split path)
      Interval.fromDateTimes(
        DateTime.fromISO("2024-04-07T02:45:00+11:00", { zone: sydneyNull, locale: "en-US" }),
        DateTime.fromISO("2024-04-07T02:15:00+10:00", { zone: sydneyNull, locale: "en-US" })
      ),
      // Australia/Sydney normal non-DST interval
      Interval.fromDateTimes(
        DateTime.fromISO("2024-06-15T10:00:00+10:00", { zone: sydneyNull, locale: "en-US" }),
        DateTime.fromISO("2024-06-15T14:30:00+10:00", { zone: sydneyNull, locale: "en-US" })
      ),
      // America/Santiago midnight fall-back fold
      Interval.fromDateTimes(
        DateTime.fromISO("2024-04-06T23:30:00-03:00", { zone: santiagoNull, locale: "en-US" }),
        DateTime.fromISO("2024-04-06T23:30:00-04:00", { zone: santiagoNull, locale: "en-US" })
      ),
      // America/Santiago midnight spring-forward
      Interval.fromDateTimes(
        DateTime.fromISO("2024-09-07T23:30:00-04:00", { zone: santiagoNull, locale: "en-US" }),
        DateTime.fromISO("2024-09-08T01:30:00-03:00", { zone: santiagoNull, locale: "en-US" })
      ),
      // Mixed null -> named offsetName across DST transition
      Interval.fromDateTimes(
        DateTime.fromISO("2024-04-07T01:30:00+11:00", { zone: sydneyPartial, locale: "en-US" }),
        DateTime.fromISO("2024-04-07T03:30:00+10:00", { zone: sydneyPartial, locale: "en-US" })
      ),
    ];

    for (const iv of intervals) {
      const full = iv.toLocaleString(DateTime.DATETIME_FULL);
      expect(typeof full).toBe("string");
      expect(full.length).toBeGreaterThan(0);
      expect(full).not.toContain("null");

      const withLong = iv.toLocaleString({ dateStyle: "medium", timeStyle: "full" });
      expect(typeof withLong).toBe("string");
      expect(withLong.length).toBeGreaterThan(0);
      expect(withLong).not.toContain("null");
    }

    // Mixed interval still renders the non-null endpoint's zone name
    const mixedFormatted = intervals[intervals.length - 1].toLocaleString(DateTime.DATETIME_FULL);
    expect(mixedFormatted).toContain("AEST");
    expect(mixedFormatted).not.toContain("null");
  });

  test("handles parseZoneInfo() returning null when Intl omits timeZoneName", () => {
    const origFormatToParts = Intl.DateTimeFormat.prototype.formatToParts;
    const spy = jest
      .spyOn(Intl.DateTimeFormat.prototype, "formatToParts")
      .mockImplementation(function (date) {
        return origFormatToParts
          .call(this, date)
          .filter((p) => p.type.toLowerCase() !== "timezonename");
      });

    try {
      const dt = DateTime.fromISO("2024-04-07T02:30:00+11:00", {
        zone: "Australia/Sydney",
        locale: "en-US",
      });
      expect(dt.offsetNameShort).toBeNull();
      expect(dt.offsetNameLong).toBeNull();
      expect(dt.toFormat("ZZZZ")).toBe("");
      expect(dt.toFormat("ZZZZZ")).toBe("");
      expect(dt.toFormat("yyyy-MM-dd HH:mm ZZZZ")).toBe("2024-04-07 02:30 ");
    } finally {
      spy.mockRestore();
    }
  });

  test("preserves formatting for custom Zones returning non-empty strings and IANAZone", () => {
    const namedSydney = new NamedSydneyZone();
    const dst = DateTime.fromISO("2024-04-07T02:30:00+11:00", {
      zone: namedSydney,
      locale: "en-US",
    });
    const std = DateTime.fromISO("2024-04-07T02:30:00+10:00", {
      zone: namedSydney,
      locale: "en-US",
    });

    expect(dst.offsetNameShort).toBe("AEDT");
    expect(dst.offsetNameLong).toBe("Australian Eastern Daylight Time");
    expect(dst.toFormat("ZZZZ")).toBe("AEDT");
    expect(dst.toFormat("ZZZZZ")).toBe("Australian Eastern Daylight Time");
    expect(dst.toFormat("yyyy-MM-dd HH:mm ZZZZ")).toBe("2024-04-07 02:30 AEDT");

    expect(std.offsetNameShort).toBe("AEST");
    expect(std.offsetNameLong).toBe("Australian Eastern Standard Time");
    expect(std.toFormat("ZZZZ")).toBe("AEST");
    expect(std.toFormat("ZZZZZ")).toBe("Australian Eastern Standard Time");
    expect(std.toFormat("yyyy-MM-dd HH:mm ZZZZ")).toBe("2024-04-07 02:30 AEST");

    for (const [dt, expectedShort] of [
      [dst, "AEDT"],
      [std, "AEST"],
    ]) {
      const parts = dt.toLocaleParts(DateTime.DATETIME_FULL);
      const tzPart = parts.find((p) => p.type === "timeZoneName");
      expect(tzPart).toBeDefined();
      expect(tzPart.value).toBe(expectedShort);
      expect(parts.map((p) => p.value).join("")).toBe(dt.toLocaleString(DateTime.DATETIME_FULL));
    }

    const foldInterval = Interval.fromDateTimes(dst, std).toLocaleString(DateTime.DATETIME_FULL);
    expect(foldInterval).toContain("AEDT");
    expect(foldInterval).toContain("AEST");

    // Custom Zone delegating to IANAZone matches IANAZone identically
    for (const [iso, ianaName] of [
      ["2024-04-07T02:30:00+11:00", "Australia/Sydney"],
      ["2024-04-07T02:30:00+10:00", "Australia/Sydney"],
      ["2024-04-06T23:30:00-03:00", "America/Santiago"],
      ["2024-06-15T14:30:00+10:00", "Australia/Sydney"],
    ]) {
      const wrapped = DateTime.fromISO(iso, {
        zone: new WrappedIANAZone(ianaName),
        locale: "en-US",
      });
      const iana = DateTime.fromISO(iso, { zone: ianaName, locale: "en-US" });

      expect(wrapped.offsetNameShort).toBe(iana.offsetNameShort);
      expect(wrapped.offsetNameLong).toBe(iana.offsetNameLong);
      expect(wrapped.toFormat("ZZZZ")).toBe(iana.toFormat("ZZZZ"));
      expect(wrapped.toFormat("ZZZZZ")).toBe(iana.toFormat("ZZZZZ"));
      expect(wrapped.toFormat("yyyy-MM-dd HH:mm ZZZZ")).toBe(
        iana.toFormat("yyyy-MM-dd HH:mm ZZZZ")
      );
      expect(wrapped.toLocaleString(DateTime.DATETIME_FULL)).toBe(
        iana.toLocaleString(DateTime.DATETIME_FULL)
      );
      expect(wrapped.toLocaleParts(DateTime.DATETIME_FULL)).toEqual(
        iana.toLocaleParts(DateTime.DATETIME_FULL)
      );
    }
  });
});
