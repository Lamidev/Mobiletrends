const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const {
  PASSWORD_RESET_REQUEST_TEMPLATE,
  PASSWORD_RESET_SUCCESS_TEMPLATE,
  VERIFICATION_EMAIL_TEMPLATE,
  WELCOME_EMAIL_TEMPLATE,
  ORDER_RECEIPT_TEMPLATE,
  ORDER_STATUS_UPDATE_TEMPLATE,
  NEWSLETTER_SUBSCRIPTION_TEMPLATE,
  ADMIN_NEWSLETTER_NOTIFICATION_TEMPLATE,
} = require("./email-template.js");
const { resendClient, senderFrom } = require("./resend.config.js");

const MAIL_USER_INFO = process.env.ADMIN_EMAIL || "Mobiletrendsltd@gmail.com";
const FRONTEND_URL = process.env.FRONTEND_URL || "https://mobiletrends.ng";

const escapeHtml = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Unified Resend sender helper
const sendWithResend = async ({ to, subject, html }, contextLabel) => {
  if (!resendClient) {
    console.warn(
      `[Resend] RESEND_API_KEY is not configured. Skipped sending "${subject}" to ${to}.`
    );
    return false;
  }

  try {
    const recipients = Array.isArray(to) ? to : [to];
    const { data, error } = await resendClient.emails.send({
      from: senderFrom,
      to: recipients,
      replyTo: MAIL_USER_INFO,
      subject,
      html,
    });

    if (error) {
      console.error(`[Resend] ${contextLabel}:`, error);
      return false;
    }

    console.log(`[Resend] Sent "${subject}" (${data?.id || "ok"})`);
    return true;
  } catch (err) {
    console.error(`[Resend] ${contextLabel}:`, err.message || err);
    return false;
  }
};

// Format order ID consistently - handle both string and ObjectId
const formatOrderId = (id) => {
  if (!id) return "N/A";
  const idString = id.toString ? id.toString() : String(id);
  return `ORD${idString.slice(-8).toUpperCase()}`;
};

// Format Naira amounts with commas
const formatNaira = (amount) => {
  if (!amount) return "₦0";
  return `₦${Number(amount).toLocaleString("en-NG")}`;
};

// 1. Send Verification Email
exports.sendVerificationEmail = async (email, verificationToken) => {
  const html = VERIFICATION_EMAIL_TEMPLATE.replace(
    "{verificationCode}",
    verificationToken
  );

  return sendWithResend(
    {
      to: email,
      subject: "Verify your email - Mobiletrends",
      html,
    },
    "Error sending verification email"
  );
};

// 2. Send Welcome Email
exports.sendWelcomeEmail = async (email, userName) => {
  const html = WELCOME_EMAIL_TEMPLATE.replace(
    /{userName}/g,
    userName || "Valued Customer"
  ).replace(/{shopURL}/g, `${FRONTEND_URL}/shop/listing`);

  return sendWithResend(
    {
      to: email,
      subject: "Welcome to Mobiletrends Systems Limited!",
      html,
    },
    "Error sending welcome email"
  );
};

// 3. Send Password Reset Email
exports.sendPasswordResetEmail = async (email, resetURL) => {
  const html = PASSWORD_RESET_REQUEST_TEMPLATE.replace("{resetURL}", resetURL);

  return sendWithResend(
    {
      to: email,
      subject: "Reset your password - Mobiletrends",
      html,
    },
    "Error sending password reset email"
  );
};

// 4. Send Password Reset Success Email
exports.sendResetSuccessEmail = async (email) => {
  return sendWithResend(
    {
      to: email,
      subject: "Password Reset Successful - Mobiletrends",
      html: PASSWORD_RESET_SUCCESS_TEMPLATE,
    },
    "Error sending password reset success email"
  );
};

