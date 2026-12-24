/**
 * +91 Mobile Number Validator & Formatter
 */
export class PhoneFormatter {
  /** Standardize 10-digit Indian mobile numbers to `+91XXXXXXXXXX`. */
  static format(phone) {
    const cleanDigits = String(phone || "").replace(/\D/g, "");
    if (cleanDigits.length === 10) return `+91${cleanDigits}`;
    if (cleanDigits.length === 12 && cleanDigits.startsWith("91")) return `+${cleanDigits}`;
    if (cleanDigits.length > 10 && cleanDigits.endsWith(cleanDigits.slice(-10))) {
      const last10 = cleanDigits.slice(-10);
      if (/^[6-9]\d{9}$/.test(last10) && cleanDigits.startsWith("91")) return `+91${last10}`;
    }
    return String(phone || "").trim();
  }

  /** Format mobile/contact number in Indian E.164 (`+91XXXXXXXXXX`) for Firestore storage. */
  static formatE164(phone) {
    return PhoneFormatter.format(phone);
  }

  /** Format mobile/contact number with a space (`+91 xxxxxxxxxx`) matching Android schema. */
  static formatWithSpace(phone) {
    if (!phone) return "";
    const raw = String(phone).trim();
    const digits = raw.replace(/[^0-9]/g, "");
    if (digits.length === 10) return `+91 ${digits}`;
    if (digits.length === 12 && digits.startsWith("91")) return `+91 ${digits.substring(2)}`;
    if (raw.startsWith("+91") && !raw.includes(" ")) return `+91 ${raw.substring(3).trim()}`;
    return raw;
  }

  /**
   * Normalize a mobile input into `{ digits10, e164 }`.
   * Accepts 10-digit Indian numbers, `91XXXXXXXXXX`, `+91XXXXXXXXXX`, or valid E.164.
   */
  static normalize(input) {
    const raw = String(input || "").trim().replace(/[ ()-]/g, "");
    if (/^\d{10}$/.test(raw)) return { digits10: raw, e164: "+91" + raw };
    if (/^91\d{10}$/.test(raw)) return { digits10: raw.slice(2), e164: "+" + raw };
    if (/^\+91\d{10}$/.test(raw)) return { digits10: raw.slice(3), e164: raw };
    if (/^\+[1-9]\d{7,14}$/.test(raw)) return { digits10: raw.slice(-10), e164: raw };
    throw new Error("Enter a valid 10-digit mobile number or E.164 phone number");
  }

  /** Validate a 10-digit Indian mobile number starting with 6-9. */
  static isValidIndianMobile(input) {
    try {
      const { digits10 } = PhoneFormatter.normalize(input);
      return /^[6-9]\d{9}$/.test(digits10);
    } catch {
      return false;
    }
  }

  /** Format as `+91 XXXXX XXXXX` for UI display. */
  static formatDisplay(input) {
    try {
      const { digits10 } = PhoneFormatter.normalize(input);
      return `+91 ${digits10.slice(0, 5)} ${digits10.slice(5)}`;
    } catch {
      return String(input || "").trim();
    }
  }
}
