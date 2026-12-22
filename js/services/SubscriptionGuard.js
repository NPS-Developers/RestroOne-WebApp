/**
 * SaaS Subscription Evaluation & Expiry Lockout Guard
 * Evaluates `restaurants/{restaurantId}.subscription` and enforces read-only lockout when expired.
 */

function toMillis(val) {
  if (!val) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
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

/**
 * Evaluates restaurant subscription status & remaining days.
 * @param {object} source - Workspace or raw restaurant document
 * @param {number} [nowMs=Date.now()]
 * @returns {{ isExpired: boolean, status: string, daysRemaining: number|null, expiryMs: number, bannerLevel: "none"|"warning"|"urgent"|"expired", planLabel: string }}
 */
export function evaluateSubscription(source = {}, nowMs = Date.now()) {
  const sub = source?.subscription || {};
  const status = String(sub.status || source?.subscriptionStatus || source?.plan || "")
    .trim()
    .toUpperCase();

  const expiryMs = toMillis(
    sub.expiryDateTimestamp ??
      sub.expiryDate ??
      sub.endDate ??
      sub.trialEndsAt ??
      source?.expiryDateTimestamp ??
      source?.trialEndsAt,
  );

  const rawTrialDays = sub.trialDaysRemaining ?? source?.trialDaysRemaining;
  const hasTrialDays = rawTrialDays !== undefined && rawTrialDays !== null && rawTrialDays !== "";
  const explicitDays = hasTrialDays ? Number(rawTrialDays) : null;
  const computedDays = expiryMs > 0 ? Math.ceil((expiryMs - nowMs) / 86400000) : null;

  let daysRemaining = null;
  if (Number.isFinite(explicitDays) && Number.isFinite(computedDays)) {
    daysRemaining = Math.min(explicitDays, computedDays);
  } else if (Number.isFinite(explicitDays)) {
    daysRemaining = explicitDays;
  } else if (Number.isFinite(computedDays)) {
    daysRemaining = computedDays;
  }

  const isExpired =
    status === "EXPIRED" ||
    (expiryMs > 0 && expiryMs <= nowMs) ||
    (status === "TRIAL" && daysRemaining !== null && daysRemaining <= 0);

  let bannerLevel = "none";
  if (isExpired) {
    bannerLevel = "expired";
  } else if (daysRemaining !== null) {
    if (daysRemaining <= 1) bannerLevel = "urgent";
    else if (daysRemaining <= 5) bannerLevel = "warning";
  }

  return {
    isExpired,
    status: status || "TRIAL",
    daysRemaining,
    expiryMs,
    bannerLevel,
    planLabel: sub.planName || sub.plan || status || "Account Plan",
  };
}
