const jwt = require("jsonwebtoken");
const {
  createCheckoutSession,
  getCheckoutSession,
  isSessionPaid,
  verifyWebhookSignature,
} = require("../../helpers/bachs");
const Order = require("../../models/order");
const Cart = require("../../models/cart");
const Product = require("../../models/products");
const DeliverySettings = require("../../models/delivery-settings");
const {
  sendReceiptEmail,
  sendAdminNewOrderNotification,
} = require("../../resend/emails");

/**
 * Idempotently marks an order as paid & confirmed, deducts stock atomically,
 * clears cart, and sends the customer receipt email via Resend.
 * Enforces currency (NGN) and amount >= order.totalAmount before fulfilling.
 */
const fulfillOrderPayment = async (
  orderId,
  { paidAmount = null, paidCurrency = "NGN", bachsChargeId = null, bachsEventId = null } = {}
) => {
  const existingOrder = await Order.findById(orderId);
  if (!existingOrder) {
    return { status: "not_found" };
  }

  // Enforce currency match (prevent multi-currency arbitrage)
  if (paidCurrency && String(paidCurrency).toUpperCase().trim() !== "NGN") {
    return {
      status: "currency_mismatch",
      order: existingOrder,
      receivedCurrency: paidCurrency,
    };
  }

  // Enforce paid amount matches or exceeds authoritative server-side order total
  const numericPaid =
    paidAmount !== null && paidAmount !== undefined && paidAmount !== ""
      ? Number(paidAmount)
      : NaN;

  if (!Number.isFinite(numericPaid) || numericPaid + 0.01 < Number(existingOrder.totalAmount)) {
    return {
      status: "amount_mismatch",
      order: existingOrder,
      expected: existingOrder.totalAmount,
      received: numericPaid,
    };
  }

  const updateFields = {
    paymentStatus: "paid",
    orderStatus: "confirmed",
    orderUpdateDate: new Date(),
    paidAmount: numericPaid,
    paidCurrency: "NGN",
    paidAt: new Date(),
  };
  if (bachsChargeId) updateFields.bachsChargeId = String(bachsChargeId);
  if (bachsEventId) updateFields.bachsEventId = String(bachsEventId);

  // Atomic transition: only ONE concurrent caller can move paymentStatus -> "paid"
  const updatedOrder = await Order.findOneAndUpdate(
    { _id: existingOrder._id, paymentStatus: { $ne: "paid" } },
    { $set: updateFields },
    { new: true }
  );

  if (!updatedOrder) {
    const freshOrder = await Order.findById(existingOrder._id);
    return { status: "already_paid", order: freshOrder };
  }

  // Atomic stock deduction (prevents negative stock & race-condition overselling)
  for (const item of updatedOrder.cartItems || []) {
    try {
      await Product.updateOne(
        { _id: item.productId, totalStock: { $gte: item.quantity } },
        { $inc: { totalStock: -item.quantity } }
      );
    } catch (stockErr) {
      console.error("Stock deduction error:", stockErr);
    }
  }

  // Clear customer's cart
  try {
    if (updatedOrder.userId) {
      await Cart.deleteMany({ userId: updatedOrder.userId });
    }
  } catch (cartError) {
    console.error("Cart deletion error after payment:", cartError);
  }

  // Send receipt email to customer + alert email to admin via Resend
  const recipientEmail = updatedOrder.payerId || updatedOrder.addressInfo?.email;
  if (recipientEmail) {
    try {
      await sendReceiptEmail(recipientEmail, updatedOrder);
    } catch (emailError) {
      console.error("Receipt email error:", emailError);
    }
  }
  try {
    await sendAdminNewOrderNotification(updatedOrder);
  } catch (adminEmailError) {
    console.error("Admin order notification email error:", adminEmailError);
  }

  return { status: "fulfilled", order: updatedOrder };
};

