/* global test expect describe */
import { FixedOffsetZone, IANAZone, Info, InvalidZone, Settings, Zone } from "../../src/luxon";

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  try {
    Settings.now = () => ts;
    fn();
  } finally {
    Settings.now = oldNow;
  }
}

function withDefaultZone(zone, fn) {
  try {
    Settings.defaultZone = zone;
    fn();
  } finally {
    Settings.defaultZone = null;
  }
}

class CustomSeasonalZone extends Zone {
  constructor(hasShift) {
    super();
    this.hasShift = hasShift;
  }

  get type() {
    return "custom";
  }

  get name() {
    return this.hasShift ? "Custom/RamadanLike" : "Custom/Flat";
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offset(ts) {
    if (!this.hasShift) return 60;
    const d = new Date(ts);
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return m === 3 && day >= 5 && day <= 31 ? 0 : 60;
  }

  offsetName() {
    return "CUST";
  }

  formatOffset() {
    return "+01:00";
  }

  equals(other) {
    return other === this;
  }
}

describe("Info.hasDST Ramadan DST, month-edge stability, and null fallback", () => {
  test("detects non-June/December Ramadan DST in Africa/Casablanca, Africa/El_Aaiun, Asia/Gaza, and Asia/Hebron", () => {
    for (const zone of ["Africa/Casablanca", "Africa/El_Aaiun", "Asia/Gaza", "Asia/Hebron"]) {
      for (const ts of [
        Date.UTC(2024, 0, 15, 12),
        Date.UTC(2024, 2, 20, 12),
        Date.UTC(2024, 5, 15, 12),
        Date.UTC(2024, 11, 15, 12),
        Date.UTC(2025, 5, 15, 12),
        Date.UTC(2020, 5, 15, 12),
      ]) {
        withFrozenNow(ts, () => {
          expect(Info.hasDST(zone)).toBe(true);
        });
      }
    }
    withFrozenNow(Date.UTC(2024, 5, 15, 12), () => {
      expect(Info.hasDST(IANAZone.create("Africa/Casablanca"))).toBe(true);
      expect(Info.hasDST(IANAZone.create("America/Aruba"))).toBe(false);
    });
  });

  test("is independent of today's day-of-month on June/December transitions (Pacific/Fiji 2020)", () => {
    for (const [month, day] of [
      [0, 1],
      [0, 15],
      [5, 15],
      [5, 25],
      [11, 15],
      [11, 20],
      [11, 25],
      [11, 31],
    ]) {
      withFrozenNow(Date.UTC(2020, month, day, 12), () => {
        expect(Info.hasDST("Pacific/Fiji")).toBe(true);
      });
    }
  });

  test("falls back to Settings.defaultZone on null and undefined without throwing", () => {
    withFrozenNow(Date.UTC(2024, 5, 15, 12), () => {
      withDefaultZone("America/New_York", () => {
        expect(() => Info.hasDST(null)).not.toThrow();
        expect(Info.hasDST(null)).toBe(true);
        expect(Info.hasDST(undefined)).toBe(true);
        expect(Info.hasDST()).toBe(true);
      });
      withDefaultZone("America/Cancun", () => {
        expect(Info.hasDST(null)).toBe(false);
        expect(Info.hasDST(undefined)).toBe(false);
      });
      withDefaultZone("UTC", () => {
        expect(Info.hasDST(null)).toBe(false);
      });
    });
  });

  test("handles fixed offsets, custom zones, and preserves invalid-zone upstream pin", () => {
    withFrozenNow(Date.UTC(2024, 5, 15, 12), () => {
      expect(Info.hasDST("UTC")).toBe(false);
      expect(Info.hasDST("GMT")).toBe(false);
      expect(Info.hasDST("UTC+5")).toBe(false);
      expect(Info.hasDST(0)).toBe(false);
      expect(Info.hasDST(300)).toBe(false);
      expect(Info.hasDST(FixedOffsetZone.utcInstance)).toBe(false);
      expect(Info.hasDST(FixedOffsetZone.instance(120))).toBe(false);

      // Upstream pin: test/info/zones.test.js asserts Info.hasDST("Europe/Andora") === true
      expect(Info.hasDST("Europe/Andora")).toBe(true);
      expect(Info.hasDST(new InvalidZone("blorp"))).toBe(true);

      // Custom zones
      expect(Info.hasDST(new CustomSeasonalZone(true))).toBe(true);
      expect(Info.hasDST(new CustomSeasonalZone(false))).toBe(false);
    });
  });

  test("is day-of-month invariant across all supported IANA zones", () => {
    const zones = Intl.supportedValuesOf("timeZone");
    for (const year of [2020, 2024, 2025]) {
      const resultsDay15 = new Map();
      const resultsDay25 = new Map();
      withFrozenNow(Date.UTC(year, 5, 15, 12), () => {
        for (const z of zones) {
          resultsDay15.set(z, Info.hasDST(z));
        }
      });
      withFrozenNow(Date.UTC(year, 5, 25, 12), () => {
        for (const z of zones) {
          resultsDay25.set(z, Info.hasDST(z));
        }
      });
      for (const z of zones) {
        expect(resultsDay15.get(z)).toBe(resultsDay25.get(z));
      }
      expect(resultsDay15.get("America/New_York")).toBe(true);
      expect(resultsDay15.get("Australia/Sydney")).toBe(true);
      expect(resultsDay15.get("Africa/Casablanca")).toBe(true);
      expect(resultsDay15.get("Africa/El_Aaiun")).toBe(true);
      expect(resultsDay15.get("America/Aruba")).toBe(false);
      expect(resultsDay15.get("Asia/Tokyo")).toBe(false);
    }
  });

  test("handles extreme JS Date boundary years (±MAX_DATE) without spurious NaN-induced true", () => {
    const MAX_DATE = 8.64e15;
    for (const ts of [Date.UTC(275760, 0, 15, 12), MAX_DATE]) {
      withFrozenNow(ts, () => {
        expect(Info.hasDST("Asia/Tokyo")).toBe(false);
        expect(Info.hasDST("America/Aruba")).toBe(false);
        expect(Info.hasDST("America/New_York")).toBe(true);
        expect(Info.hasDST("Australia/Sydney")).toBe(true);
      });
    }
    for (const ts of [Date.UTC(-271821, 5, 15, 12), -MAX_DATE]) {
      withFrozenNow(ts, () => {
        expect(Info.hasDST("Asia/Tokyo")).toBe(false);
        expect(Info.hasDST("America/Aruba")).toBe(false);
      });
    }
  });

  test("handles out-of-range Settings.now(), non-finite custom offsets, and Settings.throwOnInvalid = true", () => {
    const MAX_DATE = 8.64e15;
    const flatNegZone = { isUniversal: false, isValid: true, offset: () => -60 };
    const flatPosZone = new CustomSeasonalZone(false);

    for (const badNow of [NaN, Infinity, -Infinity, MAX_DATE + 1, -MAX_DATE - 1]) {
      withFrozenNow(badNow, () => {
        expect(Info.hasDST("UTC")).toBe(false);
        expect(Info.hasDST("Asia/Tokyo")).toBe(true);
        expect(Info.hasDST("America/Aruba")).toBe(true);
        expect(Info.hasDST(flatPosZone)).toBe(true);
        expect(Info.hasDST(flatNegZone)).toBe(true);
      });
    }

    withFrozenNow(Date.UTC(2024, 5, 15, 12), () => {
      for (const badOffset of [NaN, Infinity, -Infinity, undefined]) {
        expect(Info.hasDST({ isUniversal: false, isValid: true, offset: () => badOffset })).toBe(
          true
        );
      }
    });

    const prevThrow = Settings.throwOnInvalid;
    try {
      Settings.throwOnInvalid = true;
      withFrozenNow(Date.UTC(2024, 5, 15, 12), () => {
        expect(() => Info.hasDST("Europe/Andora")).not.toThrow();
        expect(Info.hasDST("Europe/Andora")).toBe(true);
        expect(() => Info.hasDST(new InvalidZone("blorp"))).not.toThrow();
        expect(Info.hasDST(new InvalidZone("blorp"))).toBe(true);
      });
      for (const badNow of [NaN, MAX_DATE + 1, -MAX_DATE - 1]) {
        withFrozenNow(badNow, () => {
          expect(() => Info.hasDST("Asia/Tokyo")).not.toThrow();
          expect(Info.hasDST("Asia/Tokyo")).toBe(true);
        });
      }
    } finally {
      Settings.throwOnInvalid = prevThrow;
    }
  });
});
