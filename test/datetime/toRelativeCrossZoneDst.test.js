/* global test expect describe */

import { DateTime, Settings, Zone } from "../../src/luxon";

const HOUR_MS = 3600000;
const MAX_DATE = 8.64e15;

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldZone = Settings.defaultZone;
  const oldLocale = Settings.defaultLocale;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldZone;
    Settings.defaultLocale = oldLocale;
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    return fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

class PartialDomainZone extends Zone {
  constructor(minValidTs, mode) {
    super();
    this._minValidTs = minValidTs;
    this._mode = mode;
  }
  get type() {
    return "partial";
  }
  get name() {
    return `Partial(${this._mode})`;
  }
  get isUniversal() {
    return false;
  }
  get isValid() {
    return true;
  }
  offset(ts) {
    if (ts < this._minValidTs) {
      if (this._mode === "throw") {
        throw new Error("out of domain");
      }
      return NaN;
    }
    return 0;
  }
  offsetName() {
    return "PD";
  }
  formatOffset() {
    return "+00:00";
  }
  equals(other) {
    return other === this;
  }
}

describe("DateTime#toRelative cross-zone DST receiver-zone symmetry", () => {
  test("America/New_York 23h spring-forward and 25h fall-back days evaluate symmetrically in receiver zone", () => {
    // Spring-forward 23h day: 2024-03-10T00:00 -> 2024-03-11T00:00 (23h elapsed)
    const a = DateTime.fromISO("2024-03-10T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const b = DateTime.fromISO("2024-03-11T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });

    expect(b.toRelative({ base: a })).toBe("in 1 day");
    expect(b.toRelative({ base: a.toUTC() })).toBe("in 1 day");
    expect(a.toRelative({ base: b })).toBe("1 day ago");
    expect(a.toRelative({ base: b.toUTC() })).toBe("1 day ago");

    expect(b.toRelative({ base: a.toUTC(), unit: "days" })).toBe("in 1 day");
    expect(a.toRelative({ base: b.toUTC(), unit: "days" })).toBe("1 day ago");
    expect(b.toRelative({ base: a.toUTC(), round: false })).toBe("in 1 day");
    expect(a.toRelative({ base: b.toUTC(), round: false })).toBe("1 day ago");

    // When receiver is UTC, both directions evaluate in UTC (23h elapsed)
    expect(b.toUTC().toRelative({ base: a })).toBe("in 23 hours");
    expect(a.toUTC().toRelative({ base: b })).toBe("23 hours ago");

    // Fall-back 25h day: 2024-11-03T00:00 + 24.5h (still < 1 NY day, >= 1 UTC day)
    const f0 = DateTime.fromISO("2024-11-03T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const f1 = f0.plus({ hours: 24, minutes: 30 });

    expect(f1.toRelative({ base: f0 })).toBe("in 24 hours");
    expect(f1.toRelative({ base: f0.toUTC() })).toBe("in 24 hours");
    expect(f0.toRelative({ base: f1 })).toBe("24 hours ago");
    expect(f0.toRelative({ base: f1.toUTC() })).toBe("24 hours ago");

    expect(f1.toRelative({ base: f0.toUTC(), unit: "days" })).toBe("in 0 days");
    expect(f0.toRelative({ base: f1.toUTC(), unit: "days" })).toBe("0 days ago");

    // Exact 25h fall-back day evaluates as exactly 1 day in NY, not 1.04 days in UTC
    const fEnd = DateTime.fromISO("2024-11-04T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(fEnd.toRelative({ base: f0.toUTC(), round: false })).toBe("in 1 day");
    expect(f0.toRelative({ base: fEnd.toUTC(), round: false })).toBe("1 day ago");

    // When receiver is UTC, both directions evaluate in UTC (24.5h >= 1 UTC day)
    expect(f1.toUTC().toRelative({ base: f0 })).toBe("in 1 day");
    expect(f0.toUTC().toRelative({ base: f1 })).toBe("1 day ago");
  });

  test("Southern Hemisphere, exotic DST, midnight DST, and dateline zones match same-zone across cross-zone bases", () => {
    const scenarios = [
      // 30-min DST: Australia/Lord_Howe (23.5h spring / 24.5h fall)
      {
        zone: "Australia/Lord_Howe",
        startIso: "2024-10-06T00:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      {
        zone: "Australia/Lord_Howe",
        startIso: "2024-04-07T00:00:00",
        delta: { hours: 24, minutes: 15 },
        expectedFwd: "in 24 hours",
        expectedRev: "24 hours ago",
      },
      // 2-hour DST: Antarctica/Troll (22h spring / 26h fall)
      {
        zone: "Antarctica/Troll",
        startIso: "2024-03-31T00:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      {
        zone: "Antarctica/Troll",
        startIso: "2024-10-27T00:00:00",
        delta: { hours: 25 },
        expectedFwd: "in 25 hours",
        expectedRev: "25 hours ago",
      },
      // Southern Hemisphere 1h DST: Australia/Sydney & Pacific/Auckland
      {
        zone: "Australia/Sydney",
        startIso: "2024-10-06T00:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      {
        zone: "Australia/Sydney",
        startIso: "2024-04-07T00:00:00",
        delta: { hours: 24, minutes: 30 },
        expectedFwd: "in 24 hours",
        expectedRev: "24 hours ago",
      },
      {
        zone: "Pacific/Auckland",
        startIso: "2024-09-29T00:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      {
        zone: "Pacific/Auckland",
        startIso: "2024-04-07T00:00:00",
        delta: { hours: 24, minutes: 30 },
        expectedFwd: "in 24 hours",
        expectedRev: "24 hours ago",
      },
      // Midnight DST: America/Sao_Paulo, America/Havana, America/Santiago
      {
        zone: "America/Sao_Paulo",
        startIso: "2018-11-03T12:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      {
        zone: "America/Havana",
        startIso: "2024-03-09T12:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      {
        zone: "America/Santiago",
        startIso: "2024-09-07T12:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      // Negative DST / Ramadan: Europe/Dublin, Africa/Casablanca
      {
        zone: "Europe/Dublin",
        startIso: "2024-03-31T00:00:00",
        delta: { days: 1 },
        expectedFwd: "in 1 day",
        expectedRev: "1 day ago",
      },
      {
        zone: "Africa/Casablanca",
        startIso: "2024-03-10T00:00:00",
        delta: { hours: 24, minutes: 30 },
        expectedFwd: "in 24 hours",
        expectedRev: "24 hours ago",
      },
      // Dateline skip day: Pacific/Apia (2011-12-30 skipped, 24h elapsed = 2 local days)
      {
        zone: "Pacific/Apia",
        startIso: "2011-12-29T12:00:00",
        delta: { hours: 24 },
        expectedFwd: "in 2 days",
        expectedRev: "2 days ago",
      },
    ];

    const crossBaseZones = ["UTC", "America/New_York", "Asia/Tokyo", "UTC+5:30", "UTC-5"];

    for (const sc of scenarios) {
      const start = DateTime.fromISO(sc.startIso, { zone: sc.zone, locale: "en-US" });
      const end = start.plus(sc.delta);

      expect(end.toRelative({ base: start })).toBe(sc.expectedFwd);
      expect(start.toRelative({ base: end })).toBe(sc.expectedRev);

      for (const baseZone of crossBaseZones) {
        expect(end.toRelative({ base: start.setZone(baseZone) })).toBe(sc.expectedFwd);
        expect(start.toRelative({ base: end.setZone(baseZone) })).toBe(sc.expectedRev);
      }
    }
  });

  test("explicit { base: DateTime.now() } matches omitted base on DST transition days regardless of Settings.defaultZone", () => {
    const cases = [
      { zone: "America/New_York", iso: "2024-03-10T00:00:00" },
      { zone: "America/New_York", iso: "2024-11-03T00:00:00" },
      { zone: "Australia/Lord_Howe", iso: "2024-10-06T00:00:00" },
      { zone: "Australia/Lord_Howe", iso: "2024-04-07T00:00:00" },
      { zone: "Antarctica/Troll", iso: "2024-03-31T00:00:00" },
      { zone: "Antarctica/Troll", iso: "2024-10-27T00:00:00" },
      { zone: "Pacific/Auckland", iso: "2024-09-29T00:00:00" },
    ];
    const deltas = [
      { hours: 22 },
      { hours: 23 },
      { hours: 23, minutes: 30 },
      { hours: 24 },
      { hours: 24, minutes: 30 },
      { hours: 25 },
      { days: 1 },
      { days: -1 },
    ];

    for (const c of cases) {
      const anchor = DateTime.fromISO(c.iso, { zone: c.zone, locale: "en-US" });
      withFrozenNow(anchor.toMillis(), () => {
        for (const defaultZone of ["UTC", "America/New_York", "Pacific/Auckland", "Asia/Tokyo"]) {
          Settings.defaultZone = defaultZone;
          const now = DateTime.now();
          for (const delta of deltas) {
            const target = anchor.plus(delta);
            expect(target.toRelative({ base: now })).toBe(target.toRelative());
            expect(target.toRelative({ base: now, unit: "days" })).toBe(
              target.toRelative({ unit: "days" })
            );
          }
        }
      });
    }
  });

  test("cross-zone month boundary, padding, and locale options evaluate in receiver zone", () => {
    // 2024-03-01T00:00+13:00 in Auckland is 2024-02-29T11:00Z in UTC.
    // 29 days later is 2024-03-30 in Auckland (29 days < 1 March month)
    // vs 2024-03-29 in UTC (1 month from Feb 29!).
    const aklStart = DateTime.fromISO("2024-03-01T00:00:00", {
      zone: "Pacific/Auckland",
      locale: "en-US",
    });
    const aklPlus29 = aklStart.plus({ days: 29 });
    expect(aklPlus29.toRelative({ base: aklStart })).toBe("in 29 days");
    expect(aklPlus29.toRelative({ base: aklStart.toUTC() })).toBe("in 29 days");
    expect(aklStart.toRelative({ base: aklPlus29.toUTC() })).toBe("29 days ago");

    // Cross-zone padding on 23h spring-forward day (5ms short of 23h -> pads to 1 day in NY)
    const nySpring = DateTime.fromISO("2024-03-10T00:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const almostDay = nySpring.plus({ hours: 23 }).minus({ milliseconds: 5 });
    expect(almostDay.toRelative({ base: nySpring, padding: 10 })).toBe("in 1 day");
    expect(almostDay.toRelative({ base: nySpring.toUTC(), padding: 10 })).toBe("in 1 day");
    expect(nySpring.toRelative({ base: almostDay.toUTC(), padding: 10 })).toBe("1 day ago");

    // Locale preserved across cross-zone projection
    const nyFr = DateTime.fromISO("2024-03-11T00:00:00", {
      zone: "America/New_York",
      locale: "fr",
    });
    const frOneDay = new Intl.RelativeTimeFormat("fr", { numeric: "always" }).format(1, "days");
    expect(nyFr.toRelative({ base: nySpring.toUTC() })).toBe(frOneDay);
  });

  test("handles +-MAX_DATE projection overflow, partial/throwing custom zones, and invalid inputs without throwing under throwOnInvalid", () => {
    const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "UTC", locale: "en-US" });
    const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });
    const base2024M5 = DateTime.fromISO("2024-01-01T00:00:00-05:00", {
      setZone: true,
      locale: "en-US",
    });
    const base2024P5 = DateTime.fromISO("2024-01-01T00:00:00+05:00", {
      setZone: true,
      locale: "en-US",
    });
    const invalidDt = DateTime.invalid("bad");

    const partialTs = Date.UTC(2024, 6, 15, 12, 0, 0);
    const minValidTs = Date.UTC(2023, 11, 1, 0, 0, 0);
    const nanZone = new PartialDomainZone(minValidTs, "nan");
    const throwingZone = new PartialDomainZone(minValidTs, "throw");
    const endNan = DateTime.fromMillis(partialTs, { zone: nanZone, locale: "en-US" });
    const endThrowing = DateTime.fromMillis(partialTs, {
      zone: throwingZone,
      locale: "en-US",
    });
    const farBaseUtc = DateTime.utc(2023, 6, 15, 12, { locale: "en-US" });

    for (const throwFlag of [false, true]) {
      withThrowOnInvalid(throwFlag, () => {
        // Projecting -MAX_DATE UTC into UTC-5 underflows -MAX_DATE; falls back cleanly
        expect(base2024M5.toRelative({ base: minUtc })).toBe("in 273844 years");
        expect(base2024M5.toRelative({ base: minUtc, padding: 10 })).toBe("in 273844 years");

        // Projecting +MAX_DATE UTC into UTC+5 overflows +MAX_DATE; falls back cleanly
        expect(base2024P5.toRelative({ base: maxUtc })).toBe("273736 years ago");
        expect(base2024P5.toRelative({ base: maxUtc, padding: 10 })).toBe("273736 years ago");

        // Receiver at +-MAX_DATE with cross-zone base and padding
        const minP5 = DateTime.fromMillis(-MAX_DATE, { zone: "UTC+5", locale: "en-US" });
        const maxM5 = DateTime.fromMillis(MAX_DATE, { zone: "UTC-5", locale: "en-US" });
        const base2024Utc = DateTime.utc(2024, 1, 1, { locale: "en-US" });
        expect(minP5.toRelative({ base: base2024Utc, padding: 10 })).toBe("273844 years ago");
        expect(maxM5.toRelative({ base: base2024Utc, padding: 10 })).toBe("in 273736 years");

        // Near-boundary cross-zone exact diff
        const nearMinM5 = DateTime.fromMillis(-MAX_DATE + 34 * HOUR_MS, {
          zone: "UTC-5",
          locale: "en-US",
        });
        expect(nearMinM5.toRelative({ base: minUtc })).toBe("in 1 day");

        // Partial/throwing custom zone falls back cleanly
        expect(endNan.toRelative({ base: farBaseUtc })).toBe("in 1 year");
        expect(endThrowing.toRelative({ base: farBaseUtc })).toBe("in 1 year");

        // Invalid receiver or invalid base returns null without throwing
        expect(invalidDt.toRelative({ base: base2024Utc })).toBeNull();
        expect(base2024Utc.toRelative({ base: invalidDt })).toBeNull();
      });
    }
  });
});
