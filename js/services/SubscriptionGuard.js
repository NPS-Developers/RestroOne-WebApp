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
  "ACTIVE_SIX_MONTHS",
  "SIX_MONTHS",
  "ACTIVE",
  "PAID",
]);

export function formatPassValidityDate(expiryMs) {
  const ms = Number(expiryMs || 0);
  if (!ms || !Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export function formatOwnerPassBadge(sub = {}) {
  const status = String(sub.status || "").toUpperCase();
  const validTill = formatPassValidityDate(sub.expiryMs);
  const dateSuffix = validTill ? ` (Valid till ${validTill})` : "";
  if (status === "ACTIVE_YEARLY" || status === "YEARLY") {
    return `⭐ 12 Months Owner Pass${dateSuffix}`;
  }
  if (status === "ACTIVE_SIX_MONTHS" || status === "SIX_MONTHS") {
    return `⭐ 6 Months Owner Pass${dateSuffix}`;
  }
  if (status === "TRIAL" && !sub.isExpired) {
    return `👑 30-Day Free Trial (${Number(sub.daysRemaining || 0)}d left)`;
  }
  if (sub.isExpired) {
    return "⛔ Subscription Expired";
  }
  return `⭐ ${sub.planLabel || "Owner Pass"}${dateSuffix}`;
}

/**
 * Evaluates restaurant subscription status & remaining days.
 * @param {object} source - Workspace or raw restaurant document
 * @param {number} [nowMs=Date.now()]
 * @returns {{ isExpired: boolean, status: string, daysRemaining: number, expiryMs: number, bannerLevel: "active"|"expired", planLabel: string }}
 */
export function evaluateSubscription(source = {}, nowMs = Date.now()) {
  const sub = source?.subscription || {};
  const fallbackPlan =
    source?.plan && String(source.plan).trim().toUpperCase() !== "ACCOUNT PLAN"
      ? source.plan
      : "";
  const rawStatus = String(sub.status || source?.subscriptionStatus || fallbackPlan || "TRIAL")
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

  const defaultPlanLabel =
    evaluatedStatus === "ACTIVE_YEARLY"
      ? "12 Months Owner Pass"
      : evaluatedStatus === "ACTIVE_SIX_MONTHS"
        ? "6 Months Owner Pass"
        : evaluatedStatus === "TRIAL"
          ? "30-Day Free Trial"
          : evaluatedStatus || "Account Plan";

  return {
    isExpired,
    status: evaluatedStatus,
    daysRemaining,
    expiryMs,
    bannerLevel: isExpired ? "expired" : "active",
    planLabel: sub.planName || sub.planId || sub.plan || defaultPlanLabel,
  };
}

export function isSetupBonusClaimed(workspace = {}, sub = evaluateSubscription(workspace)) {
  const rawSub = workspace?.subscription || {};
  return Boolean(
    rawSub.hasEarnedSetupBonus ||
      workspace?.hasEarnedSetupBonus ||
      rawSub.bonusClaimed ||
      rawSub.setupBonusClaimed ||
      rawSub.hasClaimedSetupBonus ||
      rawSub.setupBonusGranted ||
      rawSub.bonusGranted ||
      rawSub.bonusGrantedAt ||
      Number(rawSub.bonusDays || rawSub.bonusDaysGranted || 0) > 0 ||
      (sub?.status === "TRIAL" && Number(sub?.daysRemaining || 0) > 30),
  );
}
