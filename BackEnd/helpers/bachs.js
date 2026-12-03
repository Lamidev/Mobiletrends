const crypto = require("node:crypto");

const getBachsApiKey = () => {
  const apiKey = process.env.BACHS_API_KEY;
  if (!apiKey) {
    throw new Error("BACHS_API_KEY is not configured in environment variables");
  }
  return apiKey.trim();
};

const getBachsBaseUrl = () => {
  const env = (process.env.BACHS_ENV || "").toLowerCase().trim();
  const apiKey = process.env.BACHS_API_KEY || "";
  if (env === "sandbox" || apiKey.startsWith("sk_sandbox_")) {
    return "https://sandbox-api.bachs.io";
  }
  return "https://api.bachs.io";
};

const bachsRequest = async (path, options = {}) => {
  const apiKey = getBachsApiKey();
  const baseUrl = getBachsBaseUrl();
  const url = `${baseUrl}${path}`;

  const response = await fetch(url, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const rawText = await response.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { raw: rawText };
  }

  if (!response.ok) {
    const errMsg =
      data?.message ||
      data?.error?.message ||
      data?.error ||
      `Bachs API request failed with status ${response.status}`;
    const err = new Error(errMsg);
    err.status = response.status;
    err.response = data;
    throw err;
  }

  return data;
};

/**
 * Create a hosted Bachs Checkout Session for a dynamic NGN amount.
 */
const createCheckoutSession = async ({
  amount,
  currency = "NGN",
  customer,
  successUrl,
  cancelUrl,
  metadata = {},
  idempotencyKey = null,
}) => {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error("Invalid checkout amount");
  }

  const payload = {
    pricing: {
      amount: numericAmount.toFixed(2),
      currency,
    },
    metadata: Object.fromEntries(
      Object.entries(metadata)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => [k, String(v)])
    ),
  };

  if (customer && (customer.email || customer.name)) {
    payload.customer = {};
    if (customer.email) payload.customer.email = customer.email;
    if (customer.name) payload.customer.name = customer.name;
  }

  if (successUrl) {
    payload.success_url = successUrl;
  }

  if (cancelUrl) {
    payload.cancel_url = cancelUrl;
  }

  const headers = {};
  if (idempotencyKey) {
    headers["Idempotency-Key"] = String(idempotencyKey);
  }

  const response = await bachsRequest("/v1/checkout-sessions", {
    method: "POST",
    headers,
    body: payload,
  });

  const session =
    response?.data && (response.data.checkout_id || response.data.id)
      ? response.data
      : response;

  return {
    id: session.checkout_id || session.id,
    checkoutUrl: session.checkout_url || session.url,
    status: session.status,
    amount: session.amount,
    currency: session.currency || currency,
    raw: session,
  };
};

/**
 * Retrieve a Checkout Session from Bachs to verify its payment status.
 */
const getCheckoutSession = async (sessionId) => {
  if (!sessionId) {
    throw new Error("Missing Bachs checkout session ID");
  }

  const response = await bachsRequest(
    `/v1/checkout-sessions/${encodeURIComponent(sessionId)}`,
    { method: "GET" }
  );

  const session =
    response?.data && (response.data.checkout_id || response.data.id)
      ? response.data
      : response;

  return {
    ...session,
    id: session.checkout_id || session.id,
  };
};

/**
 * Check whether a Bachs checkout session or collection payload represents a paid transaction.
 */
const isSessionPaid = (session) => {
  if (!session || typeof session !== "object") return false;
  const status = String(session.status || "").toLowerCase();
  const paymentStatus = String(session.payment_status || "").toLowerCase();

  if (paymentStatus === "paid" || paymentStatus === "succeeded") {
    return true;
  }
  if (
    (status === "completed" || status === "complete" || status === "succeeded" || status === "paid") &&
    paymentStatus !== "unpaid" &&
    paymentStatus !== "failed"
  ) {
    return true;
  }
  return false;
};

const safeHexEqual = (sigHex, expectedHex) => {
  try {
    const a = Buffer.from(String(sigHex || "").trim(), "hex");
    const b = Buffer.from(String(expectedHex || "").trim(), "hex");
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
};

/**
 * Verify incoming Bachs webhook HMAC-SHA256 signature against the raw request body.
 * Supports X-Bachs-Signature-V2 ("t=...,v1=...") and X-Bachs-Signature / Bachs-Signature.
 */
const verifyWebhookSignature = (headers, rawBody, toleranceSeconds = 300) => {
  const secret = (process.env.BACHS_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    throw new Error("BACHS_WEBHOOK_SECRET is not configured");
  }
  if (typeof rawBody !== "string") {
    throw new Error("Missing raw request body for webhook verification");
  }

  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    lowerHeaders[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  }

  const sigV2 = lowerHeaders["x-bachs-signature-v2"];
  const sigV1 = lowerHeaders["x-bachs-signature"] || lowerHeaders["bachs-signature"];
  const timestampHeader = lowerHeaders["x-bachs-timestamp"] || lowerHeaders["bachs-timestamp"];

  // 1. Prefer V2 header format: "t=1760000000,v1=abc...,v1=def..."
  const v2Candidate =
    sigV2 || (sigV1 && sigV1.includes("t=") && sigV1.includes("v1=") ? sigV1 : null);

  if (v2Candidate) {
    const tMatch = v2Candidate.match(/(?:^|,)t=(\d+)/);
    const timestamp = tMatch ? tMatch[1] : null;
    if (!timestamp) {
      throw new Error("Missing timestamp in Bachs signature header");
    }

    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - parseInt(timestamp, 10)) > toleranceSeconds) {
      throw new Error("Webhook timestamp outside tolerance window");
    }

    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");

    const v1Matches = [...v2Candidate.matchAll(/v1=([a-fA-F0-9]+)/g)].map((m) => m[1]);
    if (v1Matches.length === 0) {
      throw new Error("No v1 signature found in Bachs signature header");
    }

    const valid = v1Matches.some((sig) => safeHexEqual(sig, expected));
    if (!valid) {
      throw new Error("Invalid Bachs webhook signature (v2)");
    }
    return true;
  }

  // 2. Fallback to X-Bachs-Signature / Bachs-Signature + X-Bachs-Timestamp
  if (!sigV1) {
    throw new Error("Missing Bachs webhook signature header");
  }

  const cleanSig = sigV1.replace(/^sha256=/i, "").trim();

  if (!timestampHeader) {
    throw new Error("Missing Bachs webhook timestamp header");
  }

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(timestampHeader, 10)) > toleranceSeconds) {
    throw new Error("Webhook timestamp outside tolerance window");
  }

  const expectedWithTs = crypto
    .createHmac("sha256", secret)
    .update(`${timestampHeader}.${rawBody}`)
    .digest("hex");

  if (safeHexEqual(cleanSig, expectedWithTs)) {
    return true;
  }

  throw new Error("Invalid Bachs webhook signature");
};

module.exports = {
  createCheckoutSession,
  getCheckoutSession,
  isSessionPaid,
  verifyWebhookSignature,
  getBachsBaseUrl,
};
