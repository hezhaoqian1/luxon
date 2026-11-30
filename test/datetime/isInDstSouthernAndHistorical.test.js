/* global test expect describe */

import { DateTime, FixedOffsetZone, IANAZone, Settings, Zone } from "../../src/luxon";

const MAX_DATE = 8.64e15;
const DAY_MS = 86400000;

function withThrowOnInvalid(val, fn) {
  const prev = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    return fn();
  } finally {
    Settings.throwOnInvalid = prev;
  }
}

class CustomNorthernZone extends Zone {
  constructor() {
    super();
    this.offsetCalls = 0;
  }

  get type() {
    return "custom";
  }

  get name() {
    return "Custom/Northern";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offsetName() {
    return "CNZ";
  }

  formatOffset() {
    return "+00:00";
  }

  offset(ts) {
    this.offsetCalls += 1;
    const d = new Date(ts);
    const m = d.getUTCMonth();
    return m >= 3 && m <= 8 ? 60 : 0;
  }

  equals(other) {
    return other instanceof CustomNorthernZone;
  }
}

class CustomSouthernZone extends Zone {
  get type() {
    return "custom";
  }

  get name() {
    return "Custom/Southern";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offsetName() {
    return "CSZ";
  }

  formatOffset() {
    return "-03:00";
  }

  offset(ts) {
    const m = new Date(ts).getUTCMonth();
    // DST from October through April (inclusive); standard in May through September
    return m >= 4 && m <= 8 ? -240 : -180;
  }

  equals(other) {
    return other instanceof CustomSouthernZone;
  }
}

class CustomSubHourTransitionZone extends Zone {
  constructor(startTs, endTs) {
    super();
    this.startTs = startTs;
    this.endTs = endTs;
  }

  get type() {
    return "custom";
  }

  get name() {
    return "Custom/SubHour";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offsetName() {
    return "CSH";
  }

  formatOffset() {
    return "+00:00";
  }

  offset(ts) {
    return ts >= this.startTs && ts < this.endTs ? 45 : 0;
  }

  equals(other) {
    return other instanceof CustomSubHourTransitionZone;
  }
}

class CustomNanRangeZone extends Zone {
  get type() {
    return "custom";
  }

