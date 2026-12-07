/* global test expect describe */

import { DateTime, IANAZone, Settings } from "../../src/luxon";

function casePermutation(base, index) {
  let bit = 0;
  let result = "";
  for (let i = 0; i < base.length; i++) {
    const ch = base[i];
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
      result += (index >> bit) & 1 ? ch.toUpperCase() : ch.toLowerCase();
      bit += 1;
    } else {
      result += ch;
    }
  }
  return result;
}

describe("IANAZone cache bounds", () => {
  test("repeated invalid zone lookups return the same cached instance", () => {
    Settings.resetCaches();
    try {
      const first = IANAZone.create("Bad/Repeated");
      expect(first.isValid).toBe(false);
      expect(IANAZone.create("Bad/Repeated")).toBe(first);
      expect(IANAZone.create("blorp")).toBe(IANAZone.create("blorp"));
    } finally {
      Settings.resetCaches();
    }
  });

  test("flooding invalid zone strings evicts earlier invalid entries without evicting cached valid zones", () => {
    Settings.resetCaches();
    try {
      const ny = IANAZone.create("America/New_York");
      const sydney = IANAZone.create("Australia/Sydney");
      const chatham = IANAZone.create("Pacific/Chatham");
      expect(ny.isValid).toBe(true);
      expect(sydney.isValid).toBe(true);
      expect(chatham.isValid).toBe(true);

      const firstInvalid = IANAZone.create("Bad/Zone_0");
      expect(firstInvalid.isValid).toBe(false);
      expect(IANAZone.create("Bad/Zone_0")).toBe(firstInvalid);

      for (let i = 1; i <= 300; i++) {
        const z = IANAZone.create(`Bad/Zone_${i}`);
        expect(z.isValid).toBe(false);
      }

      for (let i = 301; i <= 600; i++) {
        const dt = DateTime.fromISO(`2024-06-15T12:00:00Z[Bad/Zone_${i}]`);
        expect(dt.isValid).toBe(false);
        expect(dt.invalidReason).toBe("unsupported zone");
      }

      const afterFlood = IANAZone.create("Bad/Zone_0");
      expect(afterFlood.isValid).toBe(false);
      expect(afterFlood).not.toBe(firstInvalid);
      expect(IANAZone.create("Bad/Zone_0")).toBe(afterFlood);

      // Valid zones cached before the invalid-zone flood remain untouched
      expect(IANAZone.create("America/New_York")).toBe(ny);
      expect(IANAZone.create("Australia/Sydney")).toBe(sydney);
      expect(IANAZone.create("Pacific/Chatham")).toBe(chatham);
    } finally {
      Settings.resetCaches();
    }
  });

  test("flooding mixed-case permutations of valid zones evicts earlier entries instead of growing unboundedly", () => {
    Settings.resetCaches();
    try {
      const firstLinkName = casePermutation("America/Montreal", 0);
      const firstLinkZone = IANAZone.create(firstLinkName);
      expect(firstLinkZone.isValid).toBe(true);
      expect(IANAZone.create(firstLinkName)).toBe(firstLinkZone);

      for (let i = 1; i < 1100; i++) {
        const z = IANAZone.create(casePermutation("America/Montreal", i));
        expect(z.isValid).toBe(true);
      }

      const afterLinkFlood = IANAZone.create(firstLinkName);
      expect(afterLinkFlood.isValid).toBe(true);
      expect(afterLinkFlood.equals(firstLinkZone)).toBe(true);
      expect(afterLinkFlood).not.toBe(firstLinkZone);
      expect(IANAZone.create(firstLinkName)).toBe(afterLinkFlood);

      // Canonical zone mixed-case permutations also remain bounded
      Settings.resetCaches();
      const paris = IANAZone.create("Europe/Paris");
      const ny = IANAZone.create("America/New_York");
      for (let i = 0; i < 1100; i++) {
        const z = IANAZone.create(casePermutation("America/New_York", i));
        expect(z.isValid).toBe(true);
      }
      expect(IANAZone.create("Europe/Paris")).not.toBe(paris);
      expect(IANAZone.create("America/New_York")).toBe(ny);
    } finally {
      Settings.resetCaches();
    }
  });

  test("IANAZone.resetCache and Settings.resetCaches clear both valid and invalid caches", () => {
    Settings.resetCaches();
    try {
      const valid1 = IANAZone.create("America/New_York");
      const invalid1 = IANAZone.create("Bad/Reset_Test");
      expect(IANAZone.create("America/New_York")).toBe(valid1);
      expect(IANAZone.create("Bad/Reset_Test")).toBe(invalid1);

      IANAZone.resetCache();
      const valid2 = IANAZone.create("America/New_York");
      const invalid2 = IANAZone.create("Bad/Reset_Test");
      expect(valid2).not.toBe(valid1);
      expect(invalid2).not.toBe(invalid1);

      Settings.resetCaches();
      expect(IANAZone.create("America/New_York")).not.toBe(valid2);
      expect(IANAZone.create("Bad/Reset_Test")).not.toBe(invalid2);
    } finally {
      Settings.resetCaches();
    }
  });
});
