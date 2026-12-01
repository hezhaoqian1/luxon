/* global test expect describe */

import { DateTime, FixedOffsetZone, IANAZone, Interval, SystemZone } from "../../src/luxon";

describe("IANAZone case-insensitive equality and caching for link zones", () => {
  test("IANAZone#equals matches valid IANA link zones case-insensitively", () => {
    const pairs = [
      ["America/Montreal", "america/montreal"],
      ["America/Montreal", "AMERICA/MONTREAL"],
      ["America/Montreal", "aMeRiCa/MoNtReAl"],
      ["US/Eastern", "us/eastern"],
      ["US/Eastern", "Us/EaStErN"],
      ["US/Pacific", "us/pacific"],
      ["Etc/UTC", "etc/utc"],
      ["Etc/UTC", "ETC/UTC"],
      ["Etc/GMT", "etc/gmt"],
      ["GMT", "gmt"],
      ["Asia/Kolkata", "asia/kolkata"],
      ["Asia/Kolkata", "ASIA/KOLKATA"],
      ["Europe/Kyiv", "europe/kyiv"],
      ["Asia/Ho_Chi_Minh", "asia/ho_chi_minh"],
    ];

    for (const [a, b] of pairs) {
      const za = IANAZone.create(a);
      const zb = IANAZone.create(b);
      expect(za.isValid).toBe(true);
      expect(zb.isValid).toBe(true);
      expect(za.equals(za)).toBe(true);
      expect(zb.equals(zb)).toBe(true);
      expect(za.equals(zb)).toBe(true);
      expect(zb.equals(za)).toBe(true);

      const na = new IANAZone(a);
      const nb = new IANAZone(b);
      expect(na.equals(nb)).toBe(true);
      expect(nb.equals(na)).toBe(true);
      expect(na.equals(zb)).toBe(true);
      expect(za.equals(nb)).toBe(true);
    }
  });

  test("IANAZone.create shares canonical singleton across input casings regardless of call order", () => {
    IANAZone.resetCache();
    const lowerFirst = IANAZone.create("america/toronto");
    const canonSecond = IANAZone.create("America/Toronto");
    expect(lowerFirst.name).toBe("America/Toronto");
    expect(canonSecond.name).toBe("America/Toronto");
    expect(lowerFirst).toBe(canonSecond);
    expect(lowerFirst.equals(canonSecond)).toBe(true);

    IANAZone.resetCache();
    const canonFirst = IANAZone.create("America/Toronto");
    const lowerSecond = IANAZone.create("america/toronto");
    expect(canonFirst.name).toBe("America/Toronto");
    expect(lowerSecond.name).toBe("America/Toronto");
    expect(canonFirst).toBe(lowerSecond);
    expect(canonFirst.equals(lowerSecond)).toBe(true);
  });

  test("IANAZone.create preserves caller link zone casing without order-dependent cache pollution", () => {
    IANAZone.resetCache();
    const lowerUtc = IANAZone.create("etc/utc");
    const canonicalLinkUtc = IANAZone.create("Etc/UTC");
    expect(lowerUtc.name).toBe("etc/utc");
    expect(canonicalLinkUtc.name).toBe("Etc/UTC");
    expect(lowerUtc.equals(canonicalLinkUtc)).toBe(true);
    expect(canonicalLinkUtc.equals(lowerUtc)).toBe(true);
    expect(IANAZone.create("Etc/UTC")).toBe(canonicalLinkUtc);
    expect(IANAZone.create("etc/utc")).toBe(lowerUtc);

    IANAZone.resetCache();
    const lowerKolkata = IANAZone.create("asia/kolkata");
    const properKolkata = IANAZone.create("Asia/Kolkata");
    expect(lowerKolkata.name).toBe("asia/kolkata");
    expect(properKolkata.name).toBe("Asia/Kolkata");
    expect(lowerKolkata.equals(properKolkata)).toBe(true);

    const dt = DateTime.utc(1982, 5, 25, 9, 23, 54, 123).setZone("Etc/UTC");
    expect(dt.toISO({ extendedZone: true })).toBe("1982-05-25T09:23:54.123+00:00[Etc/UTC]");
  });

  test("IANAZone#offset reuses cached DateTimeFormat across case variants of link zones", () => {
    IANAZone.resetCache();
    const upper = IANAZone.create("America/Montreal");
    const lower = IANAZone.create("america/montreal");
    const mixed = IANAZone.create("AMERICA/MONTREAL");

    const winterTs = Date.UTC(2024, 0, 15, 12, 0, 0);
    const summerTs = Date.UTC(2024, 6, 15, 12, 0, 0);

    const OriginalDTF = Intl.DateTimeFormat;
    let dtfCalls = 0;
    Intl.DateTimeFormat = function WrappedDTF(...args) {
      dtfCalls += 1;
      return new OriginalDTF(...args);
    };
    Intl.DateTimeFormat.prototype = OriginalDTF.prototype;

    try {
      expect(upper.offset(winterTs)).toBe(-300);
      expect(lower.offset(winterTs)).toBe(-300);
      expect(mixed.offset(winterTs)).toBe(-300);
      expect(upper.offset(summerTs)).toBe(-240);
      expect(lower.offset(summerTs)).toBe(-240);
      expect(mixed.offset(summerTs)).toBe(-240);
      expect(dtfCalls).toBe(1);
    } finally {
      Intl.DateTimeFormat = OriginalDTF;
      IANAZone.resetCache();
    }
  });

  test("IANAZone#equals keeps distinct IANA names, non-IANA zones, and invalid zones unequal", () => {
    expect(IANAZone.create("America/Montreal").equals(IANAZone.create("America/Toronto"))).toBe(
      false
    );
    expect(IANAZone.create("US/Eastern").equals(IANAZone.create("America/New_York"))).toBe(false);
    expect(IANAZone.create("Etc/UTC").equals(IANAZone.create("UTC"))).toBe(false);
    expect(IANAZone.create("GMT").equals(IANAZone.create("UTC"))).toBe(false);
    expect(IANAZone.create("Asia/Kolkata").equals(IANAZone.create("Asia/Calcutta"))).toBe(false);
    expect(IANAZone.create("Europe/Kyiv").equals(IANAZone.create("Europe/Kiev"))).toBe(false);
    expect(IANAZone.create("Etc/UTC").equals(FixedOffsetZone.utcInstance)).toBe(false);
    expect(IANAZone.create("America/Montreal").equals(SystemZone.instance)).toBe(false);

    // Invalid zones must not be conflated across casing and must not throw on non-string names
    expect(IANAZone.create("blorp").equals(IANAZone.create("BLORP"))).toBe(false);
    expect(IANAZone.create("blorp").equals(IANAZone.create("blorp"))).toBe(true);
    expect(new IANAZone(null).equals(new IANAZone(null))).toBe(true);
    expect(IANAZone.create("America/Montreal").equals(new IANAZone(null))).toBe(false);
    expect(new IANAZone(null).equals(IANAZone.create("America/Montreal"))).toBe(false);
    expect(IANAZone.create("America/Montreal").equals(IANAZone.create("blorp"))).toBe(false);
  });

  test("DateTime#equals, DateTime#setZone, DateTime#hasSame, and Interval.fromISO treat link zone case variants consistently", () => {
    const pairs = [
      ["America/Montreal", "america/montreal"],
      ["US/Eastern", "us/eastern"],
      ["Etc/UTC", "etc/utc"],
      ["GMT", "gmt"],
      ["Asia/Kolkata", "asia/kolkata"],
      ["Europe/Kyiv", "europe/kyiv"],
    ];

    for (const [a, b] of pairs) {
      const dtA = DateTime.fromISO("2024-06-15T12:00:00Z", { zone: a });
      const dtB = DateTime.fromISO("2024-06-15T12:00:00Z", { zone: b });
      expect(dtA.equals(dtB)).toBe(true);
      expect(dtB.equals(dtA)).toBe(true);
      expect(dtA.setZone(b)).toBe(dtA);
    }

    // Distinct link target still switches zone name
    const montreal = DateTime.fromISO("2024-06-15T12:00:00Z", { zone: "America/Montreal" });
    const toronto = montreal.setZone("America/Toronto");
    expect(toronto.zoneName).toBe("America/Toronto");
    expect(montreal.equals(toronto)).toBe(false);

    // Reduced-precision RFC 9557 interval end with link zone casing variant
    const ivSameCase = Interval.fromISO(
      "2024-06-14T19:30:00Z[Asia/Kolkata]/02:00:00+05:30[Asia/Kolkata]",
      { setZone: true }
    );
    const ivDiffCase = Interval.fromISO(
      "2024-06-14T19:30:00Z[Asia/Kolkata]/02:00:00+05:30[asia/kolkata]",
      { setZone: true }
    );
    expect(ivSameCase.isValid).toBe(true);
    expect(ivDiffCase.isValid).toBe(true);
    expect(ivDiffCase.equals(ivSameCase)).toBe(true);

    // DST fall-back fold distinction across link zone casing variants
    const foldEarly = DateTime.fromISO("2024-11-03T01:30:00-04:00", { zone: "America/Montreal" });
    const foldLate = DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "america/montreal" });
    expect(foldEarly.hasSame(foldLate, "hour")).toBe(false);
    expect(foldEarly.hasSame(foldLate, "day")).toBe(true);
  });
});
