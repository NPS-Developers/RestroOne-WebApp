/**
 * SaaS Subscription Evaluation & Expiry Lockout Guard
 * Evaluates `restaurants/{restaurantId}.subscription` and enforces read-only lockout when expired.
 */

function parseExpiryMs(rawExpiry, nowMs = Date.now()) {
  if (!rawExpiry) return nowMs + 30 * 24 * 60 * 60 * 1000;
  if (typeof rawExpiry === "number") return Number.isFinite(rawExpiry) ? rawExpiry : nowMs;
  if (typeof rawExpiry === "string") {
    const trimmed = rawExpiry.trim();
    if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10) || nowMs;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : nowMs;
  }
  if (typeof rawExpiry?.toMillis === "function") return rawExpiry.toMillis();
  if (typeof rawExpiry?.toDate === "function") return rawExpiry.toDate().getTime();
  if (typeof rawExpiry?.seconds === "number") return rawExpiry.seconds * 1000;
  return nowMs;
}

export class SubscriptionExpiredError extends Error {
  constructor(message = "SUBSCRIPTION_EXPIRED") {
    super(message);
    this.name = "SubscriptionExpiredError";
    this.code = "functions/failed-precondition";
    this.isSubscriptionExpired = true;
  }
}

export function isSubscriptionExpiredError(err) {
  if (!err) return false;
  if (err.isSubscriptionExpired === true) return true;
  const msg = String(err.message || err.details || err || "").toUpperCase();
  return msg.includes("SUBSCRIPTION_EXPIRED");
}

const PAID_ACTIVE_STATUSES = new Set([
  "ACTIVE_YEARLY",
  "YEARLY",
  "ACTIVE_MONTHLY",
  "MONTHLY",
  "ACTIVE",
  "PAID",
]);

/**
 * Evaluates restaurant subscription status & remaining days.
 * @param {object} source - Workspace or raw restaurant document
 * @param {number} [nowMs=Date.now()]
 * @returns {{ isExpired: boolean, status: string, daysRemaining: number, expiryMs: number, bannerLevel: "active"|"expired", planLabel: string }}
 */
export function evaluateSubscription(source = {}, nowMs = Date.now()) {
  const sub = source?.subscription || {};
  const rawStatus = String(sub.status || source?.subscriptionStatus || source?.plan || "TRIAL")
    .trim()
    .toUpperCase();

  const rawExpiry =
    sub.expiryDateTimestamp ??
    sub.expiryMs ??
    sub.expiryDate ??
    sub.endDate ??
    sub.trialEndsAt ??
    source?.expiryDateTimestamp ??
    source?.trialEndsAt;

  const expiryMs = parseExpiryMs(rawExpiry, nowMs);
  const daysRemaining = expiryMs > nowMs ? Math.ceil((expiryMs - nowMs) / (1000 * 60 * 60 * 24)) : 0;
  const isPaidStatus = PAID_ACTIVE_STATUSES.has(rawStatus);

  let isExpired = false;
  let evaluatedStatus = rawStatus;

  if (isPaidStatus) {
    isExpired = expiryMs <= nowMs;
    evaluatedStatus = isExpired ? "EXPIRED" : rawStatus;
  } else if (rawStatus === "TRIAL" || rawStatus === "ACTIVE_TRIAL") {
    isExpired = daysRemaining <= 0 || expiryMs <= nowMs;
    evaluatedStatus = isExpired ? "EXPIRED" : "TRIAL";
  } else {
    isExpired = true;
    evaluatedStatus = "EXPIRED";
  }

  return {
    isExpired,
    status: evaluatedStatus,
    daysRemaining,
    expiryMs,
    bannerLevel: isExpired ? "expired" : "active",
    planLabel: sub.planName || sub.planId || sub.plan || evaluatedStatus || "Account Plan",
  };
}