const createOrder = async (req, res) => {
  let createdOrderId = null;

  try {
    const { userId, cartItems, addressInfo, payerId, cartId } = req.body;

    if (!cartItems || !Array.isArray(cartItems) || cartItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Cart is empty",
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!payerId || typeof payerId !== "string" || !emailRegex.test(payerId.trim())) {
      return res.status(400).json({
        success: false,
        message: "A valid payer email address is required",
      });
    }

    if (!addressInfo || typeof addressInfo !== "object") {
      return res.status(400).json({
        success: false,
        message: "Delivery address information is required",
      });
    }

    const cleanFullName = String(addressInfo.fullName || "").trim();
    const cleanAddress = String(addressInfo.address || "").trim();
    const cleanLga = String(addressInfo.lga || "").trim();
    const cleanState = String(addressInfo.state || "").trim();
    const phoneDigits = String(addressInfo.phone || "").replace(/\D/g, "");

    if (cleanFullName.length < 2) {
      return res.status(400).json({
        success: false,
        message: "Recipient full name is required (at least 2 characters)",
      });
    }
    if (cleanAddress.length < 5) {
      return res.status(400).json({
        success: false,
        message: "Please provide a complete delivery street address",
      });
    }
    if (!cleanLga) {
      return res.status(400).json({
        success: false,
        message: "City / LGA is required",
      });
    }
    if (!cleanState) {
      return res.status(400).json({
        success: false,
        message: "Delivery state is required",
      });
    }
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid phone number (10–15 digits)",
      });
    }

    // Authoritative Server-Side Price & Stock Calculation (Prevents Price & Quantity Tampering)
    let calculatedItemsTotal = 0;
    const validatedCartItems = [];

    for (const item of cartItems) {
      const product = await Product.findById(item.productId);
      if (!product) {
        return res.status(404).json({
          success: false,
          message: `Product ${item.title || item.productId} no longer exists`,
        });
      }

      const rawQty = parseInt(item.quantity, 10);
      if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > 50) {
        return res.status(400).json({
          success: false,
          message: `Invalid quantity for ${product.title}`,
        });
      }
      const qty = rawQty;

      if (typeof product.totalStock === "number" && product.totalStock < qty) {
        return res.status(400).json({
          success: false,
          message:
            product.totalStock <= 0
              ? `${product.title} is currently out of stock`
              : `Only ${product.totalStock} unit(s) of ${product.title} available`,
        });
      }

      let unitPrice = 0;

      // Check variant pricing (laptop RAM/storage or mobile storage)
      if (item.selectedRam && item.selectedStorage && Array.isArray(product.laptopVariants)) {
        const matched = product.laptopVariants.find(
          (v) => v.ram === item.selectedRam && v.storage === item.selectedStorage
        );
        if (matched) {
          unitPrice = matched.salePrice > 0 ? matched.salePrice : matched.price;
        }
      } else if (item.selectedStorage && Array.isArray(product.storageVariants)) {
        const matched = product.storageVariants.find(
          (v) => v.size === item.selectedStorage
        );
        if (matched) {
          unitPrice = matched.salePrice > 0 ? matched.salePrice : matched.price;
        }
      }

      // Fallback to base product pricing
      if (!unitPrice || unitPrice <= 0) {
        unitPrice = product.salePrice > 0 ? product.salePrice : product.price;
      }

      if (!unitPrice || unitPrice <= 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid price configuration for ${product.title}`,
        });
      }

      calculatedItemsTotal += unitPrice * qty;

      validatedCartItems.push({
        productId: String(product._id),
        title: product.title,
        image: item.image || product.image,
        price: unitPrice.toString(),
        quantity: qty,
        selectedStorage: item.selectedStorage,
        selectedRam: item.selectedRam,
        selectedColor: item.selectedColor,
        selectedCondition: item.selectedCondition,
      });
    }

    // Authoritative Server-Side Delivery Fee Calculation (Never trust client deliveryPrice)
    const normState = String(addressInfo.state).toLowerCase().trim();
    const normLga = String(addressInfo.lga || "").toLowerCase().trim();
    const isLocal =
      normState === "ondo" ||
      normState.includes("ondo") ||
      normLga.includes("akure") ||
      normState.includes("akure");

    let verifiedDelivery = isLocal ? 3000 : 7000;
    try {
      const deliverySettings = await DeliverySettings.findOne().lean();
      if (deliverySettings) {
        const localRate = Number(
          deliverySettings.localFee ?? deliverySettings.lagosFee ?? 3000
        );
        const nationwideRate = Number(
          deliverySettings.nationwideFee ?? deliverySettings.outsideLagosFee ?? 7000
        );

        // Check for a per-state custom fee override first
        const stateMatch = Array.isArray(deliverySettings.stateFees)
          ? deliverySettings.stateFees.find(
              (entry) =>
                entry?.state &&
                String(entry.state).toLowerCase().trim() === normState
            )
          : null;

        const standardRate =
          stateMatch && Number.isFinite(Number(stateMatch.fee))
            ? Number(stateMatch.fee)
            : isLocal
            ? localRate
            : nationwideRate;

        if (
          deliverySettings.freeDeliveryThreshold > 0 &&
          calculatedItemsTotal >= deliverySettings.freeDeliveryThreshold
        ) {
          verifiedDelivery = 0;
        } else if (Number.isFinite(standardRate) && standardRate >= 0) {
          verifiedDelivery = standardRate;
        }
      }
    } catch (deliveryLookupErr) {
      console.warn("Delivery settings lookup error, using safe default rate:", deliveryLookupErr);
    }

    const calculatedTotalAmount = calculatedItemsTotal + verifiedDelivery;

    // Zero-trust identity binding: only trust a member userId if backed by a verified JWT
    let verifiedJwtUserId = null;
    try {
      let token = req.cookies?.token;
      if (!token || token === "undefined" || token === "null") {
        const authHeader = req.headers?.authorization;
        if (authHeader && authHeader.startsWith("Bearer ")) {
          const bearer = authHeader.split(" ")[1];
          if (bearer && bearer !== "undefined" && bearer !== "null") {
            token = bearer;
          }
        }
      }
      if (token) {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded?.userId) verifiedJwtUserId = String(decoded.userId);
      }
    } catch {
      verifiedJwtUserId = null;
    }

    const isGuestOrder = !verifiedJwtUserId;
    const authoritativeUserId = verifiedJwtUserId
      ? verifiedJwtUserId
      : typeof userId === "string" && userId.startsWith("guest_")
      ? userId
      : `guest_${Date.now()}`;

    const resolvedCartId = cartId || `cart_${authoritativeUserId}_${Date.now()}`;
    const normalizedEmail = payerId.toLowerCase().trim();

    // Anti-Double-Charge: If the same buyer double-clicked checkout within the last 2 minutes
    // with the exact same total & items, reuse the existing open Bachs checkout session.
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    const recentPendingOrder = await Order.findOne({
      payerId: normalizedEmail,
      paymentStatus: "pending",
      paymentMethod: "bachs",
      totalAmount: calculatedTotalAmount,
      orderDate: { $gte: twoMinutesAgo },
      paymentId: { $ne: "" },
      checkoutUrl: { $exists: true, $ne: "" },
    }).sort({ orderDate: -1 });

    if (recentPendingOrder) {
      const sameItems =
        (recentPendingOrder.cartItems || []).length === validatedCartItems.length &&
        validatedCartItems.every((item, idx) => {
          const prev = recentPendingOrder.cartItems[idx];
          return (
            prev &&
            String(prev.productId) === String(item.productId) &&
            Number(prev.quantity) === Number(item.quantity) &&
            String(prev.price) === String(item.price)
          );
        });

      if (sameItems) {
        return res.status(200).json({
          success: true,
          approvalURL: recentPendingOrder.checkoutUrl,
          orderId: recentPendingOrder._id,
          reference: recentPendingOrder.paymentId,
          reusedSession: true,
        });
      }
    }

    // ALWAYS hardcode initial orderStatus & paymentStatus to "pending" (prevents client status injection)
    const newOrder = new Order({
      userId: authoritativeUserId,
      isGuest: isGuestOrder,
      cartId: resolvedCartId,
      cartItems: validatedCartItems,
      addressInfo: {
        ...addressInfo,
        email: addressInfo?.email || normalizedEmail,
      },
      orderStatus: "pending",
      paymentMethod: "bachs",
      paymentStatus: "pending",
      totalAmount: calculatedTotalAmount,
      deliveryPrice: verifiedDelivery,
      orderDate: new Date(),
      orderUpdateDate: new Date(),
      paymentId: "",
      payerId: normalizedEmail,
    });

    await newOrder.save();
    createdOrderId = newOrder._id;

    const clientBaseUrl = (
      process.env.CLIENT_URL ||
      process.env.FRONTEND_URL ||
      "https://mobiletrends.ng"
    ).replace(/\/$/, "");

    const successUrl = `${clientBaseUrl}/shop/payment-return?orderId=${newOrder._id}`;
    const cancelUrl = `${clientBaseUrl}/shop/checkout`;

    const session = await createCheckoutSession({
      amount: calculatedTotalAmount,
      currency: "NGN",
      customer: {
        email: normalizedEmail,
        name: addressInfo?.fullName || undefined,
      },
      successUrl,
      cancelUrl,
      idempotencyKey: `order_${newOrder._id}`,
      metadata: {
        order_id: String(newOrder._id),
        user_id: String(authoritativeUserId),
        cart_id: String(resolvedCartId),
      },
    });

    if (!session || !session.id || !session.checkoutUrl) {
      await Order.findByIdAndDelete(createdOrderId);
      return res.status(500).json({
        success: false,
        message: "Failed to initialize Bachs checkout session",
      });
    }

    newOrder.paymentId = session.id;
    newOrder.checkoutUrl = session.checkoutUrl;
    await newOrder.save();

    return res.status(201).json({
      success: true,
      approvalURL: session.checkoutUrl,
      orderId: newOrder._id,
      reference: session.id,
    });
  } catch (error) {
    console.error("Create order error:", error);
    if (createdOrderId) {
      try {
        await Order.findByIdAndDelete(createdOrderId);
      } catch (cleanupErr) {
        console.error("Failed to clean up pending order:", cleanupErr);
      }
    }
    return res.status(500).json({
      success: false,
      message: error.message || "An error occurred while processing the order",
      error: error.message,
    });
  }
};

const capturePayment = async (req, res) => {
  const { reference, orderId } = req.body;

  try {
    if (!reference && !orderId) {
      return res.status(400).json({
        success: false,
        message: "Missing required field: orderId or reference",
      });
    }

    let order = null;
    if (orderId) {
      order = await Order.findById(orderId);
    } else if (reference) {
      order = await Order.findOne({ paymentId: reference });
    }

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    // Anti-Fraud: Prevent cross-order session replay!
    // Never let a client supply a different order's paid reference for this orderId.
    if (orderId && reference && order.paymentId && reference !== order.paymentId) {
      console.warn(
        `[Security] Reference mismatch on capture: orderId=${orderId} expected=${order.paymentId} got=${reference}`
      );
      return res.status(400).json({
        success: false,
        message: "Payment reference does not match this order",
      });
    }

    // If the Bachs webhook already confirmed & fulfilled this order, return success immediately
    if (order.paymentStatus === "paid") {
      return res.status(200).json({
        success: true,
        message: "Payment confirmed successfully",
        order,
      });
    }

    // Terminal failure states already recorded by webhook
    if (order.paymentStatus === "failed" || order.paymentStatus === "expired") {
      return res.status(400).json({
        success: false,
        paymentState: order.paymentStatus,
        message:
          order.paymentStatus === "expired"
            ? "This checkout session has expired. Please start a new payment."
            : "This payment failed or was declined. No order was confirmed.",
      });
    }

    // Always verify against the authoritative paymentId stored on the order
    const sessionId = order.paymentId;
    if (!sessionId) {
      return res.status(400).json({
        success: false,
        paymentState: "failed",
        message: "Order has no associated Bachs checkout session",
      });
    }

    const session = await getCheckoutSession(sessionId);

    // Cross-check session ID and metadata.order_id against this order
    const verifiedSessionId = session?.checkout_id || session?.id;
    if (verifiedSessionId && verifiedSessionId !== order.paymentId) {
      return res.status(400).json({
        success: false,
        paymentState: "failed",
        message: "Checkout session ID mismatch",
      });
    }
    const metaOrderId = session?.metadata?.order_id || session?.metadata?.orderId;
    if (metaOrderId && String(metaOrderId) !== String(order._id)) {
      console.warn(
        `[Security] Session metadata order_id mismatch: expected=${order._id} got=${metaOrderId}`
      );
      return res.status(400).json({
        success: false,
        paymentState: "failed",
        message: "Checkout session does not belong to this order",
      });
    }

    if (!isSessionPaid(session)) {
      const remoteStatus = String(session?.status || "").toLowerCase();
      const remotePayStatus = String(session?.payment_status || "").toLowerCase();

      if (remoteStatus === "expired") {
        await Order.findOneAndUpdate(
          { _id: order._id, paymentStatus: { $ne: "paid" } },
          { $set: { paymentStatus: "expired", orderStatus: "cancelled", orderUpdateDate: new Date() } }
        );
        return res.status(400).json({
          success: false,
          paymentState: "expired",
          message: "This checkout session has expired. Please return to checkout and try again.",
        });
      }

      if (remoteStatus === "failed" || remotePayStatus === "failed") {
        await Order.findOneAndUpdate(
          { _id: order._id, paymentStatus: { $ne: "paid" } },
          { $set: { paymentStatus: "failed", orderUpdateDate: new Date() } }
        );
        return res.status(400).json({
          success: false,
          paymentState: "failed",
          message: "Payment failed or was declined. Please try another payment method.",
        });
      }

      return res.status(400).json({
        success: false,
        paymentState: "pending",
        message:
          "Payment has not been confirmed yet. If you just paid by bank transfer, please wait a moment and check your Orders page.",
        sessionStatus: session?.status,
        paymentStatus: session?.payment_status,
      });
    }

    const result = await fulfillOrderPayment(order._id, {
      paidAmount: session.amount,
      paidCurrency: session.currency || "NGN",
    });

    if (result.status === "currency_mismatch") {
      return res.status(400).json({
        success: false,
        message: "Payment currency does not match NGN.",
      });
    }

    if (result.status === "amount_mismatch") {
      return res.status(400).json({
        success: false,
        message: "Payment amount does not match order total.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Payment confirmed successfully",
      order: result.order,
    });
  } catch (error) {
    console.error("Capture payment error:", error);
    return res.status(500).json({
      success: false,
      message: "An error occurred while verifying payment",
      error: error.message,
    });
  }
};

const handleBachsWebhook = async (req, res) => {
  try {
    if (typeof req.rawBody !== "string" || req.rawBody.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Missing raw webhook body",
      });
    }

    try {
      verifyWebhookSignature(req.headers, req.rawBody);
    } catch (sigErr) {
      console.error("[Bachs Webhook] Signature verification failed:", sigErr.message);
      return res.status(401).json({
        success: false,
        message: "Invalid webhook signature",
      });
    }

    const event = req.body || {};
    const eventType = String(event.type || "").toLowerCase();
    const data = event.data || {};

    console.log(`[Bachs Webhook] Received event: ${eventType} (${event.id || "no-id"})`);

    const metadataOrderId = data?.metadata?.order_id || data?.metadata?.orderId;
    const checkoutId = data?.checkout_id || (String(data?.id || "").startsWith("chk_") ? data.id : null);

    let order = null;
    if (metadataOrderId) {
      try {
        order = await Order.findById(metadataOrderId);
      } catch {
        // Fall back to paymentId lookup
      }
    }
    if (!order && checkoutId) {
      order = await Order.findOne({ paymentId: checkoutId });
    }

    if (!order) {
      console.warn(
        `[Bachs Webhook] No matching order found for event ${eventType} (metadataOrderId=${metadataOrderId}, checkoutId=${checkoutId})`
      );
      return res.status(200).json({ received: true, matched: false });
    }

    // Cross-check checkoutId against order.paymentId if both are present
    if (checkoutId && order.paymentId && checkoutId !== order.paymentId) {
      console.warn(
        `[Security] Webhook checkoutId mismatch for order ${order._id}: expected=${order.paymentId} got=${checkoutId}`
      );
      return res.status(200).json({ received: true, status: "session_mismatch" });
    }

    if (eventType === "checkout.completed" || eventType === "collection.succeeded") {
      if (eventType === "checkout.completed" && !isSessionPaid(data)) {
        console.log(
          `[Bachs Webhook] checkout.completed received for order ${order._id} but payment_status is not paid (${data.payment_status})`
        );
        return res.status(200).json({ received: true, status: "awaiting_payment" });
      }

      const result = await fulfillOrderPayment(order._id, {
        paidAmount: data.amount,
        paidCurrency: data.currency || "NGN",
        bachsChargeId: data.charge_id || null,
        bachsEventId: event.id || null,
      });

      if (result.status === "amount_mismatch" || result.status === "currency_mismatch") {
        console.error(
          `[Security] Webhook payment mismatch for order ${order._id}:`,
          result
        );
      } else {
        console.log(
          `[Bachs Webhook] Order ${order._id} fulfillment result: ${result.status}`
        );
      }
      return res.status(200).json({ received: true, status: result.status });
    }

    if (eventType === "checkout.expired") {
      if (order.paymentStatus !== "paid") {
        await Order.findOneAndUpdate(
          { _id: order._id, paymentStatus: { $ne: "paid" } },
          {
            $set: {
              paymentStatus: "expired",
              orderStatus: "cancelled",
              orderUpdateDate: new Date(),
            },
          }
        );
        console.log(`[Bachs Webhook] Order ${order._id} marked expired/cancelled`);
      }
      return res.status(200).json({ received: true, status: "expired" });
    }

    if (eventType === "collection.failed") {
      if (order.paymentStatus !== "paid") {
        await Order.findOneAndUpdate(
          { _id: order._id, paymentStatus: { $ne: "paid" } },
          {
            $set: {
              paymentStatus: "failed",
              orderUpdateDate: new Date(),
            },
          }
        );
        console.log(`[Bachs Webhook] Order ${order._id} marked payment failed`);
      }
      return res.status(200).json({ received: true, status: "failed" });
    }

    return res.status(200).json({ received: true, ignored: true });
  } catch (error) {
    console.error("[Bachs Webhook] Processing error:", error);
    return res.status(500).json({
      success: false,
      message: "Webhook processing error",
    });
  }
};

const getAllOrdersByUser = async (req, res) => {
  try {
    const { userId } = req.params;

    // Prevent IDOR: Only allow users to view their own orders unless they are an admin
    if (req.userId !== userId && req.userRole !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied: You cannot view orders belonging to another user.",
      });
    }

    const orders = await Order.find({ userId, paymentStatus: "paid" })
      .sort({ orderDate: -1, createdAt: -1 })
      .lean();

    if (!orders.length) {
      return res.status(404).json({
        success: false,
        message: "No orders found!",
      });
    }

    res.status(200).json({
      success: true,
      data: orders,
    });
  } catch (e) {
    console.error("Get user orders error:", e);
    res.status(500).json({
      success: false,
      message: "Some error occured!",
    });
  }
};

const getOrderDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found!",
      });
    }

    // Prevent IDOR: Only allow the order owner or admin to view full order details
    if (order.userId && order.userId !== req.userId && req.userRole !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied: You cannot view details of this order.",
      });
    }

    res.status(200).json({
      success: true,
      data: order,
    });
  } catch (e) {
    console.error("Get order details error:", e);
    res.status(500).json({
      success: false,
      message: "Some error occured!",
    });
  }
};

const handlePaystackReturn = async (req, res) => {
  // Backwards-compatible GET handler that verifies a Bachs checkout session
  req.body = {
    reference: req.query.reference || req.query.session_id,
    orderId: req.query.orderId,
  };
  return capturePayment(req, res);
};

const findOrderByReference = async (req, res) => {
  try {
    const { reference } = req.params;

    if (!reference) {
      return res.status(400).json({
        success: false,
        message: "Reference is required",
      });
    }

    const order = await Order.findOne({ paymentId: reference });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found for this reference",
      });
    }

    res.status(200).json({
      success: true,
      order: {
        _id: order._id,
        paymentId: order.paymentId,
        totalAmount: order.totalAmount,
        paymentStatus: order.paymentStatus,
      },
    });
  } catch (error) {
    console.error("Find order reference error:", error);
    res.status(500).json({
      success: false,
      message: "An error occurred while finding the order",
    });
  }
};

const getGuestOrderDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const { email } = req.query;

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found!",
      });
    }

    // Require email verification before returning full customer PII on guest orders
    const matchesEmail =
      email &&
      order.payerId &&
      order.payerId.toLowerCase().trim() === String(email).toLowerCase().trim();

    if (matchesEmail) {
      return res.status(200).json({
        success: true,
        data: order,
      });
    }

    return res.status(403).json({
      success: false,
      message: "Please provide the email address used for this order to view its details.",
    });
  } catch (e) {
    console.error("Get guest order error:", e);
    res.status(500).json({
      success: false,
      message: "An error occurred while tracking the order",
    });
  }
};

module.exports = {
  createOrder,
  capturePayment,
  handleBachsWebhook,
  getAllOrdersByUser,
  getOrderDetails,
  getGuestOrderDetails,
  handlePaystackReturn,
  findOrderByReference,
};
