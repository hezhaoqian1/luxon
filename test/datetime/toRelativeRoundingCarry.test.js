/* global test expect describe */

import { DateTime, Settings, Zone } from "../../src/luxon";

const Helpers = require("../helpers");

const HOUR_MS = 3600000;
const MINUTE_MS = 60000;
const MAX_DATE = 8.64e15;

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    return fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

class BoundedCustomZone extends Zone {
  constructor(minValidTs, maxValidTs, throwOnUnderflow) {
    super();
    this._minValidTs = minValidTs;
    this._maxValidTs = maxValidTs;
    this._throwOnUnderflow = throwOnUnderflow;
  }
  get type() {
    return "bounded-custom";
  }
  get name() {
    return "BoundedCustom";
  }
  get isUniversal() {
    return false;
  }
  get isValid() {
    return true;
  }
  offset(ts) {
    if (ts < this._minValidTs) {
      if (this._throwOnUnderflow) {
        throw new Error("below domain");
      }
      return NaN;
    }
    if (ts > this._maxValidTs) {
      return NaN;
    }
    return 0;
  }
  offsetName() {
    return "BC";
  }
  formatOffset() {
    return "+00:00";
  }
  equals(other) {
    return other === this;
  }
}

class OneHourDayZone extends Zone {
  constructor(jumpTs) {
    super();
    this._jumpTs = jumpTs;
  }
  get type() {
    return "one-hour-day";
  }
  get name() {
    return "OneHourDay";
  }
  get isUniversal() {
    return false;
  }
  get isValid() {
    return true;
  }
  offset(ts) {
    return ts >= this._jumpTs ? 23 * 60 : 0;
  }
  offsetName() {
    return "OHD";
  }
  formatOffset() {
    return "+00:00";
  }
  equals(other) {
    return other === this;
  }
}