// 5. Send Order Receipt Email
exports.sendReceiptEmail = async (email, order) => {
  try {
    const cartItemsHTML = (order.cartItems || [])
      .map(
        (item) =>
          `<li>${item.title} — ${formatNaira(item.price)} × ${item.quantity} = <strong>${formatNaira(
            item.price * item.quantity
          )}</strong></li>`
      )
      .join("");

    const addressInfo = `
      ${escapeHtml(order.addressInfo?.fullName)}<br>
      ${escapeHtml(order.addressInfo?.address)}<br>
      ${escapeHtml(order.addressInfo?.lga)}<br>
      ${escapeHtml(order.addressInfo?.state)}<br>
      ${escapeHtml(order.addressInfo?.phone)}
    `;

    const html = ORDER_RECEIPT_TEMPLATE.replace(
      /{userName}/g,
      escapeHtml(order.payerId || order.addressInfo?.fullName || "Customer")
    )
      .replace(/{orderId}/g, formatOrderId(order._id))
      .replace(/{paymentStatus}/g, order.paymentStatus || "Confirmed")
      .replace(
        /{orderPrice}/g,
        formatNaira((order.totalAmount || 0) - (order.deliveryPrice || 0))
      )
      .replace(/{deliveryPrice}/g, formatNaira(order.deliveryPrice || 0))
      .replace(/{totalAmount}/g, formatNaira(order.totalAmount || 0))
      .replace(/{cartItems}/g, cartItemsHTML)
      .replace(/{addressInfo}/g, addressInfo);

    return sendWithResend(
      {
        to: email,
        subject: `Your Mobiletrends Order Receipt (#${formatOrderId(order._id)})`,
        html,
      },
      "Error sending order receipt email"
    );
  } catch (error) {
    console.error("[Resend] Error building order receipt email:", error);
    return false;
  }
};

// 5b. Send Admin New Paid Order Alert Email
exports.sendAdminNewOrderNotification = async (order) => {
  try {
    const itemsHtml = (order.cartItems || [])
      .map(
        (item) =>
          `<li><strong>${escapeHtml(item.title)}</strong> × ${Number(item.quantity || 1)} — ${formatNaira(
            Number(item.price || 0) * Number(item.quantity || 1)
          )}</li>`
      )
      .join("");

    const customerType = order.isGuest ? "Guest" : "Registered Member";
    const html = `
      <div style="font-family: Arial, sans-serif; color: #111827; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #111344;">New Verified Paid Order (#${formatOrderId(order._id)})</h2>
        <p><strong>Payment Gateway:</strong> ${escapeHtml((order.paymentMethod || "bachs").toUpperCase())} (Verified Paid)</p>
        <p><strong>Bachs Session ID:</strong> ${escapeHtml(order.paymentId || "N/A")}</p>
        <p><strong>Amount Paid:</strong> ${formatNaira(order.paidAmount || order.totalAmount)}</p>
        <p><strong>Customer (${customerType}):</strong> ${escapeHtml(order.addressInfo?.fullName || "N/A")} (${escapeHtml(order.payerId || order.addressInfo?.email || "N/A")})</p>
        <p><strong>Phone:</strong> ${escapeHtml(order.addressInfo?.phone || "N/A")}</p>
        <p><strong>Delivery Address:</strong> ${escapeHtml(order.addressInfo?.address || "")}, ${escapeHtml(order.addressInfo?.lga || "")}, ${escapeHtml(order.addressInfo?.state || "")}</p>
        ${order.addressInfo?.notes ? `<p><strong>Delivery Notes:</strong> ${escapeHtml(order.addressInfo.notes)}</p>` : ""}
        <h3>Items Ordered:</h3>
        <ul>${itemsHtml}</ul>
        <p><a href="${FRONTEND_URL}/admin/orders" style="display:inline-block;padding:10px 18px;background:#111344;color:#fff;text-decoration:none;border-radius:6px;">Open Admin Orders</a></p>
      </div>
    `;

    return sendWithResend(
      {
        to: MAIL_USER_INFO,
        subject: `New Paid Order #${formatOrderId(order._id)} (${formatNaira(order.totalAmount)})`,
        html,
      },
      "Error sending admin new order alert"
    );
  } catch (error) {
    console.error("[Resend] Error building admin new order email:", error);
    return false;
  }
};

// 6. Send Newsletter Welcome Email
exports.sendNewsletterWelcomeEmail = async (email) => {
  return sendWithResend(
    {
      to: email,
      subject: "Welcome to Mobiletrends Updates!",
      html: NEWSLETTER_SUBSCRIPTION_TEMPLATE,
    },
    "Error sending newsletter welcome email"
  );
};

// 7. Send Newsletter Admin Notification
exports.sendNewsletterAdminNotification = async (subscriberEmail) => {
  const html = ADMIN_NEWSLETTER_NOTIFICATION_TEMPLATE.replace(
    "{subscriberEmail}",
    escapeHtml(subscriberEmail)
  ).replace("{subscriptionDate}", new Date().toLocaleString());

  return sendWithResend(
    {
      to: MAIL_USER_INFO,
      subject: "New Newsletter Subscriber - Mobiletrends",
      html,
    },
    "Error sending newsletter admin notification"
  );
};