  get name() {
    return "Custom/NanRange";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offsetName() {
    return "CNR";
  }

  formatOffset() {
    return "+00:00";
  }

  offset(ts) {
    const y = new Date(ts).getUTCFullYear();
    if (y < 2020 || y > 2025) {
      return NaN;
    }
    return 0;
  }

  equals(other) {
    return other instanceof CustomNanRangeZone;
  }
}

describe("DateTime#isInDST Southern Hemisphere, Ramadan, and historical transitions", () => {
  test("does not flip mid-month in America/Santiago 2017 (May fall-back)", () => {
    // Transition in 2017 was May 14 03:00Z (-180 -> -240) and Aug 13 04:00Z (-240 -> -180)
    expect(DateTime.fromISO("2017-01-13T12:00:00", { zone: "America/Santiago" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromISO("2017-01-14T12:00:00", { zone: "America/Santiago" }).isInDST).toBe(
      true
    );

    // Every day of January 2017 must consistently report isInDST === true
    for (let day = 1; day <= 31; day++) {
      const dt = DateTime.fromObject(
        { year: 2017, month: 1, day, hour: 12 },
        { zone: "America/Santiago" }
      );
      expect(dt.isInDST).toBe(true);
    }

    // Exact transition boundaries in May and August 2017
    const mayFallBack = Date.UTC(2017, 4, 14, 3, 0, 0);
    expect(DateTime.fromMillis(mayFallBack - 1, { zone: "America/Santiago" }).isInDST).toBe(true);
    expect(DateTime.fromMillis(mayFallBack, { zone: "America/Santiago" }).isInDST).toBe(false);

    const augSpringForward = Date.UTC(2017, 7, 13, 4, 0, 0);
    expect(DateTime.fromMillis(augSpringForward - 1, { zone: "America/Santiago" }).isInDST).toBe(
      false
    );
    expect(DateTime.fromMillis(augSpringForward, { zone: "America/Santiago" }).isInDST).toBe(true);
  });

  test("has no mid-month flips in Pacific/Easter, America/Coyhaique, America/Punta_Arenas, and Antarctica/Palmer", () => {
    // Pacific/Easter 2017 (May 14 fall-back)
    expect(DateTime.fromISO("2017-01-13T12:00:00", { zone: "Pacific/Easter" }).isInDST).toBe(true);
    expect(DateTime.fromISO("2017-01-14T12:00:00", { zone: "Pacific/Easter" }).isInDST).toBe(true);
    expect(DateTime.fromISO("2017-06-15T12:00:00", { zone: "Pacific/Easter" }).isInDST).toBe(false);

    // Antarctica/Palmer 2011 (May 8 fall-back)
    expect(DateTime.fromISO("2011-01-07T12:00:00", { zone: "Antarctica/Palmer" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromISO("2011-01-08T12:00:00", { zone: "Antarctica/Palmer" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromISO("2011-06-15T12:00:00", { zone: "Antarctica/Palmer" }).isInDST).toBe(
      false
    );

    // America/Punta_Arenas 2016: constant offset in Jan 2016 must not flip between Jan 14 and Jan 15
    const paJan14 = DateTime.fromISO("2016-01-14T12:00:00", { zone: "America/Punta_Arenas" });
    const paJan15 = DateTime.fromISO("2016-01-15T12:00:00", { zone: "America/Punta_Arenas" });
    expect(paJan14.isInDST).toBe(paJan15.isInDST);
    expect(DateTime.fromISO("2016-12-15T12:00:00", { zone: "America/Punta_Arenas" }).isInDST).toBe(
      false
    );

    if (IANAZone.isValidZone("America/Coyhaique")) {
      expect(DateTime.fromISO("2017-01-13T12:00:00", { zone: "America/Coyhaique" }).isInDST).toBe(
        true
      );
      expect(DateTime.fromISO("2017-01-14T12:00:00", { zone: "America/Coyhaique" }).isInDST).toBe(
        true
      );
      expect(DateTime.fromISO("2024-12-15T12:00:00", { zone: "America/Coyhaique" }).isInDST).toBe(
        false
      );
    }
  });

  test("handles Africa/Casablanca and Africa/El_Aaiun Ramadan transitions in 2019-2026 without mid-month flips", () => {
    for (const zone of ["Africa/Casablanca", "Africa/El_Aaiun"]) {
      // 2019 (Ramadan May 5 - Jun 9): no flip between Jan 4 and Jan 5
      expect(DateTime.fromISO("2019-01-04T12:00:00", { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO("2019-01-05T12:00:00", { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO("2019-05-15T12:00:00", { zone }).isInDST).toBe(false);

      // 2021-2022: no mid-month flip in Jan
      expect(DateTime.fromISO("2021-01-15T12:00:00", { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO("2021-01-17T12:00:00", { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO("2022-01-07T12:00:00", { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO("2022-01-09T12:00:00", { zone }).isInDST).toBe(true);

      // 2024 (Ramadan Mar 10 - Apr 14, wholly outside Jan 1 and May)
      expect(DateTime.fromISO("2024-01-15T12:00:00", { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO("2024-03-15T12:00:00", { zone }).isInDST).toBe(false);
      expect(DateTime.fromISO("2024-06-15T12:00:00", { zone }).isInDST).toBe(true);

      // Exact Ramadan boundaries in 2024
      const ramadanStart = Date.UTC(2024, 2, 10, 2, 0, 0);
      const ramadanEnd = Date.UTC(2024, 3, 14, 2, 0, 0);
      expect(DateTime.fromMillis(ramadanStart - 1, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(ramadanStart, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(ramadanEnd - 1, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(ramadanEnd, { zone }).isInDST).toBe(true);

      // 2025-2026 Ramadan in Feb/Mar/Apr
      expect(DateTime.fromISO("2025-03-15T12:00:00", { zone }).isInDST).toBe(false);
      expect(DateTime.fromISO("2025-06-15T12:00:00", { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO("2026-03-01T12:00:00", { zone }).isInDST).toBe(false);
      expect(DateTime.fromISO("2026-06-15T12:00:00", { zone }).isInDST).toBe(true);
    }
  });

  test("handles America/Scoresbysund 2024 Greenland Summer Time across its no-jump standard-offset shift", () => {
    const zone = "America/Scoresbysund";
    // 2024-01-15: East Greenland Standard Time (-01:00)
    expect(DateTime.fromISO("2024-01-15T12:00:00", { zone }).isInDST).toBe(false);
    // 2024-06-15: Greenland Summer Time (-01:00, falls back to -02:00 on 2024-10-27)
    expect(DateTime.fromISO("2024-06-15T12:00:00", { zone }).isInDST).toBe(true);

    // Exact fall-back boundary on 2024-10-27T01:00:00Z (-60 -> -120)
    const octFallBack = Date.UTC(2024, 9, 27, 1, 0, 0);
    expect(DateTime.fromMillis(octFallBack - 1, { zone }).isInDST).toBe(true);
    expect(DateTime.fromMillis(octFallBack, { zone }).isInDST).toBe(false);

    // 2024-11-15: Greenland Standard Time (-02:00)
    expect(DateTime.fromISO("2024-11-15T12:00:00", { zone }).isInDST).toBe(false);
    // 2025-06-15: Greenland Summer Time (-01:00)
    expect(DateTime.fromISO("2025-06-15T12:00:00", { zone }).isInDST).toBe(true);
  });

  test("returns false for permanent standard-offset shifts (not oscillating DST)", () => {
    // Europe/Moscow: permanent +04:00 from 2011-03-27 to 2014-10-26 (3.6 years)
    expect(DateTime.fromISO("2010-06-15T12:00:00", { zone: "Europe/Moscow" }).isInDST).toBe(true);
    expect(DateTime.fromISO("2011-12-15T12:00:00", { zone: "Europe/Moscow" }).isInDST).toBe(false);

    // America/Asuncion: genuine summer DST in Jan 2024, permanent UTC-3 shift in Oct 2024
    expect(DateTime.fromISO("2024-01-15T12:00:00", { zone: "America/Asuncion" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromISO("2024-06-15T12:00:00", { zone: "America/Asuncion" }).isInDST).toBe(
      false
    );
    expect(DateTime.fromISO("2024-12-15T12:00:00", { zone: "America/Asuncion" }).isInDST).toBe(
      false
    );

    // Pacific/Kwajalein: permanent dateline jump (-12:00 -> +12:00) on 1993-08-21
    expect(DateTime.fromISO("1993-08-21T12:00:00", { zone: "Pacific/Kwajalein" }).isInDST).toBe(
      false
    );
    expect(DateTime.fromISO("1993-09-15T12:00:00", { zone: "Pacific/Kwajalein" }).isInDST).toBe(
      false
    );

    // Africa/Monrovia: permanent LMT shift (-00:44:30 -> +00:00) on 1972-01-07
    expect(DateTime.fromISO("1972-06-15T12:00:00", { zone: "Africa/Monrovia" }).isInDST).toBe(
      false
    );

    // America/Caracas: permanent -04:30 -> -04:00 shift on 2016-05-01
    expect(DateTime.fromISO("2016-06-15T12:00:00", { zone: "America/Caracas" }).isInDST).toBe(
      false
    );

    // America/Nuuk: permanent -03:00 -> -02:00 shift in 2023, then DST resumes in 2024
    expect(DateTime.fromISO("2023-06-15T12:00:00", { zone: "America/Nuuk" }).isInDST).toBe(false);
    expect(DateTime.fromISO("2024-06-15T12:00:00", { zone: "America/Nuuk" }).isInDST).toBe(true);
  });

  test("handles Europe/Dublin (negative DST), Australia/Lord_Howe (30m DST), Antarctica/Troll (2h DST), and Pacific/Apia dateline DST", () => {
    // Europe/Dublin: summer (+01:00) is true, winter (+00:00) is false
    expect(DateTime.fromISO("2024-01-15T12:00:00", { zone: "Europe/Dublin" }).isInDST).toBe(false);
    expect(DateTime.fromISO("2024-07-15T12:00:00", { zone: "Europe/Dublin" }).isInDST).toBe(true);

    // Australia/Lord_Howe: 30-minute Southern Hemisphere DST
    expect(DateTime.fromISO("2024-01-15T12:00:00", { zone: "Australia/Lord_Howe" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromISO("2024-07-15T12:00:00", { zone: "Australia/Lord_Howe" }).isInDST).toBe(
      false
    );

    // Antarctica/Troll: 2-hour Northern-style DST
    expect(DateTime.fromISO("2024-01-15T12:00:00", { zone: "Antarctica/Troll" }).isInDST).toBe(
      false
    );
    expect(DateTime.fromISO("2024-07-15T12:00:00", { zone: "Antarctica/Troll" }).isInDST).toBe(
      true
    );

    // Pacific/Apia 2011-2012: crossed the International Date Line mid-summer DST on 2011-12-30
    expect(DateTime.fromISO("2011-11-15T12:00:00", { zone: "Pacific/Apia" }).isInDST).toBe(true);
    expect(DateTime.fromISO("2012-01-15T12:00:00", { zone: "Pacific/Apia" }).isInDST).toBe(true);
    expect(DateTime.fromISO("2012-06-15T12:00:00", { zone: "Pacific/Apia" }).isInDST).toBe(false);
  });

  test("handles historical WWII Double Summer Time, 1968-1971 British Standard Time, and 1974 US DST", () => {
    expect(DateTime.fromISO("1941-01-15T12:00:00", { zone: "Europe/London" }).isInDST).toBe(false);
    expect(DateTime.fromISO("1941-07-15T12:00:00", { zone: "Europe/London" }).isInDST).toBe(true);
    expect(DateTime.fromISO("1969-07-15T12:00:00", { zone: "Europe/London" }).isInDST).toBe(false);
    expect(DateTime.fromISO("1972-07-15T12:00:00", { zone: "Europe/London" }).isInDST).toBe(true);

    expect(DateTime.fromISO("1974-01-05T12:00:00", { zone: "America/Los_Angeles" }).isInDST).toBe(
      false
    );
    expect(DateTime.fromISO("1974-01-06T21:00:00", { zone: "America/Los_Angeles" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromISO("1974-10-27T21:00:00", { zone: "America/Los_Angeles" }).isInDST).toBe(
      false
    );
  });

  test("handles non-DST IANA zones, FixedOffsetZone, SystemZone, custom Zone subclasses, invalid DateTime, and +-MAX_DATE", () => {
    // Non-DST IANA zones (both forward and backward date traversal)
    for (const zone of ["Asia/Tokyo", "America/Phoenix", "UTC", "Etc/GMT+5"]) {
      expect(DateTime.fromISO("2024-01-15T12:00:00", { zone }).isInDST).toBe(false);
      expect(DateTime.fromISO("2024-07-15T12:00:00", { zone }).isInDST).toBe(false);
      expect(DateTime.fromISO("2024-03-15T12:00:00", { zone }).isInDST).toBe(false);
    }

    // FixedOffsetZone
    expect(DateTime.utc(2024, 7, 15).isInDST).toBe(false);
    expect(
      DateTime.fromISO("2024-07-15T12:00:00", { zone: FixedOffsetZone.instance(300) }).isInDST
    ).toBe(false);

    // SystemZone (TZ=America/New_York in Jest)
    expect(DateTime.local(2024, 1, 15, 12).isInDST).toBe(false);
    expect(DateTime.local(2024, 7, 15, 12).isInDST).toBe(true);

    // Custom Zone subclasses
    const northZone = new CustomNorthernZone();
    expect(DateTime.fromISO("2024-01-15T12:00:00", { zone: northZone }).isInDST).toBe(false);
    expect(DateTime.fromISO("2024-07-15T12:00:00", { zone: northZone }).isInDST).toBe(true);

    const southZone = new CustomSouthernZone();
    expect(DateTime.fromISO("2024-01-15T12:00:00", { zone: southZone }).isInDST).toBe(true);
    expect(DateTime.fromISO("2024-07-15T12:00:00", { zone: southZone }).isInDST).toBe(false);

    // Sub-hour custom transition millisecond accuracy
    const startTs = Date.UTC(2024, 3, 10, 12, 34, 56, 789);
    const endTs = Date.UTC(2024, 9, 10, 12, 34, 56, 789);
    const subHourZone = new CustomSubHourTransitionZone(startTs, endTs);
    expect(DateTime.fromMillis(startTs - 1, { zone: subHourZone }).isInDST).toBe(false);
    expect(DateTime.fromMillis(startTs, { zone: subHourZone }).isInDST).toBe(true);
    expect(DateTime.fromMillis(endTs - 1, { zone: subHourZone }).isInDST).toBe(true);
    expect(DateTime.fromMillis(endTs, { zone: subHourZone }).isInDST).toBe(false);

    // Custom zone returning NaN outside a bounded range does not throw
    const nanZone = new CustomNanRangeZone();
    expect(DateTime.fromISO("2025-11-15T12:00:00", { zone: nanZone }).isInDST).toBe(false);

    // Invalid DateTime
    expect(DateTime.invalid("because").isInDST).toBe(false);

    // +-MAX_DATE boundaries with Settings.throwOnInvalid = true
    withThrowOnInvalid(true, () => {
      for (const [zone, expectedMin, expectedMax] of [
        // -MAX_DATE + 1d is -271821-04-21 (pre-DST LMT/standard for all zones)
        // +MAX_DATE - 1d is +275760-09-12 (EDT in NY, standard winter in Lord Howe, no DST in Kiritimati)
        ["America/New_York", false, true],
        ["Pacific/Kiritimati", false, false],
        ["Australia/Lord_Howe", false, false],
        ["Europe/London", false, true],
        ["America/Santiago", false, true],
      ]) {
        const dtMin = DateTime.fromMillis(-MAX_DATE + DAY_MS, { zone });
        expect(dtMin.isValid).toBe(true);
        expect(() => dtMin.isInDST).not.toThrow();
        expect(dtMin.isInDST).toBe(expectedMin);

        const dtMax = DateTime.fromMillis(MAX_DATE - DAY_MS, { zone });
        expect(dtMax.isValid).toBe(true);
        expect(() => dtMax.isInDST).not.toThrow();
        expect(dtMax.isInDST).toBe(expectedMax);
      }
    });

    // Settings.resetCaches() clears DST cache cleanly with consistent results
    const nySummer = DateTime.fromISO("2024-07-15T12:00:00", { zone: "America/New_York" });
    expect(nySummer.isInDST).toBe(true);
    Settings.resetCaches();
    expect(nySummer.isInDST).toBe(true);

    // Custom Zone spoofing type:'iana' and name:'America/New_York' cannot poison dstSegmentCache
    Settings.resetCaches();
    class SpoofIanaDstZone extends Zone {
      get type() {
        return "iana";
      }
      get name() {
        return "America/New_York";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      offset() {
        return 0;
      }
      offsetName() {
        return "FAKE";
      }
      formatOffset() {
        return "+00:00";
      }
      equals(other) {
        return other === this;
      }
    }
    const spoofDt = DateTime.fromISO("2024-07-15T12:00:00", { zone: new SpoofIanaDstZone() });
    expect(spoofDt.isInDST).toBe(false);
    expect(nySummer.isInDST).toBe(true);
  });

  test("handles fractional millisecond timestamps without hanging, short (<25d) historical DST pulses, and long downward staircases consistently across cold and warm cache", () => {
    // 1. Non-integer timestamps right on non-UTC-hour-aligned transitions must not hang
    Settings.resetCaches();
    const stJohnsSpring = Date.UTC(2024, 2, 10, 5, 30, 0);
    expect(DateTime.fromMillis(stJohnsSpring - 0.5, { zone: "America/St_Johns" }).isInDST).toBe(
      false
    );
    expect(DateTime.fromMillis(stJohnsSpring + 0.5, { zone: "America/St_Johns" }).isInDST).toBe(
      true
    );

    Settings.resetCaches();
    const lordHoweSpring = Date.UTC(2024, 9, 5, 15, 30, 0);
    expect(DateTime.fromMillis(lordHoweSpring - 0.5, { zone: "Australia/Lord_Howe" }).isInDST).toBe(
      false
    );
    expect(DateTime.fromMillis(lordHoweSpring + 0.5, { zone: "Australia/Lord_Howe" }).isInDST).toBe(
      true
    );

    // 2. Short historical DST pulses (<25 days) in Oct 2000 Brazil & Sep 2010 Cairo
    for (const [zone, beforeIso, duringIso] of [
      ["America/Recife", "2000-10-01T12:00:00", "2000-10-12T12:00:00"],
      ["America/Boa_Vista", "2000-10-01T12:00:00", "2000-10-12T12:00:00"],
      ["America/Noronha", "2000-10-01T12:00:00", "2000-10-12T12:00:00"],
      ["America/Fortaleza", "2000-10-01T12:00:00", "2000-10-15T12:00:00"],
      ["America/Maceio", "2000-10-01T12:00:00", "2000-10-15T12:00:00"],
      ["Africa/Cairo", "2010-09-01T12:00:00", "2010-09-20T12:00:00"],
    ]) {
      Settings.resetCaches();
      const coldDuring = DateTime.fromISO(duringIso, { zone }).isInDST;
      expect(coldDuring).toBe(true);

      // Querying before the short pulse must not poison the cached segment for the pulse
      Settings.resetCaches();
      expect(DateTime.fromISO(beforeIso, { zone }).isInDST).toBe(false);
      expect(DateTime.fromISO(duringIso, { zone }).isInDST).toBe(true);
    }

    // 3. Long (>400d) downward staircases must agree across cold and warm cache with zero mid-plateau flip
    for (const [zone, midIso, lateIso] of [
      ["Europe/Kiev", "1991-06-15T12:00:00", "1991-09-15T12:00:00"],
      ["Europe/Athens", "1942-06-15T12:00:00", "1942-10-15T12:00:00"],
      ["Europe/Minsk", "1942-06-15T12:00:00", "1942-10-15T12:00:00"],
    ]) {
      Settings.resetCaches();
      const coldLate = DateTime.fromISO(lateIso, { zone }).isInDST;
      Settings.resetCaches();
      const coldMid = DateTime.fromISO(midIso, { zone }).isInDST;
      const warmLate = DateTime.fromISO(lateIso, { zone }).isInDST;
      expect(coldMid).toBe(false);
      expect(coldLate).toBe(false);
      expect(warmLate).toBe(coldLate);
    }
  });

  test("handles ascending Double Summer Time legs, permanent downward standard-time shifts, and +MAX_DATE summer DST accurately", () => {
    // 1. Ascending Double Summer Time legs must match descending legs (true, both cold and warm)
    for (const [zone, winterIso, ascDstIso, doubleDstIso, descDstIso] of [
      [
        "Europe/London",
        "1947-01-15T12:00:00",
        "1947-04-01T12:00:00",
        "1947-06-15T12:00:00",
        "1947-09-01T12:00:00",
      ],
      [
        "Europe/Berlin",
        "1947-01-15T12:00:00",
        "1947-04-20T12:00:00",
        "1947-05-20T12:00:00",
        "1947-08-01T12:00:00",
      ],
      [
        "Europe/Lisbon",
        "1942-01-15T12:00:00",
        "1942-04-01T12:00:00",
        "1942-06-15T12:00:00",
        "1942-09-01T12:00:00",
      ],
      [
        "Europe/Berlin",
        "1945-01-15T12:00:00",
        "1945-05-01T12:00:00",
        "1945-07-15T12:00:00",
        "1945-10-15T12:00:00",
      ],
      [
        "Europe/Moscow",
        "1921-01-15T12:00:00",
        "1921-03-01T12:00:00",
        "1921-06-15T12:00:00",
        "1921-09-15T12:00:00",
      ],
    ]) {
      Settings.resetCaches();
      expect(DateTime.fromISO(winterIso, { zone }).isInDST).toBe(false);
      expect(DateTime.fromISO(ascDstIso, { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO(doubleDstIso, { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO(descDstIso, { zone }).isInDST).toBe(true);

      // Cold query directly on the ascending leg, then warm re-query
      Settings.resetCaches();
      expect(DateTime.fromISO(ascDstIso, { zone }).isInDST).toBe(true);
      expect(DateTime.fromISO(ascDstIso, { zone }).plus({ days: 2 }).isInDST).toBe(true);
    }

    // 1b. Atlantic/Azores 1992-12-27..1993-03-28 shifted winter standard time from AZOT (-01:00)
    // to WET (+00:00) before WEST (+01:00) and AZOST (+00:00), spanning 273d (> 240d), so WET
    // must be false while genuine 1942-1945 Azores Double Summer Time ascending legs stay true.
    for (const [iso, expected] of [
      ["1992-11-15T12:00:00", false],
      ["1993-01-15T12:00:00", false],
      ["1993-05-15T12:00:00", true],
      ["1993-08-15T12:00:00", true],
      ["1993-11-15T12:00:00", false],
      ["1942-04-01T12:00:00", true],
      ["1943-04-01T12:00:00", true],
      ["1944-04-01T12:00:00", true],
      ["1945-04-01T12:00:00", true],
    ]) {
      Settings.resetCaches();
      expect(DateTime.fromISO(iso, { zone: "Atlantic/Azores" }).isInDST).toBe(expected);
      expect(DateTime.fromISO(iso, { zone: "Atlantic/Azores" }).plus({ days: 1 }).isInDST).toBe(
        expected
      );
    }
    const azoresWetStart = Date.UTC(1992, 11, 27, 2, 0, 0);
    const azoresWestStart = Date.UTC(1993, 2, 28, 1, 0, 0);
    const azoresAzostStart = Date.UTC(1993, 5, 17, 1, 0, 0);
    const azoresAzotReturn = Date.UTC(1993, 8, 26, 1, 0, 0);
    for (const [ts, expected] of [
      [azoresWetStart - 1, false],
      [azoresWetStart, false],
      [azoresWestStart - 1, false],
      [azoresWestStart, true],
      [azoresAzostStart - 1, true],
      [azoresAzostStart, true],
      [azoresAzotReturn - 1, true],
      [azoresAzotReturn, false],
    ]) {
      Settings.resetCaches();
      expect(DateTime.fromMillis(ts, { zone: "Atlantic/Azores" }).isInDST).toBe(expected);
    }

    // 2. Permanent downward standard-time shifts are NOT DST (Asia/Tehran 1978, America/Goose_Bay 1965),
    // while descending Double Summer Time without return to the intermediate level IS DST (Europe/Moscow 1919)
    for (const [zone, iso, expected] of [
      ["Asia/Tehran", "1978-06-15T12:00:00", true],
      ["Asia/Tehran", "1978-09-15T12:00:00", false],
      ["America/Goose_Bay", "1965-11-15T12:00:00", false],
      ["Europe/Moscow", "1919-07-15T12:00:00", true],
    ]) {
      Settings.resetCaches();
      expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      // Warm cache must agree with cold
      expect(DateTime.fromISO(iso, { zone }).plus({ days: 1 }).isInDST).toBe(expected);
    }

    // 3. Summer of year 275760 near +MAX_DATE must return true for Northern DST and early-Sept Southern DST
    for (const [zone, obj, expected] of [
      ["America/New_York", { year: 275760, month: 7, day: 15, hour: 12 }, true],
      ["America/New_York", { year: 275760, month: 1, day: 15, hour: 12 }, false],
      ["Europe/London", { year: 275760, month: 7, day: 15, hour: 12 }, true],
      ["Europe/London", { year: 275760, month: 1, day: 15, hour: 12 }, false],
      ["America/Santiago", { year: 275760, month: 9, day: 12, hour: 12 }, true],
      ["America/Santiago", { year: 275760, month: 7, day: 15, hour: 12 }, false],
      ["Pacific/Easter", { year: 275760, month: 9, day: 12, hour: 12 }, true],
      ["Antarctica/Troll", { year: 275760, month: 7, day: 15, hour: 12 }, true],
      ["Australia/Sydney", { year: 275760, month: 1, day: 15, hour: 12 }, true],
      ["Australia/Sydney", { year: 275760, month: 7, day: 15, hour: 12 }, false],
    ]) {
      Settings.resetCaches();
      const dt = DateTime.fromObject(obj, { zone });
      expect(dt.isValid).toBe(true);
      expect(dt.isInDST).toBe(expected);
      // Warm query
      expect(dt.plus({ hours: 1 }).isInDST).toBe(expected);
    }

    // SystemZone (America/New_York in Jest) near +MAX_DATE also projects cleanly
    const sysSummerMax = DateTime.fromObject({ year: 275760, month: 7, day: 15, hour: 12 });
    expect(sysSummerMax.isValid).toBe(true);
    expect(sysSummerMax.isInDST).toBe(true);
    const sysWinterMax = DateTime.fromObject({ year: 275760, month: 1, day: 15, hour: 12 });
    expect(sysWinterMax.isValid).toBe(true);
    expect(sysWinterMax.isInDST).toBe(false);
  });
});
