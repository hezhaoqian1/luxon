/* global test expect describe */
import { FixedOffsetZone, Info, InvalidZone, Settings, Zone } from "../../src/luxon";

const DAY_MS = 86400000;

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  try {
    Settings.now = () => ts;
    fn();
  } finally {
    Settings.now = oldNow;
  }
}

class CountingSeasonalZone extends Zone {
  constructor() {
    super();
    this.calls = 0;
  }

  get type() {
    return "custom";
  }

  get name() {
    return "Custom/CountingNY";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset(ts) {
    this.calls += 1;
    const m = new Date(ts).getUTCMonth() + 1;
    return m >= 4 && m <= 10 ? -240 : -300;
  }

  offsetName() {
    return "CUST";
  }

  formatOffset() {
    return "-05:00";
  }

  equals(other) {
    return other === this;
  }
}

class AncientShortShiftZone extends Zone {
  get type() {
    return "custom";
  }

  get name() {
    return "Custom/Year50ShortShift";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset(ts) {
    const d = new Date(ts);
    // Shift for 6 days in April of year 50 CE (not 1950!)
    if (
      d.getUTCFullYear() === 50 &&
      d.getUTCMonth() === 3 &&
      d.getUTCDate() >= 4 &&
      d.getUTCDate() <= 9
    ) {
      return 60;
    }
    return 0;
  }

  offsetName() {
    return "ANC";
  }

  formatOffset() {
    return "+00:00";
  }

  equals(other) {
    return other === this;
  }
}

describe("Info.hasDST year-boundary skips, short DST windows, and Jan 1 / Dec 31 transitions", () => {
  test("does not false-positive when a dateline skip omits Dec 31 (Pacific/Kiritimati and Pacific/Enderbury 1994)", () => {
    for (const zoneName of ["Pacific/Kiritimati", "Pacific/Enderbury"]) {
      const zone = Info.normalizeZone(zoneName);
      // Every day of local year 1994 (1994-01-01 .. 1994-12-30; 1994-12-31 was skipped into 1995)
      for (let day = 0; day < 365; day++) {
        const ts = Date.UTC(1994, 0, 1, 12) + day * DAY_MS;
        const localYear = new Date(ts + zone.offset(ts) * 60000).getUTCFullYear();
        if (localYear !== 1994) continue;
        withFrozenNow(ts, () => {
          expect(Info.hasDST(zoneName)).toBe(false);
        });
      }
      // Local year 1995 also has a constant +14:00 offset
      withFrozenNow(Date.UTC(1995, 5, 15, 12), () => {
        expect(Info.hasDST(zoneName)).toBe(false);
      });
    }
  });

  test("detects short <15-day DST windows across all 365 days (Europe/Vienna 1945 Apr 2-12)", () => {
    for (let day = 0; day < 365; day++) {
      const ts = Date.UTC(1945, 0, 1, 12) + day * DAY_MS;
      withFrozenNow(ts, () => {
        expect(Info.hasDST("Europe/Vienna")).toBe(true);
      });
    }
  });

  test("detects Jan 1 pre-noon, Dec 31 post-noon, LMT Jan 1 midnight, and in-year dateline transitions", () => {
    const cases = [
      ["Africa/Sao_Tome", 2018],
      ["Africa/Sao_Tome", 2019],
      ["America/Los_Angeles", 1949],
      ["Africa/Casablanca", 1985],
      ["America/Phoenix", 1943],
      ["America/Phoenix", 1944],
      ["America/Cancun", 1922],
      ["America/Mexico_City", 1922],
      ["Asia/Dili", 1912],
      ["Atlantic/Azores", 1912],
      ["Atlantic/Cape_Verde", 1912],
      ["Pacific/Apia", 2011],
      ["Pacific/Kwajalein", 1993],
    ];

    for (const [zone, year] of cases) {
      for (const month of [0, 5, 11]) {
        withFrozenNow(Date.UTC(year, month, 15, 12), () => {
          expect(Info.hasDST(zone)).toBe(true);
        });
      }
    }
  });

  test("preserves 2-probe fast path, year 0..99 proleptic accuracy, +-MAX_DATE, and invalid/universal zones", () => {
    const counting = new CountingSeasonalZone();
    withFrozenNow(Date.UTC(2026, 0, 15, 12), () => {
      expect(Info.hasDST(counting)).toBe(true);
      // 1 call for nowTs + 2 calls for Jan 1 noon and Jul 1 noon
      expect(counting.calls).toBeLessThanOrEqual(3);
    });

    // Year 50 CE (must not trigger Date.UTC 0..99 -> 1950 bug)
    const year50June = new Date(0);
    year50June.setUTCFullYear(50, 5, 15);
    withFrozenNow(year50June.getTime(), () => {
      expect(Info.hasDST(new AncientShortShiftZone())).toBe(true);
    });
    withFrozenNow(Date.UTC(1950, 5, 15, 12), () => {
      expect(Info.hasDST(new AncientShortShiftZone())).toBe(false);
    });

    // Extreme +-MAX_DATE, universal, invalid, and non-finite offset guards
    const MAX_DATE = 8.64e15;
    for (const ts of [MAX_DATE, -MAX_DATE]) {
      withFrozenNow(ts, () => {
        expect(Info.hasDST("Asia/Tokyo")).toBe(false);
        expect(Info.hasDST("UTC")).toBe(false);
        expect(Info.hasDST(FixedOffsetZone.instance(120))).toBe(false);
        expect(Info.hasDST("Europe/Andora")).toBe(true);
        expect(Info.hasDST(new InvalidZone("blorp"))).toBe(true);
      });
    }
    withFrozenNow(Date.UTC(2026, 5, 15, 12), () => {
      expect(Info.hasDST({ isUniversal: false, isValid: true, offset: () => NaN })).toBe(true);
      expect(Info.hasDST("Europe/Andora")).toBe(true);
    });
  });
});