// 8. Send Order Status Update Email
exports.sendOrderStatusUpdateEmail = async (email, order, newStatus) => {
  try {
    const s = (newStatus || "").toLowerCase();
    let statusTitle = "Order Updated";
    let statusLabel = "Updated";
    let statusMessage = "There has been an update to your order.";
    let statusBadgeBg = "#f1f5f9";
    let statusBadgeColor = "#334155";
    let subject = `Order #${formatOrderId(order._id)} Update - Mobiletrends`;

    if (s.includes("confirm")) {
      statusTitle = "Order Confirmed";
      statusLabel = "Confirmed";
      statusMessage = "Your payment has been reconciled and your order has been confirmed! Our warehouse team is now packaging and quality-testing your device for dispatch.";
      statusBadgeBg = "#dcfce7";
      statusBadgeColor = "#166534";
      subject = `Your Mobiletrends Order #${formatOrderId(order._id)} is Confirmed`;
    } else if (s.includes("ship")) {
      statusTitle = "Order Dispatched & Shipped";
      statusLabel = "In Transit";
      statusMessage = "Great news! Your package has been dispatched and is currently on its way with our trusted logistics courier/rider.";
      statusBadgeBg = "#f3e8ff";
      statusBadgeColor = "#6b21a8";
      subject = `Your Mobiletrends Order #${formatOrderId(order._id)} is On Its Way!`;
    } else if (s.includes("deliver")) {
      statusTitle = "Order Delivered";
      statusLabel = "Delivered";
      statusMessage = "Your order has been successfully delivered. Thank you for choosing Mobiletrends Systems Limited! If you have any questions or feedback, we would love to hear from you.";
      statusBadgeBg = "#e0e7ff";
      statusBadgeColor = "#3730a3";
      subject = `Your Mobiletrends Order #${formatOrderId(order._id)} Has Been Delivered!`;
    } else if (s.includes("cancel") || s.includes("reject")) {
      statusTitle = "Order Cancelled";
      statusLabel = "Cancelled";
      statusMessage = "Your order has been cancelled. If you believe this is an error or would like to discuss a refund or re-order, please reply to this email or call our team.";
      statusBadgeBg = "#fee2e2";
      statusBadgeColor = "#991b1b";
      subject = `Mobiletrends Order #${formatOrderId(order._id)} - Cancelled`;
    }

    const cartItemsHTML = (order.cartItems || [])
      .map((item) => {
        const variants = [
          item.selectedCondition,
          item.selectedStorage,
          item.selectedRam ? `${item.selectedRam} RAM` : null,
          item.selectedColor,
        ]
          .filter(Boolean)
          .join(" · ");

        return `<li><strong>${item.title}</strong>${variants ? ` (${variants})` : ""} — ${formatNaira(item.price)} × ${item.quantity} = <strong>${formatNaira((Number(item.price) || 0) * (Number(item.quantity) || 1))}</strong></li>`;
      })
      .join("");

    const addressInfo = `
      ${order.addressInfo?.fullName || ""}<br>
      ${order.addressInfo?.address || ""}<br>
      ${order.addressInfo?.lga || ""}${order.addressInfo?.lga && order.addressInfo?.state ? ", " : ""}${order.addressInfo?.state || ""}<br>
      ${order.addressInfo?.phone || ""}
    `;

    const html = ORDER_STATUS_UPDATE_TEMPLATE
      .replace(/{userName}/g, order.addressInfo?.fullName || order.payerId || "Valued Customer")
      .replace(/{statusTitle}/g, statusTitle)
      .replace(/{statusLabel}/g, statusLabel)
      .replace(/{statusMessage}/g, statusMessage)
      .replace(/{statusBadgeBg}/g, statusBadgeBg)
      .replace(/{statusBadgeColor}/g, statusBadgeColor)
      .replace(/{orderId}/g, formatOrderId(order._id))
      .replace(/{totalAmount}/g, formatNaira(order.totalAmount || 0))
      .replace(/{cartItems}/g, cartItemsHTML || "<li>1x Device</li>")
      .replace(/{addressInfo}/g, addressInfo);

    return sendWithResend(
      {
        to: email,
        subject,
        html,
      },
      "Error sending order status update email"
    );
  } catch (error) {
    console.error("[Resend] Error building order status update email:", error);
    return false;
  }
};
