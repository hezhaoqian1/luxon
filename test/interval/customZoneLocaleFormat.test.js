/* global test expect describe */

import { DateTime, Interval, Zone } from "../../src/luxon";

class CustomTransitionZone extends Zone {
  get type() {
    return "custom";
  }

  get name() {
    return "Custom/Shift";
  }

  get isUniversal() {
    return false;
  }

  offset(ts) {
    return ts < Date.UTC(2024, 5, 1, 0, 0, 0) ? 120 : 180;
  }

  offsetName(ts, { format } = {}) {
    const isAfter = ts >= Date.UTC(2024, 5, 1, 0, 0, 0);
    if (format === "long") {
      return isAfter ? "Custom Summer Time" : "Custom Standard Time";
    }
    return isAfter ? "CDT" : "CST";
  }

  formatOffset(ts) {
    return this.offset(ts) === 120 ? "+02:00" : "+03:00";
  }

  equals(otherZone) {
    return otherZone.type === "custom" && otherZone.name === this.name;
  }

  get isValid() {
    return true;
  }
}

class CustomFallBackZone extends Zone {
  get type() {
    return "custom-dst";
  }

  get name() {
    return "Custom/FallBack";
  }

  get isUniversal() {
    return false;
  }

  offset(ts) {
    return ts < Date.UTC(2024, 10, 3, 6, 0, 0) ? -240 : -300;
  }

  offsetName(ts, { format } = {}) {
    const isDst = ts < Date.UTC(2024, 10, 3, 6, 0, 0);
    if (format === "long") {
      return isDst ? "Custom Daylight Time" : "Custom Standard Time";
    }
    return isDst ? "CDT" : "CST";
  }

  formatOffset(ts) {
    return this.offset(ts) === -240 ? "-04:00" : "-05:00";
  }

  equals(otherZone) {
    return otherZone.type === "custom-dst" && otherZone.name === this.name;
  }

  get isValid() {
    return true;
  }
}