describe("DateTime#toRelative auto-unit rounding carry", () => {
  test("carries rounded overflow into the next unit for seconds, minutes, hours, days, and months in both future and past", () => {
    const base = DateTime.utc(2024, 1, 1, 12, 0, 0, { locale: "en-US" });

    // Seconds -> minutes (+-59.9s)
    const pSec = base.plus({ seconds: 59, milliseconds: 900 });
    const mSec = base.minus({ seconds: 59, milliseconds: 900 });
    expect(pSec.toRelative({ base, rounding: "round" })).toBe("in 1 minute");
    expect(pSec.toRelative({ base, rounding: "ceil" })).toBe("in 1 minute");
    expect(pSec.toRelative({ base, rounding: "expand" })).toBe("in 1 minute");
    expect(pSec.toRelative({ base, rounding: "floor" })).toBe("in 59 seconds");
    expect(pSec.toRelative({ base, rounding: "trunc" })).toBe("in 59 seconds");

    expect(mSec.toRelative({ base, rounding: "round" })).toBe("1 minute ago");
    expect(mSec.toRelative({ base, rounding: "floor" })).toBe("1 minute ago");
    expect(mSec.toRelative({ base, rounding: "expand" })).toBe("1 minute ago");
    expect(mSec.toRelative({ base, rounding: "ceil" })).toBe("59 seconds ago");
    expect(mSec.toRelative({ base, rounding: "trunc" })).toBe("59 seconds ago");

    // 59s + 1ms: expand/ceil carry in future, expand/floor carry in past; round stays 59
    const pSecTiny = base.plus({ seconds: 59, milliseconds: 1 });
    const mSecTiny = base.minus({ seconds: 59, milliseconds: 1 });
    expect(pSecTiny.toRelative({ base, rounding: "round" })).toBe("in 59 seconds");
    expect(pSecTiny.toRelative({ base, rounding: "ceil" })).toBe("in 1 minute");
    expect(pSecTiny.toRelative({ base, rounding: "expand" })).toBe("in 1 minute");
    expect(mSecTiny.toRelative({ base, rounding: "round" })).toBe("59 seconds ago");
    expect(mSecTiny.toRelative({ base, rounding: "floor" })).toBe("1 minute ago");
    expect(mSecTiny.toRelative({ base, rounding: "expand" })).toBe("1 minute ago");

    // Minutes -> hours (+-59m 50s)
    const pMin = base.plus({ minutes: 59, seconds: 50 });
    const mMin = base.minus({ minutes: 59, seconds: 50 });
    expect(pMin.toRelative({ base, rounding: "round" })).toBe("in 1 hour");
    expect(pMin.toRelative({ base, rounding: "ceil" })).toBe("in 1 hour");
    expect(pMin.toRelative({ base, rounding: "expand" })).toBe("in 1 hour");
    expect(pMin.toRelative({ base, rounding: "trunc" })).toBe("in 59 minutes");
    expect(mMin.toRelative({ base, rounding: "round" })).toBe("1 hour ago");
    expect(mMin.toRelative({ base, rounding: "floor" })).toBe("1 hour ago");
    expect(mMin.toRelative({ base, rounding: "expand" })).toBe("1 hour ago");
    expect(mMin.toRelative({ base, rounding: "ceil" })).toBe("59 minutes ago");

    // Hours -> days (+-23h 50m and endOf("day"))
    const pHr = base.plus({ hours: 23, minutes: 50 });
    const mHr = base.minus({ hours: 23, minutes: 50 });
    expect(pHr.toRelative({ base, rounding: "round" })).toBe("in 1 day");
    expect(pHr.toRelative({ base, rounding: "ceil" })).toBe("in 1 day");
    expect(pHr.toRelative({ base, rounding: "expand" })).toBe("in 1 day");
    expect(pHr.toRelative({ base, rounding: "floor" })).toBe("in 23 hours");
    expect(pHr.toRelative({ base, rounding: "trunc" })).toBe("in 23 hours");
    expect(mHr.toRelative({ base, rounding: "round" })).toBe("1 day ago");
    expect(mHr.toRelative({ base, rounding: "floor" })).toBe("1 day ago");
    expect(mHr.toRelative({ base, rounding: "expand" })).toBe("1 day ago");
    expect(mHr.toRelative({ base, rounding: "ceil" })).toBe("23 hours ago");

    const dayStart = DateTime.utc(2024, 6, 1, 0, 0, 0, { locale: "en-US" });
    expect(dayStart.endOf("day").toRelative({ base: dayStart, rounding: "round" })).toBe(
      "in 1 day"
    );
    expect(dayStart.endOf("day").toRelative({ base: dayStart })).toBe("in 23 hours");

    // Months -> years (+-11mo 29d and 11mo 30d 23h 59m 59.9s)
    const pMo = base.plus({ months: 11, days: 29 });
    const mMo = base.minus({ months: 11, days: 29 });
    expect(pMo.toRelative({ base, rounding: "round" })).toBe("in 1 year");
    expect(pMo.toRelative({ base, rounding: "ceil" })).toBe("in 1 year");
    expect(pMo.toRelative({ base, rounding: "expand" })).toBe("in 1 year");
    expect(pMo.toRelative({ base, rounding: "trunc" })).toBe("in 11 months");
    expect(mMo.toRelative({ base, rounding: "round" })).toBe("1 year ago");
    expect(mMo.toRelative({ base, rounding: "floor" })).toBe("1 year ago");
    expect(mMo.toRelative({ base, rounding: "expand" })).toBe("1 year ago");
    expect(mMo.toRelative({ base, rounding: "ceil" })).toBe("11 months ago");

    const yearAlmost = DateTime.utc(2024, 12, 31, 23, 59, 59, 900, { locale: "en-US" });
    const yearStart = DateTime.utc(2024, 1, 1, 0, 0, 0, 0, { locale: "en-US" });
    expect(yearAlmost.toRelative({ base: yearStart, rounding: "round" })).toBe("in 1 year");
  });

  test("never prematurely promotes sub-threshold counts under round, ceil, expand, or floor", () => {
    const base = DateTime.utc(2024, 6, 1, 12, 0, 0, { locale: "en-US" });

    // 7 months must NOT round up to 1 year (7/12 > 0.5)
    expect(base.plus({ months: 7 }).toRelative({ base, rounding: "round" })).toBe("in 7 months");
    expect(base.plus({ months: 7 }).toRelative({ base, rounding: "ceil" })).toBe("in 7 months");
    expect(base.plus({ months: 7 }).toRelative({ base, rounding: "expand" })).toBe("in 7 months");
    expect(base.minus({ months: 7 }).toRelative({ base, rounding: "round" })).toBe("7 months ago");
    expect(base.minus({ months: 7 }).toRelative({ base, rounding: "floor" })).toBe("7 months ago");

    // 1 second must NOT ceil/expand to 1 year or 1 minute
    expect(base.plus({ seconds: 1 }).toRelative({ base, rounding: "ceil" })).toBe("in 1 second");
    expect(base.plus({ seconds: 1 }).toRelative({ base, rounding: "expand" })).toBe("in 1 second");
    expect(base.minus({ seconds: 1 }).toRelative({ base, rounding: "floor" })).toBe("1 second ago");
    expect(base.minus({ seconds: 1 }).toRelative({ base, rounding: "expand" })).toBe(
      "1 second ago"
    );

    // Exact integer 59 seconds / 59 minutes / 23 hours / 11 months must NOT expand
    expect(base.plus({ seconds: 59 }).toRelative({ base, rounding: "expand" })).toBe(
      "in 59 seconds"
    );
    expect(base.plus({ minutes: 59 }).toRelative({ base, rounding: "expand" })).toBe(
      "in 59 minutes"
    );
    expect(base.plus({ hours: 23 }).toRelative({ base, rounding: "expand" })).toBe("in 23 hours");
    expect(base.plus({ months: 11 }).toRelative({ base, rounding: "expand" })).toBe("in 11 months");

    // Mid-range values stay in their natural unit
    expect(base.plus({ hours: 15 }).toRelative({ base, rounding: "round" })).toBe("in 15 hours");
    expect(base.plus({ minutes: 40 }).toRelative({ base, rounding: "round" })).toBe(
      "in 40 minutes"
    );
  });

  test("carries days -> months accurately across 28, 29, 30, 31-day months and month-end clamping", () => {
    // 28-day non-leap Feb 2023
    const feb2023 = DateTime.utc(2023, 2, 1, 0, 0, 0, { locale: "en-US" });
    expect(
      feb2023.plus({ days: 27, hours: 20 }).toRelative({ base: feb2023, rounding: "round" })
    ).toBe("in 1 month");

    // 29-day leap Feb 2024: 27d20h -> 28 days (< 29), 28d20h -> 1 month
    const feb2024 = DateTime.utc(2024, 2, 1, 0, 0, 0, { locale: "en-US" });
    expect(
      feb2024.plus({ days: 27, hours: 20 }).toRelative({ base: feb2024, rounding: "round" })
    ).toBe("in 28 days");
    expect(
      feb2024.plus({ days: 28, hours: 20 }).toRelative({ base: feb2024, rounding: "round" })
    ).toBe("in 1 month");

    // 30-day April 2024
    const apr2024 = DateTime.utc(2024, 4, 1, 0, 0, 0, { locale: "en-US" });
    expect(
      apr2024.plus({ days: 29, hours: 20 }).toRelative({ base: apr2024, rounding: "round" })
    ).toBe("in 1 month");

    // 31-day Jan 2024: 29d20h -> 30 days (< 31), 30d20h -> 1 month
    const jan2024 = DateTime.utc(2024, 1, 1, 0, 0, 0, { locale: "en-US" });
    expect(
      jan2024.plus({ days: 29, hours: 20 }).toRelative({ base: jan2024, rounding: "round" })
    ).toBe("in 30 days");
    expect(
      jan2024.plus({ days: 30, hours: 20 }).toRelative({ base: jan2024, rounding: "round" })
    ).toBe("in 1 month");

    // Month-end clamping: Jan 31 + 28d23h (leap 2024 -> 1 month is 29 days to Feb 29)
    const jan31 = DateTime.utc(2024, 1, 31, 0, 0, 0, { locale: "en-US" });
    const feb28Late = DateTime.utc(2024, 2, 28, 23, 0, 0, { locale: "en-US" });
    expect(feb28Late.toRelative({ base: jan31, rounding: "round" })).toBe("in 1 month");
    const feb29 = DateTime.utc(2024, 2, 29, 0, 0, 0, { locale: "en-US" });
    const jan31Plus1h = DateTime.utc(2024, 1, 31, 1, 0, 0, { locale: "en-US" });
    expect(jan31Plus1h.toRelative({ base: feb29, rounding: "round" })).toBe("1 month ago");
  });

  test("respects exact DST day lengths (22h, 23h, 23.5h, 24.5h, 25h, 26h) and hole-time anchors", () => {
    // America/New_York 23h spring-forward day (2024-03-10)
    const nySpring = DateTime.fromISO("2024-03-10T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(
      nySpring.plus({ hours: 22, minutes: 50 }).toRelative({ base: nySpring, rounding: "round" })
    ).toBe("in 1 day");
    expect(
      nySpring.plus({ hours: 22, minutes: 50 }).toRelative({ base: nySpring, rounding: "ceil" })
    ).toBe("in 1 day");
    expect(
      nySpring.plus({ hours: 22, minutes: 50 }).toRelative({ base: nySpring, rounding: "expand" })
    ).toBe("in 1 day");
    expect(
      nySpring.plus({ hours: 22, minutes: 50 }).toRelative({ base: nySpring, rounding: "floor" })
    ).toBe("in 22 hours");
    expect(
      nySpring.plus({ hours: 22, minutes: 50 }).toRelative({ base: nySpring, rounding: "trunc" })
    ).toBe("in 22 hours");
    expect(
      nySpring.plus({ hours: 21, minutes: 50 }).toRelative({ base: nySpring, rounding: "round" })
    ).toBe("in 22 hours");

    // Past across 23h spring-forward day
    const nyAfterSpring = DateTime.fromISO("2024-03-11T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const nyTenPast = nySpring.plus({ minutes: 10 });
    expect(nyTenPast.toRelative({ base: nyAfterSpring, rounding: "round" })).toBe("1 day ago");
    expect(nyTenPast.toRelative({ base: nyAfterSpring, rounding: "floor" })).toBe("1 day ago");
    expect(nyTenPast.toRelative({ base: nyAfterSpring, rounding: "expand" })).toBe("1 day ago");
    expect(nyTenPast.toRelative({ base: nyAfterSpring, rounding: "ceil" })).toBe("22 hours ago");

    // America/New_York 25h fall-back day (2024-11-03): 23h50m -> 24h (< 25h!), 24h50m -> 1 day
    const nyFall = DateTime.fromISO("2024-11-03T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(
      nyFall.plus({ hours: 23, minutes: 50 }).toRelative({ base: nyFall, rounding: "round" })
    ).toBe("in 24 hours");
    expect(
      nyFall.plus({ hours: 23, minutes: 50 }).toRelative({ base: nyFall, rounding: "ceil" })
    ).toBe("in 24 hours");
    expect(
      nyFall.plus({ hours: 23, minutes: 50 }).toRelative({ base: nyFall, rounding: "expand" })
    ).toBe("in 24 hours");
    expect(
      nyFall.plus({ hours: 24, minutes: 50 }).toRelative({ base: nyFall, rounding: "round" })
    ).toBe("in 1 day");
    expect(
      nyFall.plus({ hours: 24, minutes: 50 }).toRelative({ base: nyFall, rounding: "trunc" })
    ).toBe("in 24 hours");

    const nyAfterFall = DateTime.fromISO("2024-11-04T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(
      nyAfterFall
        .minus({ hours: 23, minutes: 50 })
        .toRelative({ base: nyAfterFall, rounding: "round" })
    ).toBe("24 hours ago");
    expect(
      nyAfterFall
        .minus({ hours: 24, minutes: 50 })
        .toRelative({ base: nyAfterFall, rounding: "round" })
    ).toBe("1 day ago");

    // Australia/Lord_Howe 23.5h spring (2024-10-06) & 24.5h fall (2024-04-07)
    const lhSpring = DateTime.fromISO("2024-10-06T00:00:00", {
      zone: "Australia/Lord_Howe",
      locale: "en-US",
    });
    expect(
      lhSpring.plus({ hours: 23, minutes: 20 }).toRelative({ base: lhSpring, rounding: "round" })
    ).toBe("in 23 hours");
    expect(
      lhSpring.plus({ hours: 23, minutes: 20 }).toRelative({ base: lhSpring, rounding: "ceil" })
    ).toBe("in 1 day");
    expect(
      lhSpring
        .plus({ hours: 23, minutes: 29, seconds: 50 })
        .toRelative({ base: lhSpring, round: false, rounding: "round" })
    ).toBe("in 1 day");

    const lhFall = DateTime.fromISO("2024-04-07T00:00:00", {
      zone: "Australia/Lord_Howe",
      locale: "en-US",
    });
    expect(
      lhFall.plus({ hours: 23, minutes: 50 }).toRelative({ base: lhFall, rounding: "round" })
    ).toBe("in 24 hours");
    expect(
      lhFall.plus({ hours: 24, minutes: 20 }).toRelative({ base: lhFall, rounding: "round" })
    ).toBe("in 24 hours");
    expect(
      lhFall.plus({ hours: 24, minutes: 20 }).toRelative({ base: lhFall, rounding: "ceil" })
    ).toBe("in 1 day");
    expect(
      lhFall
        .plus({ hours: 24, minutes: 29, seconds: 50 })
        .toRelative({ base: lhFall, round: false, rounding: "round" })
    ).toBe("in 1 day");

    // Antarctica/Troll 22h spring (2024-03-31) & 26h fall (2024-10-27)
    const trollSpring = DateTime.fromISO("2024-03-31T00:00:00", {
      zone: "Antarctica/Troll",
      locale: "en-US",
    });
    expect(
      trollSpring
        .plus({ hours: 21, minutes: 50 })
        .toRelative({ base: trollSpring, rounding: "round" })
    ).toBe("in 1 day");

    const trollFall = DateTime.fromISO("2024-10-27T00:00:00", {
      zone: "Antarctica/Troll",
      locale: "en-US",
    });
    expect(
      trollFall.plus({ hours: 24, minutes: 50 }).toRelative({ base: trollFall, rounding: "round" })
    ).toBe("in 25 hours");
    expect(
      trollFall.plus({ hours: 25, minutes: 50 }).toRelative({ base: trollFall, rounding: "round" })
    ).toBe("in 1 day");

    // Spring-forward hole-time anchor: 2024-03-09T02:30 + 1 day snaps to 2024-03-10T03:30 (24h!)
    const nyHoleAnchor = DateTime.fromISO("2024-03-09T02:30:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(
      nyHoleAnchor
        .plus({ hours: 22, minutes: 50 })
        .toRelative({ base: nyHoleAnchor, rounding: "round" })
    ).toBe("in 23 hours");
    expect(
      nyHoleAnchor
        .plus({ hours: 23, minutes: 50 })
        .toRelative({ base: nyHoleAnchor, rounding: "round" })
    ).toBe("in 1 day");
  });

  test("handles round: false carry without false promotion from fractional calendar approximations", () => {
    const base = DateTime.utc(2024, 6, 1, 12, 0, 0, { locale: "en-US" });

    expect(
      base
        .plus({ seconds: 59, milliseconds: 995 })
        .toRelative({ base, round: false, rounding: "round" })
    ).toBe("in 1 minute");
    expect(
      base
        .plus({ seconds: 59, milliseconds: 994 })
        .toRelative({ base, round: false, rounding: "round" })
    ).toBe("in 59.99 seconds");
    expect(
      base
        .plus({ seconds: 59, milliseconds: 991 })
        .toRelative({ base, round: false, rounding: "ceil" })
    ).toBe("in 1 minute");
    expect(
      base
        .minus({ seconds: 59, milliseconds: 991 })
        .toRelative({ base, round: false, rounding: "floor" })
    ).toBe("1 minute ago");
    expect(
      base
        .plus({ hours: 23, minutes: 59, seconds: 59 })
        .toRelative({ base, round: false, rounding: "round" })
    ).toBe("in 1 day");
    expect(
      base
        .plus({ hours: 23, minutes: 59, seconds: 59 })
        .toRelative({ base, round: false, rounding: "trunc" })
    ).toBe("in 23.99 hours");

    // Anti-overshoot: 2024-03-01 + 11mo 27d 14h -> 11.9857 months -> rounds to 11.99 months (< 12)
    // Must stay "in 11.99 months", NOT wrongly carry because 0.99 * 30d > 28d in Feb!
    const mar1 = DateTime.utc(2024, 3, 1, 0, 0, 0, { locale: "en-US" });
    const feb28 = DateTime.utc(2025, 2, 28, 14, 0, 0, { locale: "en-US" });
    expect(feb28.toRelative({ base: mar1, round: false, rounding: "round" })).toBe(
      "in 11.99 months"
    );

    // Anti-overshoot: 2024-02-11[America/New_York] ending on 23h DST spring-forward day (Mar 10->11)
    // 28d 22h 40m = 28.9855 days -> rounds to 28.99 days (< 29), must NOT carry to 1 month!
    const feb11Ny = DateTime.fromISO("2024-02-11T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const mar10Late = DateTime.fromISO("2024-03-10T23:40:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(mar10Late.toRelative({ base: feb11Ny, round: false, rounding: "round" })).toBe(
      "in 28.99 days"
    );
    const mar10Almost = DateTime.fromISO("2024-03-10T23:55:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(mar10Almost.toRelative({ base: feb11Ny, round: false, rounding: "round" })).toBe(
      "in 1 month"
    );
  });

  test("never carries single explicit unit, and carries custom unit arrays strictly within allowed units", () => {
    const base = DateTime.utc(2024, 1, 1, 0, 0, 0, { locale: "en-US" });

    // Single explicit unit must remain in the requested unit
    expect(
      base
        .plus({ seconds: 59, milliseconds: 900 })
        .toRelative({ base, unit: "seconds", rounding: "round" })
    ).toBe("in 60 seconds");
    expect(
      base.plus({ hours: 23, minutes: 50 }).toRelative({ base, unit: "hours", rounding: "round" })
    ).toBe("in 24 hours");
    expect(
      base.plus({ months: 11, days: 29 }).toRelative({ base, unit: "months", rounding: "round" })
    ).toBe("in 12 months");
    expect(
      base
        .plus({ seconds: 59, milliseconds: 900 })
        .toRelative({ base, unit: ["seconds"], rounding: "round" })
    ).toBe("in 60 seconds");

    // Subset unit array ["days", "hours", "minutes"]
    const dhm = ["days", "hours", "minutes"];
    expect(
      base.plus({ minutes: 59, seconds: 50 }).toRelative({ base, unit: dhm, rounding: "round" })
    ).toBe("in 1 hour");
    expect(
      base.plus({ hours: 23, minutes: 50 }).toRelative({ base, unit: dhm, rounding: "round" })
    ).toBe("in 1 day");
    // "months" is not in dhm, so 30d23h rounds to 31 days without carrying to months
    expect(
      base.plus({ days: 30, hours: 23 }).toRelative({ base, unit: dhm, rounding: "round" })
    ).toBe("in 31 days");

    // Full unit array with quarters & weeks
    const full = ["years", "quarters", "months", "weeks", "days"];
    expect(
      base.plus({ days: 6, hours: 23 }).toRelative({ base, unit: full, rounding: "round" })
    ).toBe("in 1 week");
    expect(
      base.plus({ months: 2, days: 29 }).toRelative({ base, unit: full, rounding: "round" })
    ).toBe("in 1 quarter");
    expect(
      base
        .plus({ quarters: 3, months: 2, days: 29 })
        .toRelative({ base, unit: full, rounding: "round" })
    ).toBe("in 1 year");

    // Weeks -> months: 28-day Feb 2023 carries 4 weeks -> 1 month; 29-day leap Feb 2024 stays 4 weeks
    const feb2023 = DateTime.utc(2023, 2, 1, 0, 0, 0, { locale: "en-US" });
    const feb2024 = DateTime.utc(2024, 2, 1, 0, 0, 0, { locale: "en-US" });
    expect(
      feb2023
        .plus({ weeks: 3, days: 6, hours: 23 })
        .toRelative({ base: feb2023, unit: full, rounding: "round" })
    ).toBe("in 1 month");
    expect(
      feb2024
        .plus({ weeks: 3, days: 6, hours: 23 })
        .toRelative({ base: feb2024, unit: full, rounding: "round" })
    ).toBe("in 4 weeks");

    // Skipped intermediate units: ["days", "minutes"] and ["years", "days"]
    expect(
      base
        .plus({ hours: 23, minutes: 59, seconds: 50 })
        .toRelative({ base, unit: ["days", "minutes"], rounding: "round" })
    ).toBe("in 1 day");
    expect(
      base
        .plus({ days: 365, hours: 23 })
        .toRelative({ base, unit: ["years", "days"], rounding: "round" })
    ).toBe("in 1 year");
    expect(
      base
        .plus({ days: 364, hours: 23 })
        .toRelative({ base, unit: ["years", "days"], rounding: "round" })
    ).toBe("in 365 days");
    const y2023 = DateTime.utc(2023, 1, 1, 0, 0, 0, { locale: "en-US" });
    expect(
      y2023
        .plus({ days: 364, hours: 23 })
        .toRelative({ base: y2023, unit: ["years", "days"], rounding: "round" })
    ).toBe("in 1 year");

    // Out-of-order / duplicate unit arrays never demote or crash
    expect(
      base
        .plus({ hours: 1, minutes: 50 })
        .toRelative({ base, unit: ["minutes", "hours"], rounding: "round" })
    ).toBe("in 110 minutes");
    expect(
      base
        .plus({ seconds: 59, milliseconds: 900 })
        .toRelative({ base, unit: ["minutes", "days", "seconds"], rounding: "round" })
    ).toBe("in 1 minute");
    expect(
      base
        .plus({ hours: 2, minutes: 50 })
        .toRelative({ base, unit: ["hours", "hours"], rounding: "round" })
    ).toBe("in 3 hours");
  });

  test("preserves locale, style, +-MAX_DATE safety under throwOnInvalid, and custom zones including cascading carry", () => {
    const baseFr = DateTime.utc(2024, 6, 1, 12, 0, 0, { locale: "fr" });
    const frOneMin = new Intl.RelativeTimeFormat("fr", { numeric: "always" }).format(1, "minutes");
    expect(
      baseFr.plus({ seconds: 59, milliseconds: 900 }).toRelative({
        base: baseFr,
        rounding: "round",
      })
    ).toBe(frOneMin);

    const baseEn = DateTime.utc(2024, 6, 1, 12, 0, 0, { locale: "en-US" });
    expect(
      baseEn.plus({ seconds: 59, milliseconds: 900 }).toRelative({
        base: baseEn,
        rounding: "round",
        style: "short",
      })
    ).toBe("in 1 min.");

    // +MAX_DATE boundary: earlier + 1 day overflows +MAX_DATE; 400y fallback computes span cleanly
    const nearMaxStart = DateTime.fromMillis(MAX_DATE - 23 * HOUR_MS - 50 * MINUTE_MS, {
      zone: "UTC",
      locale: "en-US",
    });
    const maxEnd = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });

    // Bounded custom zones returning NaN or throwing on -400y span probe degrade safely
    const baseTs = Date.UTC(2024, 6, 1, 0, 0, 0);
    const boundedNanZone = new BoundedCustomZone(
      baseTs - HOUR_MS,
      baseTs + 23 * HOUR_MS + 55 * MINUTE_MS,
      false
    );
    const boundedThrowZone = new BoundedCustomZone(
      baseTs - HOUR_MS,
      baseTs + 23 * HOUR_MS + 55 * MINUTE_MS,
      true
    );
    const bnStart = DateTime.fromMillis(baseTs, { zone: boundedNanZone, locale: "en-US" });
    const bnEnd = DateTime.fromMillis(baseTs + 23 * HOUR_MS + 50 * MINUTE_MS, {
      zone: boundedNanZone,
      locale: "en-US",
    });
    const btStart = DateTime.fromMillis(baseTs, { zone: boundedThrowZone, locale: "en-US" });
    const btEnd = DateTime.fromMillis(baseTs + 23 * HOUR_MS + 50 * MINUTE_MS, {
      zone: boundedThrowZone,
      locale: "en-US",
    });

    // Custom 1-hour-day zone exercises multi-step cascading carry (59m50s -> 60m -> 1h -> 1 day!)
    const oneHrZone = new OneHourDayZone(baseTs + 30 * MINUTE_MS);
    const ohStart = DateTime.fromMillis(baseTs, { zone: oneHrZone, locale: "en-US" });
    const ohEnd = DateTime.fromMillis(baseTs + 59 * MINUTE_MS + 50000, {
      zone: oneHrZone,
      locale: "en-US",
    });

    for (const throwFlag of [false, true]) {
      withThrowOnInvalid(throwFlag, () => {
        expect(maxEnd.toRelative({ base: nearMaxStart, rounding: "round" })).toBe("in 1 day");
        expect(nearMaxStart.toRelative({ base: maxEnd, rounding: "round" })).toBe("1 day ago");
        expect(bnEnd.toRelative({ base: bnStart, rounding: "round" })).toBe("in 24 hours");
        expect(btEnd.toRelative({ base: btStart, rounding: "round" })).toBe("in 24 hours");
        expect(ohEnd.toRelative({ base: ohStart, rounding: "round" })).toBe("in 1 day");
        // Sub-1 fallback carry: 45m = 0.75h = 0.75d in 1-hour-day zone carries 1h -> 1 day
        const ohSubHour = DateTime.fromMillis(baseTs + 45 * MINUTE_MS, {
          zone: oneHrZone,
          locale: "en-US",
        });
        expect(
          ohSubHour.toRelative({ base: ohStart, unit: ["days", "hours"], rounding: "round" })
        ).toBe("in 1 day");
        expect(
          ohStart.toRelative({ base: ohSubHour, unit: ["days", "hours"], rounding: "round" })
        ).toBe("1 day ago");
      });
    }
  });

  test("interacts cleanly with singular/mixed-case unit arrays, cross-zone DST bases, dateline skip days, and IEEE-754 snapping", () => {
    // Singular & mixed-case unit arrays + cross-zone UTC base on 23h NY spring-forward and 25h NY fall-back
    const nySpring = DateTime.fromISO("2024-03-10T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    for (const units of [
      ["day", "hour"],
      ["Day", "Hour"],
      ["DAY", "hour", "Minute"],
    ]) {
      expect(
        nySpring
          .plus({ hours: 22, minutes: 50 })
          .toRelative({ base: nySpring.toUTC(), unit: units, rounding: "round" })
      ).toBe("in 1 day");
      expect(
        nySpring.toRelative({
          base: nySpring.plus({ hours: 22, minutes: 50 }).toUTC(),
          unit: units,
          rounding: "round",
        })
      ).toBe("1 day ago");
    }
    expect(
      nySpring
        .plus({ minutes: 59, seconds: 50 })
        .toRelative({ base: nySpring.toUTC(), unit: ["Day", "Hour", "Minute"], rounding: "round" })
    ).toBe("in 1 hour");
    expect(
      nySpring
        .plus({ seconds: 45 })
        .toRelative({ base: nySpring.toUTC(), unit: ["Day", "Hour", "Minute"], rounding: "round" })
    ).toBe("in 1 minute");

    const nyFall = DateTime.fromISO("2024-11-03T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    for (const units of [
      ["day", "hour"],
      ["Day", "Hour"],
    ]) {
      expect(
        nyFall
          .plus({ hours: 23, minutes: 50 })
          .toRelative({ base: nyFall.toUTC(), unit: units, rounding: "round" })
      ).toBe("in 24 hours");
      expect(
        nyFall
          .plus({ hours: 24, minutes: 50 })
          .toRelative({ base: nyFall.toUTC(), unit: units, rounding: "round" })
      ).toBe("in 1 day");
    }

    // Southern Hemisphere 23h spring-forward & 25h fall-back (Australia/Sydney) with mixed-case units
    const sydSpring = DateTime.fromISO("2024-10-06T00:00:00", {
      zone: "Australia/Sydney",
      locale: "en-US",
    });
    expect(
      sydSpring
        .plus({ hours: 22, minutes: 50 })
        .toRelative({ base: sydSpring.toUTC(), unit: ["DAY", "HOUR"], rounding: "round" })
    ).toBe("in 1 day");
    expect(
      sydSpring.toRelative({
        base: sydSpring.plus({ hours: 22, minutes: 50 }).toUTC(),
        unit: ["DAY", "HOUR"],
        rounding: "round",
      })
    ).toBe("1 day ago");
    const sydFall = DateTime.fromISO("2024-04-07T00:00:00", {
      zone: "Australia/Sydney",
      locale: "en-US",
    });
    expect(
      sydFall
        .plus({ hours: 23, minutes: 50 })
        .toRelative({ base: sydFall.toUTC(), unit: ["Day", "Hour"], rounding: "round" })
    ).toBe("in 24 hours");
    expect(
      sydFall
        .plus({ hours: 24, minutes: 50 })
        .toRelative({ base: sydFall.toUTC(), unit: ["Day", "Hour"], rounding: "round" })
    ).toBe("in 1 day");

    // Southern Hemisphere 23.5h Lord Howe spring-forward + cross-zone + round: false + exact half-hundredth
    const lhSpring = DateTime.fromISO("2024-10-06T00:00:00", {
      zone: "Australia/Lord_Howe",
      locale: "en-US",
    });
    for (const units of [
      ["day", "hour"],
      ["Day", "Hour"],
    ]) {
      expect(
        lhSpring.plus({ hours: 23, minutes: 29, seconds: 42 }).toRelative({
          base: lhSpring.toUTC(),
          unit: units,
          round: false,
          rounding: "round",
        })
      ).toBe("in 1 day");
    }

    // Invalid / unsupported relative units still throw InvalidUnitError with rounding carry
    expect(() =>
      nySpring
        .plus({ milliseconds: 900 })
        .toRelative({ base: nySpring, unit: ["Day", "millisecond"], rounding: "round" })
    ).toThrow(/Invalid unit/);
    expect(() =>
      nySpring
        .plus({ milliseconds: 900 })
        .toRelative({ base: nySpring, unit: ["Day", "milliseconds"], rounding: "round" })
    ).toThrow(/Invalid unit/);
    expect(() =>
      nySpring
        .plus({ hours: 22, minutes: 50 })
        .toRelative({ base: nySpring, unit: ["constructor", "Day"], rounding: "round" })
    ).toThrow(/Invalid unit/);

    // Dateline skip day (Pacific/Apia 2011-12-30 skipped): finite span, symmetric carry
    const apia = DateTime.fromISO("2011-12-29T12:00:00", {
      zone: "Pacific/Apia",
      locale: "en-US",
    });
    const apiaAlmost = apia.plus({ hours: 23, minutes: 50 });
    expect(apiaAlmost.toRelative({ base: apia.toUTC(), rounding: "round" })).toBe("in 1 day");
    expect(apia.toRelative({ base: apiaAlmost.toUTC(), rounding: "round" })).toBe("1 day ago");
    expect(apiaAlmost.toRelative({ base: apia.toUTC(), rounding: "trunc" })).toBe("in 23 hours");
  });

  Helpers.withoutRTF("carries cleanly in the withoutRTF English fallback", () => {
    const base = DateTime.utc(2024, 6, 1, 12, 0, 0);
    expect(
      base.plus({ seconds: 59, milliseconds: 900 }).toRelative({ base, rounding: "round" })
    ).toBe("in 1 minute");
    expect(base.minus({ hours: 23, minutes: 50 }).toRelative({ base, rounding: "round" })).toBe(
      "1 day ago"
    );
    expect(
      base
        .plus({ hours: 23, minutes: 50 })
        .toRelative({ base, unit: ["Day", "Hour"], rounding: "round" })
    ).toBe("in 1 day");
  });
});
