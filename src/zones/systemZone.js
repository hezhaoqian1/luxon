import { daysFromCivil, formatOffset, parseZoneInfo } from "../impl/util.js";
import { registerBuiltinSystemZone, registerSystemZoneDefaults } from "../impl/subdayCount.js";
import Zone from "../zone.js";

let singleton = null;

/**
 * Represents the local zone for this JavaScript environment.
 * @implements {Zone}
 */
export default class SystemZone extends Zone {
  constructor() {
    super();
    registerBuiltinSystemZone(
      this,
      SystemZone.prototype,
      defaultSystemFormatOffset,
      defaultSystemOffsetName
    );
  }
  /**
   * Get a singleton instance of the local zone
   * @return {SystemZone}
   */
  static get instance() {
    if (singleton === null) {
      singleton = new SystemZone();
    }
    return singleton;
  }

  /** @override **/
  get type() {
    return "system";
  }

  /** @override **/
  get name() {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  /** @override **/
  get isUniversal() {
    return false;
  }

  /** @override **/
  offsetName(ts, { format, locale } = {}) {
    return parseZoneInfo(ts, format, locale);
  }

  /** @override **/
  formatOffset(ts, format) {
    return formatOffset(this.offset(ts), format);
  }

  /** @override **/
  offset(ts) {
    const d = new Date(ts);
    const t = d.getTime();
    if (Number.isNaN(t)) {
      return NaN;
    }
    if (d.getSeconds() === d.getUTCSeconds() && d.getMilliseconds() === d.getUTCMilliseconds()) {
      const offset = -d.getTimezoneOffset();
      return offset === 0 ? 0 : offset;
    }
    const localMs =
      daysFromCivil(d.getFullYear(), d.getMonth() + 1, d.getDate()) * 86400000 +
      ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 +
      d.getMilliseconds();
    const offset = (localMs - t) / 60000;
    return offset === 0 ? 0 : offset;
  }

  /** @override **/
  equals(otherZone) {
    return otherZone.type === "system";
  }

  /** @override **/
  get isValid() {
    return true;
  }
}

const defaultSystemOffsetFn = SystemZone.prototype.offset;
const defaultSystemFormatOffset = SystemZone.prototype.formatOffset;
const defaultSystemOffsetName = SystemZone.prototype.offsetName;
const defaultSystemNameDesc = Object.getOwnPropertyDescriptor(SystemZone.prototype, "name");
const defaultZoneIanaNameDesc = Object.getOwnPropertyDescriptor(Zone.prototype, "ianaName");
registerSystemZoneDefaults(
  defaultSystemOffsetFn,
  defaultSystemFormatOffset,
  defaultSystemOffsetName,
  defaultSystemNameDesc ? defaultSystemNameDesc.get : null,
  defaultZoneIanaNameDesc ? defaultZoneIanaNameDesc.get : null
);