describe("Interval#toLocaleString with custom Zone subclasses", () => {
  test("shifts range wall times and substitutes start/end offsetName for custom zones", () => {
    const zone = new CustomTransitionZone();
    // 2024-05-31T22:00Z -> 2024-06-01T00:00+02:00 (CST)
    // 2024-06-01T01:00Z -> 2024-06-01T04:00+03:00 (CDT)
    const start = DateTime.fromMillis(Date.UTC(2024, 4, 31, 22, 0), { zone, locale: "en-US" });
    const end = DateTime.fromMillis(Date.UTC(2024, 5, 1, 1, 0), { zone, locale: "en-US" });
    const iv = Interval.fromDateTimes(start, end);

    const formatted = iv.toLocaleString(DateTime.TIME_24_WITH_SHORT_OFFSET);
    expect(formatted).toContain("00:00");
    expect(formatted).toContain("04:00");
    expect(formatted).toContain("CST");
    expect(formatted).toContain("CDT");
    expect(formatted).not.toContain("22:00");
    expect(formatted).not.toContain("UTC");

    // Multi-day interval crossing the custom zone transition renders distinct start/end zone names
    const start2 = DateTime.fromMillis(Date.UTC(2024, 4, 30, 10, 0), { zone, locale: "en-US" }); // May 30 12:00 CST
    const end2 = DateTime.fromMillis(Date.UTC(2024, 5, 2, 10, 0), { zone, locale: "en-US" }); // Jun 2 13:00 CDT
    const iv2 = Interval.fromDateTimes(start2, end2);
    const full = iv2.toLocaleString({
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZoneName: "short",
    });
    expect(full).toContain("12:00");
    expect(full).toContain("13:00");
    expect(full).toContain("CST");
    expect(full).toContain("CDT");
    expect(full).not.toContain("UTC");
  });

  test("handles custom zone DST fall-back folds, backwards wall clocks, locale separators, and empty/same-offset intervals", () => {
    const zone = new CustomFallBackZone();

    // 1. Same-wall-clock 1-hour fall-back fold: 01:30 CDT -> 01:30 CST
    const foldStart = DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), {
      zone,
      locale: "en-US",
    });
    const foldEnd = DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), {
      zone,
      locale: "en-US",
    });
    const foldIv = Interval.fromDateTimes(foldStart, foldEnd);

    expect(foldIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM CDT – November 3, 2024 at 1:30 AM CST"
    );
    expect(foldIv.toLocaleString(DateTime.DATETIME_SHORT)).toMatchIgnoringWeirdSpaces(
      "11/3/2024, 1:30 AM – 11/3/2024, 1:30 AM"
    );
    expect(foldIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
      "1:30 AM – 1:30 AM"
    );
    expect(foldIv.toLocaleString({ timeStyle: "full" })).toMatchIgnoringWeirdSpaces(
      "1:30:00 AM Custom Daylight Time – 1:30:00 AM Custom Standard Time"
    );
    expect(foldIv.toLocaleString({ timeZoneName: "short" })).toMatchIgnoringWeirdSpaces(
      "11/3/2024, CDT – 11/3/2024, CST"
    );
    // Date-only stays collapsed on the same calendar day
    expect(foldIv.toLocaleString(DateTime.DATE_SHORT)).toBe("11/3/2024");

    // 2. Backwards wall-clock across fall-back: 01:45 CDT -> 01:15 CST (30 minutes)
    const backWallIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 45, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 15, 0), { zone, locale: "en-US" })
    );
    expect(backWallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:45 AM CDT – November 3, 2024 at 1:15 AM CST"
    );
    expect(backWallIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
      "1:45 – 1:15 AM"
    );

    // 3. Forward wall-clock across fall-back: 00:30 CDT -> 02:30 CST (3 hours)
    const spanFallIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 4, 30, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 7, 30, 0), { zone, locale: "en-US" })
    );
    expect(spanFallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 12:30 AM CDT – November 3, 2024 at 2:30 AM CST"
    );

    // 4. Locale-native range separators on custom zone fold
    const jaStr = Interval.fromDateTimes(
      foldStart.reconfigure({ locale: "ja-JP" }),
      foldEnd.reconfigure({ locale: "ja-JP" })
    ).toLocaleString(DateTime.DATETIME_FULL);
    expect(jaStr).toContain("～");
    expect(jaStr).toContain("CDT");
    expect(jaStr).toContain("CST");

    const koStr = Interval.fromDateTimes(
      foldStart.reconfigure({ locale: "ko-KR" }),
      foldEnd.reconfigure({ locale: "ko-KR" })
    ).toLocaleString(DateTime.DATETIME_FULL);
    expect(koStr).toContain(" ~ ");
    expect(koStr).toContain("CDT");
    expect(koStr).toContain("CST");

    // 5. Empty custom zone interval stays collapsed to a single instant
    const emptyIv = Interval.fromDateTimes(foldStart, foldStart);
    expect(emptyIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM CDT"
    );

    // 6. Mixed-zone interval (start in custom zone, end in UTC) evaluates in start's custom zone
    const mixedIv = Interval.fromDateTimes(
      foldStart,
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), { zone: "UTC", locale: "en-US" })
    );
    expect(mixedIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM CDT – November 3, 2024 at 1:30 AM CST"
    );

    // 7. Explicit timeZone option overrides custom zone cleanly via IANA path
    expect(
      foldIv.toLocaleString({ ...DateTime.DATETIME_FULL, timeZone: "America/New_York" })
    ).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM EDT – November 3, 2024 at 1:30 AM EST"
    );

    // 8. Same-offset non-transition custom zone interval stays compact
    const compactIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 18, 0, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 20, 0, 0), { zone, locale: "en-US" })
    );
    expect(compactIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024, 1:00 – 3:00 PM CST"
    );
    expect(compactIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
      "1:00 – 3:00 PM"
    );
  });

  test("preserves upstream UTC+4:30 fixed-offset behavior", () => {
    const start = DateTime.fromISO("1982-05-25T09:00Z", { setZone: true }).setZone("UTC+4:30");
    const end = DateTime.fromISO("1983-10-14T13:30Z", { setZone: true });
    expect(Interval.fromDateTimes(start, end).toLocaleString(DateTime.DATETIME_FULL)).toMatch(
      /May 25, 1982.*9:00.*AM UTC.*October 14, 1983.*1:30.*PM UTC/
    );
  });

  test("guards +-MAX_DATE shifted overflow and NaN end offsets without throwing RangeError", () => {
    const MAX_DATE = 8640000000000000;
    const posZone = new CustomTransitionZone();
    const s = DateTime.fromMillis(Date.UTC(2024, 0, 1), { zone: posZone, locale: "en-US" });
    const eMax = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });
    const ivMax = Interval.fromDateTimes(s, eMax);
    expect(ivMax.isValid).toBe(true);
    expect(() => ivMax.toLocaleString(DateTime.DATETIME_FULL)).not.toThrow();

    class NegAtEndZone extends CustomFallBackZone {
      offset(ts) {
        return ts > -MAX_DATE + 3600 * 1000 ? -240 : 0;
      }
    }
    const negAtEnd = new NegAtEndZone();
    const sMin = DateTime.fromMillis(-MAX_DATE + 3600 * 1000, {
      zone: negAtEnd,
      locale: "en-US",
    });
    const eMin = DateTime.fromMillis(-MAX_DATE + 3600 * 1000 * 2, {
      zone: "UTC",
      locale: "en-US",
    });
    const ivMin = Interval.fromDateTimes(sMin, eMin);
    expect(ivMin.isValid).toBe(true);
    expect(() => ivMin.toLocaleString(DateTime.DATETIME_FULL)).not.toThrow();

    class NanEndOffsetZone extends CustomFallBackZone {
      offset(ts) {
        return ts > Date.UTC(2024, 10, 3, 6, 0, 0) ? NaN : -240;
      }
    }
    const nanZone = new NanEndOffsetZone();
    const ivNan = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), { zone: nanZone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), { zone: "UTC", locale: "en-US" })
    );
    expect(() => ivNan.toLocaleString(DateTime.DATETIME_FULL)).not.toThrow();
  });

  test("falls back cleanly to split formatting on pre-PR-#701 runtimes throwing RangeError for backwards shifted ranges", () => {
    const zone = new CustomFallBackZone();
    const backWallIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 45, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 15, 0), { zone, locale: "en-US" })
    );

    const origFormatRangeToParts = Intl.DateTimeFormat.prototype.formatRangeToParts;
    const origFormatRange = Intl.DateTimeFormat.prototype.formatRange;
    try {
      Intl.DateTimeFormat.prototype.formatRangeToParts = function patchedRangeToParts(a, b) {
        if (+a > +b) {
          throw new RangeError("startDate must be <= endDate");
        }
        return origFormatRangeToParts.call(this, a, b);
      };
      expect(backWallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
        "November 3, 2024 at 1:45 AM CDT – November 3, 2024 at 1:15 AM CST"
      );
      expect(backWallIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
        "1:45 AM – 1:15 AM"
      );

      // Degraded runtime lacking formatRangeToParts whose formatRange throws RangeError on a > b
      Intl.DateTimeFormat.prototype.formatRangeToParts = undefined;
      Intl.DateTimeFormat.prototype.formatRange = function patchedRange(a, b) {
        if (+a > +b) {
          throw new RangeError("startDate must be <= endDate");
        }
        return origFormatRange.call(this, a, b);
      };
      expect(backWallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
        "November 3, 2024 at 1:45 AM CDT – November 3, 2024 at 1:15 AM CST"
      );
    } finally {
      Intl.DateTimeFormat.prototype.formatRangeToParts = origFormatRangeToParts;
      Intl.DateTimeFormat.prototype.formatRange = origFormatRange;
    }
  });
});
