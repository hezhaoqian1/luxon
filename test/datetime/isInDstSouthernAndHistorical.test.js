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
      // 2024-12-15 was Chile Summer Time before Aysén switched to permanent UTC-3 on 2025-03-20
      expect(DateTime.fromISO("2024-12-15T12:00:00", { zone: "America/Coyhaique" }).isInDST).toBe(
        true
      );
      expect(DateTime.fromISO("2025-12-15T12:00:00", { zone: "America/Coyhaique" }).isInDST).toBe(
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

  test("handles ascending standard-offset shifts (summer DST merging into winter standard time) without losing summer isInDST", () => {
    // Symmetric counterpart to descending shifts (e.g. America/Scoresbysund 2024):
    // When a zone springs forward into summer DST and then permanently shifts eastward
    // at autumn fall-back (keeping the same offset for winter standard time before springing
    // forward again the next spring), the early summer portion must report isInDST === true
    // and the winter standard portion must report isInDST === false, both cold and warm.
    for (const [zone, preWinterIso, earlySummerIso, midSummerIso, winterStdIso, nextSummerIso] of [
      [
        "America/Ojinaga",
        "2022-01-15T12:00:00",
        "2022-03-20T12:00:00", // >350d before next spring transition (2023-03-12)
        "2022-07-15T12:00:00",
        "2022-12-15T12:00:00",
        "2023-07-15T12:00:00",
      ],
      [
        "America/North_Dakota/Beulah",
        "2010-01-15T12:00:00",
        "2010-03-20T12:00:00",
        "2010-07-15T12:00:00",
        "2010-12-15T12:00:00",
        "2011-07-15T12:00:00",
      ],
      [
        "America/Indiana/Petersburg",
        "2007-01-15T12:00:00",
        "2007-03-18T12:00:00",
        "2007-07-15T12:00:00",
        "2007-12-15T12:00:00",
        "2008-07-15T12:00:00",
      ],
      [
        "America/Indiana/Vincennes",
        "2007-01-15T12:00:00",
        "2007-03-18T12:00:00",
        "2007-07-15T12:00:00",
        "2007-12-15T12:00:00",
        "2008-07-15T12:00:00",
      ],
      [
        "America/Iqaluit",
        "2000-01-15T12:00:00",
        "2000-04-09T12:00:00",
        "2000-07-15T12:00:00",
        "2000-12-15T12:00:00",
        "2001-07-15T12:00:00",
      ],
      [
        "Europe/Lisbon",
        "1992-01-15T12:00:00",
        "1992-04-05T12:00:00",
        "1992-07-15T12:00:00",
        "1993-01-15T12:00:00",
        "1993-07-15T12:00:00",
      ],
      [
        "Asia/Tbilisi",
        "1994-01-15T12:00:00",
        "1994-04-02T12:00:00",
        "1994-07-15T12:00:00",
        "1995-01-15T12:00:00",
        "1995-07-15T12:00:00",
      ],
      [
        "Pacific/Easter", // Southern Hemisphere ascending shift (1981-10-11..1982-10-10)
        "1981-07-15T12:00:00",
        "1981-10-18T12:00:00",
        "1982-01-15T12:00:00",
        "1982-07-15T12:00:00",
        "1983-01-15T12:00:00",
      ],
      [
        "Africa/Algiers", // 322-day ascending shift (between 240d and 350d)
        "1977-01-15T12:00:00",
        "1977-05-15T12:00:00",
        "1977-07-15T12:00:00",
        "1978-01-15T12:00:00",
        "1978-07-15T12:00:00",
      ],
    ]) {
      const checks = [
        [preWinterIso, false],
        [earlySummerIso, true],
        [midSummerIso, true],
        [winterStdIso, false],
        [nextSummerIso, true],
      ];

      // Cold query on every individual date
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }

      // Warm queries in forward order (early summer populates split cache for winter)
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }

      // Warm queries in reverse order (winter populates split cache for early summer)
      Settings.resetCaches();
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
    }

    // Exact transition milliseconds on America/Ojinaga 2022:
    // - spring forward 2022-03-13T09:00:00Z (-420 -> -360, 364d before next offset transition)
    // - zero-offset autumn MDT -> CST shift 2022-10-30T08:00:00Z (-360 -> -360)
    const ojinagaSpring2022 = Date.UTC(2022, 2, 13, 9, 0, 0);
    const ojinagaAutumn2022 = Date.UTC(2022, 9, 30, 8, 0, 0);
    for (const [ts, expected] of [
      [ojinagaSpring2022 - 1, false],
      [ojinagaSpring2022, true],
      [ojinagaAutumn2022 - 1, true],
      [ojinagaAutumn2022, false],
    ]) {
      Settings.resetCaches();
      expect(DateTime.fromMillis(ts, { zone: "America/Ojinaga" }).isInDST).toBe(expected);
    }

    // Exact zero-offset Southern Hemisphere autumn shift on Pacific/Easter 1982-03-14T03:00:00Z
    const easterAutumn1982 = Date.UTC(1982, 2, 14, 3, 0, 0);
    Settings.resetCaches();
    expect(DateTime.fromMillis(easterAutumn1982 - 1, { zone: "Pacific/Easter" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromMillis(easterAutumn1982, { zone: "Pacific/Easter" }).isInDST).toBe(false);

    // America/Nuuk 2023-2024 permanent standard-time shift (-03:00 -> -02:00) must stay false all year
    for (const iso of ["2023-04-15T12:00:00", "2023-07-15T12:00:00", "2024-01-15T12:00:00"]) {
      Settings.resetCaches();
      expect(DateTime.fromISO(iso, { zone: "America/Nuuk" }).isInDST).toBe(false);
    }

    // Small non-DST LMT-to-standard ascending steps (< 20 min) must remain false
    for (const [zone, iso] of [
      ["Europe/Bucharest", "1931-08-15T12:00:00"], // +01:44:24 -> +02:00:00 (+15.6m LMT shift)
      ["Europe/Moscow", "1916-08-15T12:00:00"], // +02:30:17 -> +02:31:19 (+1.03m standard shift)
    ]) {
      Settings.resetCaches();
      expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(false);
    }

    // Custom Zone subclass omitting offsetName() (inherits Zone.prototype.offsetName throwing ZoneIsAbstractError)
    // must NOT crash on a 300-day ascending staircase segment
    const baseT = Date.UTC(2024, 0, 1, 0, 0, 0);
    const dayMs = 86400000;
    class AbstractOffsetNameAscendingZone extends Zone {
      get type() {
        return "custom-asc-abstract";
      }
      get name() {
        return "Custom/AscAbstract";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      formatOffset() {
        return "+00:00";
      }
      offset(ts) {
        if (ts < baseT) return 0;
        if (ts < baseT + 300 * dayMs) return 60;
        if (ts < baseT + 480 * dayMs) return 120;
        return 60;
      }
      equals(other) {
        return other instanceof AbstractOffsetNameAscendingZone;
      }
    }
    const abstractAscZone = new AbstractOffsetNameAscendingZone();
    expect(DateTime.fromMillis(baseT + 100 * dayMs, { zone: abstractAscZone }).isInDST).toBe(false);

    // Custom Zone with fractional transition timestamp must terminate cleanly in findOffsetNameTransition
    // (both the tRight - 1 < tLeft boundary AND the hi - lo === 1.5 infinite-loop guard)
    const fracPrev = baseT + 3599999.5;
    class FractionalAscendingZone extends Zone {
      constructor(prevTs, nameFlipTs) {
        super();
        this.prevTs = prevTs;
        this.nameFlipTs = nameFlipTs;
      }
      get type() {
        return "custom-asc-frac";
      }
      get name() {
        return "Custom/AscFrac";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      formatOffset() {
        return "+00:00";
      }
      offset(ts) {
        if (ts < this.prevTs) return 0;
        if (ts < baseT + 300 * dayMs) return 60;
        if (ts < baseT + 480 * dayMs) return 120;
        return 60;
      }
      offsetName(ts) {
        return ts < this.nameFlipTs ? "Summer Daylight Time" : "Winter Standard Time";
      }
      equals(other) {
        return (
          other instanceof FractionalAscendingZone &&
          other.prevTs === this.prevTs &&
          other.nameFlipTs === this.nameFlipTs
        );
      }
    }
    const fracAscZone = new FractionalAscendingZone(fracPrev, baseT + 3600000);
    expect(DateTime.fromMillis(fracPrev + 0.1, { zone: fracAscZone }).isInDST).toBe(true);
    expect(DateTime.fromMillis(baseT + 3600000, { zone: fracAscZone }).isInDST).toBe(false);

    const fracLoopPrev = baseT + 3599997.5;
    const fracLoopZone = new FractionalAscendingZone(fracLoopPrev, baseT + 3599999);
    expect(DateTime.fromMillis(fracLoopPrev + 0.1, { zone: fracLoopZone }).isInDST).toBe(true);
    expect(DateTime.fromMillis(baseT + 3599999, { zone: fracLoopZone }).isInDST).toBe(false);
  });

  test("splits descending standard-offset DST shifts via exact offset-name transition and rejects all-standard descending segments", () => {
    // Real descending staircase zones with short/varying winter valleys:
    // winter standard time merges into summer DST at identical offset before autumn fall-back.
    for (const [zone, flipTs, checks] of [
      [
        "Europe/Moscow",
        Date.UTC(1991, 2, 30, 23, 0, 0),
        [
          ["1991-02-15T12:00:00", false],
          ["1991-03-15T12:00:00", false],
          ["1991-06-15T12:00:00", true],
          ["1991-11-15T12:00:00", false],
        ],
      ],
      [
        "Asia/Almaty",
        Date.UTC(1991, 2, 30, 20, 0, 0),
        [
          ["1991-02-15T12:00:00", false],
          ["1991-03-15T12:00:00", false],
          ["1991-06-15T12:00:00", true],
          ["1991-11-15T12:00:00", false],
        ],
      ],
      [
        "America/Scoresbysund",
        Date.UTC(2024, 2, 31, 1, 0, 0),
        [
          ["2024-01-15T12:00:00", false],
          ["2024-03-15T12:00:00", false],
          ["2024-06-15T12:00:00", true],
          ["2024-11-15T12:00:00", false],
        ],
      ],
      [
        "Europe/Lisbon",
        Date.UTC(1996, 2, 31, 1, 0, 0),
        [
          ["1996-02-15T12:00:00", false],
          ["1996-03-15T12:00:00", false],
          ["1996-07-15T12:00:00", true],
          ["1996-11-15T12:00:00", false],
        ],
      ],
      [
        "America/Cambridge_Bay",
        Date.UTC(2001, 3, 1, 9, 0, 0),
        [
          ["2001-02-15T12:00:00", false],
          ["2001-03-15T12:00:00", false],
          ["2001-07-15T12:00:00", true],
          ["2001-11-15T12:00:00", false],
        ],
      ],
      [
        "Atlantic/Stanley",
        Date.UTC(1985, 8, 15, 3, 0, 0),
        [
          ["1985-07-15T12:00:00", false],
          ["1985-09-10T12:00:00", false],
          ["1985-12-15T12:00:00", true],
          ["1986-06-15T12:00:00", false],
        ],
      ],
      [
        "Asia/Baku",
        Date.UTC(1991, 2, 30, 22, 0, 0),
        [
          ["1991-02-15T12:00:00", false],
          ["1991-03-15T12:00:00", false],
          ["1991-06-15T12:00:00", true],
          ["1991-11-15T12:00:00", false],
        ],
      ],
    ]) {
      // Cold queries on monthly dates + exact transition milliseconds
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(false);
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(true);

      // Warm forward order
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(true);

      // Warm reverse order
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(false);
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
    }

    // Exact autumn fall-back on Europe/Moscow 1991-09-29T00:00:00Z
    const moscowFall1991 = Date.UTC(1991, 8, 29, 0, 0, 0);
    Settings.resetCaches();
    expect(DateTime.fromMillis(moscowFall1991 - 1, { zone: "Europe/Moscow" }).isInDST).toBe(true);
    expect(DateTime.fromMillis(moscowFall1991, { zone: "Europe/Moscow" }).isInDST).toBe(false);

    // All-standard 240..400d descending segments (no DST observed that year):
    // Africa/Algiers 1979 (398.9d CEST->CET->WET) and Europe/Istanbul 1984 (396d)
    for (const [zone, isos] of [
      [
        "Africa/Algiers",
        [
          "1979-01-15T12:00:00",
          "1979-04-15T12:00:00",
          "1979-07-15T12:00:00",
          "1979-10-15T12:00:00",
        ],
      ],
      [
        "Europe/Istanbul",
        [
          "1984-01-15T12:00:00",
          "1984-04-15T12:00:00",
          "1984-07-15T12:00:00",
          "1984-10-15T12:00:00",
        ],
      ],
    ]) {
      for (const iso of isos) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(false);
      }
      Settings.resetCaches();
      for (const iso of isos) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(false);
      }
      Settings.resetCaches();
      for (const iso of [...isos].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(false);
      }
    }
  });

  test("splits zero-offset transitions inside >=240d domes and rejects all-standard >=240d domes without regressing Casablanca or Dublin", () => {
    // 1. Domes (240..350d) with DST -> Standard zero-offset shift
    for (const [zone, flipTs, checks] of [
      [
        "America/Ciudad_Juarez",
        Date.UTC(2022, 9, 30, 8, 0, 0),
        [
          ["2022-02-15T12:00:00", false],
          ["2022-07-15T12:00:00", true],
          ["2022-11-15T12:00:00", false],
          ["2022-12-15T12:00:00", false],
        ],
      ],
      [
        "America/Metlakatla",
        Date.UTC(2018, 10, 4, 10, 0, 0),
        [
          ["2018-02-15T12:00:00", false],
          ["2018-07-15T12:00:00", true],
          ["2018-11-15T12:00:00", false],
          ["2018-12-15T12:00:00", false],
          ["2019-01-15T12:00:00", false],
          ["2019-02-15T12:00:00", false],
        ],
      ],
    ]) {
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(true);
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(false);

      // Warm forward
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(false);

      // Warm reverse
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(true);
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
    }

    // 2. Dome (252d) with Standard -> Summer zero-offset shift: Asia/Qyzylorda 1992
    const qyzFlip = Date.UTC(1992, 2, 28, 20, 0, 0);
    const qyzChecks = [
      ["1992-02-15T12:00:00", false],
      ["1992-03-15T12:00:00", false],
      ["1992-07-15T12:00:00", true],
      ["1992-11-15T12:00:00", false],
    ];
    for (const [iso, expected] of qyzChecks) {
      Settings.resetCaches();
      expect(DateTime.fromISO(iso, { zone: "Asia/Qyzylorda" }).isInDST).toBe(expected);
    }
    Settings.resetCaches();
    expect(DateTime.fromMillis(qyzFlip - 1, { zone: "Asia/Qyzylorda" }).isInDST).toBe(false);
    Settings.resetCaches();
    expect(DateTime.fromMillis(qyzFlip, { zone: "Asia/Qyzylorda" }).isInDST).toBe(true);
    Settings.resetCaches();
    for (const [iso, expected] of [...qyzChecks].reverse()) {
      expect(DateTime.fromISO(iso, { zone: "Asia/Qyzylorda" }).isInDST).toBe(expected);
    }

    // 3. All-standard >=240d domes (temporary standard-zone switches, NOT DST):
    // America/Managua 1992 (266.8d EST) and America/Merida 1982 (311d EST)
    for (const [zone, isos] of [
      ["America/Managua", ["1992-01-15T12:00:00", "1992-05-15T12:00:00", "1992-09-15T12:00:00"]],
      ["America/Merida", ["1982-01-15T12:00:00", "1982-05-15T12:00:00", "1982-10-15T12:00:00"]],
    ]) {
      for (const iso of isos) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(false);
      }
      Settings.resetCaches();
      for (const iso of [...isos].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(false);
      }
    }

    // 4. Non-regression: Africa/Casablanca & Africa/El_Aaiun 2018-2019 (322d dome WEST -> GMT+01:00)
    // and Europe/Dublin (negative DST "Irish Standard Time", <=231d) must stay true!
    for (const zone of ["Africa/Casablanca", "Africa/El_Aaiun"]) {
      for (const iso of [
        "2018-07-15T12:00:00",
        "2018-11-15T12:00:00",
        "2019-01-15T12:00:00",
        "2019-04-15T12:00:00",
      ]) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(true);
      }
    }
    Settings.resetCaches();
    expect(DateTime.fromISO("1947-07-15T12:00:00", { zone: "Europe/Dublin" }).isInDST).toBe(true);
    expect(DateTime.fromISO("2024-07-15T12:00:00", { zone: "Europe/Dublin" }).isInDST).toBe(true);
  });

  test("splits zero-offset Standard->DST transitions on long fall-ending plateaus consistently across cold and warm cache", () => {
    for (const [zone, flipTs, checks] of [
      [
        "America/Grand_Turk",
        Date.UTC(2018, 2, 11, 7, 0, 0),
        [
          ["2017-07-15T12:00:00", false],
          ["2018-01-15T12:00:00", false],
          ["2018-07-15T12:00:00", true],
          ["2018-12-15T12:00:00", false],
        ],
      ],
      [
        "America/Indiana/Vincennes",
        Date.UTC(2006, 3, 2, 7, 0, 0),
        [
          ["2006-01-15T12:00:00", false],
          ["2006-07-15T12:00:00", true],
          ["2006-11-15T12:00:00", false],
        ],
      ],
      [
        "America/Resolute",
        Date.UTC(2007, 2, 11, 8, 0, 0),
        [
          ["2006-12-15T12:00:00", false],
          ["2007-07-15T12:00:00", true],
          ["2007-11-15T12:00:00", false],
        ],
      ],
      [
        "Europe/Minsk",
        Date.UTC(1991, 2, 30, 23, 0, 0),
        [
          ["1990-11-15T12:00:00", false],
          ["1991-02-15T12:00:00", false],
          ["1991-07-15T12:00:00", true],
          ["1991-11-15T12:00:00", false],
        ],
      ],
      [
        "Europe/Volgograd",
        Date.UTC(1992, 2, 28, 22, 0, 0),
        [
          ["1991-06-15T12:00:00", false],
          ["1992-02-15T12:00:00", false],
          ["1992-04-15T12:00:00", true], // prev within 400d
          ["1992-07-15T12:00:00", true], // prev beyond 400d (!prev)
          ["1992-11-15T12:00:00", false],
        ],
      ],
      [
        "Asia/Tashkent",
        Date.UTC(1991, 2, 30, 20, 0, 0),
        [
          ["1990-10-15T12:00:00", false],
          ["1991-02-15T12:00:00", false],
          ["1991-07-15T12:00:00", true],
          ["1991-11-15T12:00:00", false],
        ],
      ],
    ]) {
      // Cold queries
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(false);
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(true);

      // Warm forward order
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(true);

      // Warm reverse order
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(false);
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
    }

    // Exact autumn fall-back on America/Grand_Turk 2018-11-04T06:00:00Z
    const grandTurkFall2018 = Date.UTC(2018, 10, 4, 6, 0, 0);
    Settings.resetCaches();
    expect(DateTime.fromMillis(grandTurkFall2018 - 1, { zone: "America/Grand_Turk" }).isInDST).toBe(
      true
    );
    expect(DateTime.fromMillis(grandTurkFall2018, { zone: "America/Grand_Turk" }).isInDST).toBe(
      false
    );
  });

  test("handles custom abstract Zone subclasses without crashing on descending/dome/long-fall paths and skips offsetName on normal <240d domes", () => {
    const baseT = Date.UTC(2024, 0, 1, 0, 0, 0);
    class AbstractOffsetNameZone extends Zone {
      constructor(offsetFn) {
        super();
        this._offsetFn = offsetFn;
      }
      get type() {
        return "custom-abstract-fall";
      }
      get name() {
        return "Custom/AbstractFall";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      formatOffset() {
        return "+00:00";
      }
      offset(ts) {
        return this._offsetFn(ts);
      }
      equals(other) {
        return other === this;
      }
    }

    // 1. 300-day descending staircase with abstract offsetName() (throws ZoneIsAbstractError)
    const abstractDesc = new AbstractOffsetNameZone((ts) => {
      if (ts < baseT) return 120;
      if (ts < baseT + 300 * DAY_MS) return 60;
      if (ts < baseT + 460 * DAY_MS) return 0;
      return 60;
    });
    expect(
      () => DateTime.fromMillis(baseT + 50 * DAY_MS, { zone: abstractDesc }).isInDST
    ).not.toThrow();
    expect(DateTime.fromMillis(baseT + 50 * DAY_MS, { zone: abstractDesc }).isInDST).toBe(false);
    expect(DateTime.fromMillis(baseT + 250 * DAY_MS, { zone: abstractDesc }).isInDST).toBe(true);

    // 2. 280-day dome with abstract offsetName()
    const abstractDome = new AbstractOffsetNameZone((ts) =>
      ts >= baseT && ts < baseT + 280 * DAY_MS ? 60 : 0
    );
    expect(
      () => DateTime.fromMillis(baseT + 140 * DAY_MS, { zone: abstractDome }).isInDST
    ).not.toThrow();
    expect(DateTime.fromMillis(baseT + 140 * DAY_MS, { zone: abstractDome }).isInDST).toBe(true);

    // 3. 600-day long fall-ending plateau with abstract offsetName()
    const abstractLongFall = new AbstractOffsetNameZone((ts) =>
      ts < baseT + 600 * DAY_MS ? 60 : 0
    );
    expect(
      () => DateTime.fromMillis(baseT + 550 * DAY_MS, { zone: abstractLongFall }).isInDST
    ).not.toThrow();
    expect(DateTime.fromMillis(baseT + 550 * DAY_MS, { zone: abstractLongFall }).isInDST).toBe(
      false
    );

    // 4. Permanent upward shift (!next) with abstract offsetName()
    const abstractPermRise = new AbstractOffsetNameZone((ts) => (ts < baseT ? 0 : 60));
    expect(
      () => DateTime.fromMillis(baseT + 100 * DAY_MS, { zone: abstractPermRise }).isInDST
    ).not.toThrow();
    expect(DateTime.fromMillis(baseT + 100 * DAY_MS, { zone: abstractPermRise }).isInDST).toBe(
      false
    );

    // 5. Normal <240d dome must NEVER call offsetName() (zero-overhead fast path)
    class CountingNormalDomeZone extends Zone {
      constructor() {
        super();
        this.offsetNameCalls = 0;
      }
      get type() {
        return "custom-counting-dome";
      }
      get name() {
        return "Custom/CountingDome";
      }
      get isUniversal() {
        return false;
      }
      get isValid() {
        return true;
      }
      formatOffset() {
        return "+00:00";
      }
      offsetName() {
        this.offsetNameCalls += 1;
        return "Standard Time";
      }
      offset(ts) {
        return ts >= baseT && ts < baseT + 200 * DAY_MS ? 60 : 0;
      }
      equals(other) {
        return other === this;
      }
    }
    const countingZone = new CountingNormalDomeZone();
    expect(DateTime.fromMillis(baseT + 100 * DAY_MS, { zone: countingZone }).isInDST).toBe(true);
    expect(countingZone.offsetNameCalls).toBe(0);
  });

  test("splits zero-offset permanent DST abolition seasons on right-open plateaus consistently across cold and warm cache", () => {
    // 6 modern 2020-2025 IANA zones that abolished DST permanently at the end of their final
    // DST season with zero clock jump (entering if (!next)):
    for (const [zone, flipTs, checks] of [
      [
        "America/Whitehorse",
        Date.UTC(2020, 10, 1, 7, 0, 0),
        [
          ["2020-02-15T12:00:00", false],
          ["2020-07-15T12:00:00", true],
          ["2020-10-15T12:00:00", true], // >175d after 2020-03-08 spring-forward
          ["2020-12-15T12:00:00", false],
          ["2021-07-15T12:00:00", false], // >400d after spring-forward (reverse must not poison cache)
        ],
      ],
      [
        "America/Dawson",
        Date.UTC(2020, 10, 1, 7, 0, 0),
        [
          ["2020-02-15T12:00:00", false],
          ["2020-07-15T12:00:00", true],
          ["2020-10-15T12:00:00", true],
          ["2020-12-15T12:00:00", false],
          ["2021-07-15T12:00:00", false],
        ],
      ],
      [
        "America/Chihuahua",
        Date.UTC(2022, 9, 30, 8, 0, 0),
        [
          ["2022-02-15T12:00:00", false],
          ["2022-07-15T12:00:00", true],
          ["2022-10-15T12:00:00", true],
          ["2022-12-15T12:00:00", false],
          ["2023-07-15T12:00:00", false],
        ],
      ],
      [
        "Asia/Amman",
        Date.UTC(2022, 9, 27, 22, 0, 0),
        [
          ["2022-01-15T12:00:00", false],
          ["2022-07-15T12:00:00", true],
          ["2022-10-15T12:00:00", true], // 233d after 2022-02-24 spring-forward
          ["2022-12-15T12:00:00", false],
          ["2023-07-15T12:00:00", false],
        ],
      ],
      [
        "Asia/Damascus",
        Date.UTC(2022, 9, 27, 21, 0, 0),
        [
          ["2022-01-15T12:00:00", false],
          ["2022-07-15T12:00:00", true],
          ["2022-10-15T12:00:00", true],
          ["2022-12-15T12:00:00", false],
          ["2023-07-15T12:00:00", false],
        ],
      ],
      [
        "America/Coyhaique",
        Date.UTC(2025, 2, 20, 3, 0, 0),
        [
          ["2024-07-15T12:00:00", false],
          ["2024-12-15T12:00:00", true],
          ["2025-03-10T12:00:00", true], // 183d after 2024-09-08 spring-forward
          ["2025-04-15T12:00:00", false],
          ["2025-12-15T12:00:00", false],
        ],
      ],
    ]) {
      if (!IANAZone.isValidZone(zone)) continue;

      // Cold queries
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(true);
      Settings.resetCaches();
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(false);

      // Warm forward order
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(true);
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(false);

      // Warm reverse order (post-400d queries first must never poison the DST season cache!)
      Settings.resetCaches();
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone }).isInDST).toBe(expected);
      }
      expect(DateTime.fromMillis(flipTs, { zone }).isInDST).toBe(false);
      expect(DateTime.fromMillis(flipTs - 1, { zone }).isInDST).toBe(true);
    }

    // Multi-summer zero-offset plateau (America/Resolute 2000-2001 & 2006-2007):
    // Summer 1 (via !next) -> Winter (false) -> Summer 2 (via long fall-ending) must have 0 cache overlap!
    for (const checks of [
      [
        ["2000-07-15T12:00:00", true],
        ["2000-11-15T12:00:00", false],
        ["2001-01-15T12:00:00", false],
        ["2001-07-15T12:00:00", true],
      ],
      [
        ["2006-07-15T12:00:00", true],
        ["2006-11-25T12:00:00", false],
        ["2007-01-15T12:00:00", false],
        ["2007-07-15T12:00:00", true],
      ],
    ]) {
      for (const [iso, expected] of checks) {
        Settings.resetCaches();
        expect(DateTime.fromISO(iso, { zone: "America/Resolute" }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      for (const [iso, expected] of checks) {
        expect(DateTime.fromISO(iso, { zone: "America/Resolute" }).isInDST).toBe(expected);
      }
      Settings.resetCaches();
      for (const [iso, expected] of [...checks].reverse()) {
        expect(DateTime.fromISO(iso, { zone: "America/Resolute" }).isInDST).toBe(expected);
      }
    }
  });
});
