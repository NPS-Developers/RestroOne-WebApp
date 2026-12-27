/**
 * MultiRestro Web Subscription Checkout Service (Razorpay + Firebase Cloud Functions)
 */
import { callFunction } from "../config/firebase.js";
import { Logger } from "../utils/Logger.js";
import { SessionCache } from "../utils/SessionCache.js";
import { closeModal, notify } from "../views/UIHelper.js";

const RAZORPAY_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

function ensureRazorpayLoaded() {
  if (typeof window !== "undefined" && typeof window.Razorpay === "function") {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Failed to load Razorpay Checkout")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = RAZORPAY_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Razorpay Checkout"));
    document.head.appendChild(script);
  });
}

export async function startSubscriptionCheckout({ planKey, restaurantId, session }) {
  if (!restaurantId) throw new Error("No active restaurant selected");
  const normalizedKey = String(planKey || "").trim().toLowerCase();
  const selectedPlanId =
    normalizedKey === "yearly" || normalizedKey === "single_res_yearly"
      ? "single_res_yearly"
      : normalizedKey === "six_months" || normalizedKey === "single_res_six_months"
        ? "single_res_six_months"
        : "";
  if (!selectedPlanId) {
    throw new Error(`Unsupported subscription plan: ${planKey}`);
  }

  Logger.info("Subscription", "Creating Razorpay order", { planId: selectedPlanId, restaurantId });
  await ensureRazorpayLoaded();
  Logger.debug("Subscription", "Razorpay SDK ready; calling createSubscriptionPaymentOrder", { planId: selectedPlanId });
  let orderData;
  try {
    orderData = await callFunction("createSubscriptionPaymentOrder", {
      planId: selectedPlanId,
      restaurantId,
    });
  } catch (err) {
    Logger.error("Subscription", "createSubscriptionPaymentOrder failed", {
      code: err?.code,
      message: err?.message,
      details: err?.details,
    });
    throw err;
  }

  Logger.debug("Subscription", "createSubscriptionPaymentOrder response", {
    hasOrderId: Boolean(orderData?.orderId),
    hasKeyId: Boolean(orderData?.keyId),
    amount: orderData?.amount ?? orderData?.numericPrice,
  });

  if (!orderData?.orderId || !orderData?.keyId) {
    Logger.error("Subscription", "Invalid orderData returned from createSubscriptionPaymentOrder", orderData);
    throw new Error("Unable to initialize subscription payment order");
  }

  const fallbackPaise = selectedPlanId === "single_res_yearly" ? 699900 : 399900;
  const amountPaise = Number(orderData.amount) || Math.round(Number(orderData.numericPrice || 0) * 100) || fallbackPaise;

  return new Promise((resolve, reject) => {
    const options = {
      key: orderData.keyId,
      amount: amountPaise,
      currency: "INR",
      name: "MultiRestro",
      description: "Restaurant Owner Subscription Pass",
      order_id: orderData.orderId,
      handler: async (response) => {
        try {
          Logger.info("Subscription", "Verifying Razorpay payment", {
            orderId: response.razorpay_order_id,
            planId: selectedPlanId,
          });
          const verifyResult = await callFunction("verifyAndActivateSubscription", {
            paymentId: response.razorpay_payment_id,
            orderId: response.razorpay_order_id,
            signature: response.razorpay_signature,
            gateway: "RAZORPAY",
            planId: selectedPlanId,
            restaurantId,
          });

          if (verifyResult?.success || verifyResult?.data?.success) {
            Logger.success("Subscription", "Subscription pass activated successfully", {
              planId: selectedPlanId,
              restaurantId,
            });
            closeModal();
            Logger.info("Subscription", "Clearing SessionCache before reload after activation", { restaurantId });
            SessionCache.clearAll();
            notify("Subscription pass activated successfully!");
            window.location.reload();
            resolve(verifyResult);
          } else {
            throw new Error(verifyResult?.message || "Subscription verification failed");
          }
        } catch (err) {
          Logger.error("Subscription", "Verification failed", err);
          reject(err);
        }
      },
      prefill: {
        name: session?.name || "",
        contact: session?.mobile || "",
      },
      theme: {
        color: "#D97706",
      },
      modal: {
        ondismiss: () => {
          Logger.warn("Subscription", "Razorpay checkout dismissed by user", { planId: selectedPlanId });
          resolve(null);
        },
      },
    };

    const rzp = new window.Razorpay(options);
    rzp.on("payment.failed", (resp) => {
      const errMsg = resp?.error?.description || "Payment failed. Please try again.";
      Logger.error("Subscription", "Razorpay payment failed", resp?.error);
      reject(new Error(errMsg));
    });
    Logger.info("Subscription", "Opening Razorpay checkout modal", {
      orderId: orderData.orderId,
      amountPaise,
      planId: selectedPlanId,
    });
    rzp.open();
  });
}
