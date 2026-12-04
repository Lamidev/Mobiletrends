const Order = require("../../models/order");
const User = require("../../models/users");
const { sendOrderStatusUpdateEmail } = require("../../resend/emails");

// Get all verified paid orders (excludes abandoned/unpaid checkout sessions)
const getAllOrdersOfAllUsers = async (req, res) => {
  try {
    const orders = await Order.find({ paymentStatus: "paid" })
      .sort({ orderDate: -1 })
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
    console.log(e);
    res.status(500).json({
      success: false,
      message: "Some error occured!",
    });
  }
};

const getOrderDetailsForAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found!",
      });
    }

    res.status(200).json({
      success: true,
      data: order,
    });
  } catch (e) {
    console.log(e);
    res.status(500).json({
      success: false,
      message: "Some error occured!",
    });
  }
};

const normalizeOrderStatusKey = (status) => {
  const s = String(status || "").toLowerCase().trim();
  if (s.includes("deliver")) return "delivered";
  if (s.includes("ship")) return "shipping";
  if (s.includes("cancel") || s.includes("reject")) return "rejected";
  if (s.includes("confirm")) return "confirmed";
  return "pending";
};

const ALLOWED_TRANSITIONS = {
  pending: ["rejected"], // Unpaid orders cannot be shipped/delivered manually
  confirmed: ["shipping", "delivered", "rejected"],
  shipping: ["delivered", "rejected"],
  delivered: [], // Terminal state — cannot be reverted
  rejected: [], // Terminal state — cannot be reverted
};

const updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { orderStatus } = req.body;

    if (typeof orderStatus !== "string" || !orderStatus.trim()) {
      return res.status(400).json({
        success: false,
        message: "A valid order status is required.",
      });
    }

    const targetStatus = normalizeOrderStatusKey(orderStatus);
    if (!["confirmed", "shipping", "delivered", "rejected"].includes(targetStatus)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status value.",
      });
    }

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found!",
      });
    }

    const currentStatus = normalizeOrderStatusKey(order.orderStatus);

    if (currentStatus === targetStatus) {
      return res.status(400).json({
        success: false,
        message: `Order is already marked as ${currentStatus}.`,
      });
    }

    if (currentStatus === "delivered") {
      return res.status(400).json({
        success: false,
        message: "Delivered orders are finalized and cannot be changed.",
      });
    }

    if (currentStatus === "rejected") {
      return res.status(400).json({
        success: false,
        message: "Cancelled orders are finalized and cannot be reopened.",
      });
    }

    // Prevent shipping or delivering an unpaid order
    const isPaid = String(order.paymentStatus || "").toLowerCase() === "paid";
    if (!isPaid && targetStatus !== "rejected") {
      return res.status(400).json({
        success: false,
        message: "Unpaid orders cannot be marked as confirmed, shipped, or delivered.",
      });
    }

    const allowedNext = ALLOWED_TRANSITIONS[currentStatus] || [];
    if (!allowedNext.includes(targetStatus)) {
      return res.status(400).json({
        success: false,
        message: `Cannot move order backwards from "${currentStatus}" to "${targetStatus}".`,
      });
    }

    const updatedOrder = await Order.findByIdAndUpdate(
      id,
      { orderStatus: targetStatus, orderUpdateDate: new Date() },
      { new: true }
    );

    // Resolve recipient customer email
    let customerEmail = order.payerId || order.addressInfo?.email;
    if (!customerEmail && order.userId) {
      try {
        const userRecord = await User.findById(order.userId);
        if (userRecord?.email) customerEmail = userRecord.email;
      } catch (uErr) {
        console.warn("Could not find user for order notification:", uErr);
      }
    }

    // Dispatch customer email asynchronously
    if (customerEmail) {
      sendOrderStatusUpdateEmail(customerEmail, updatedOrder, orderStatus).catch((mailErr) => {
        console.error("Order update email sending failed:", mailErr);
      });
    }

    res.status(200).json({
      success: true,
      message: "Order status updated successfully and customer notified via email!",
      data: updatedOrder,
    });
  } catch (e) {
    console.log(e);
    res.status(500).json({
      success: false,
      message: "Some error occured!",
    });
  }
};

// Get total number of verified paid orders
const getTotalNumberOfOrders = async (req, res) => {
  try {
    const totalOrders = await Order.countDocuments({ paymentStatus: "paid" });

    res.status(200).json({
      success: true,
      totalOrders,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({
      success: false,
      message: "Some error occurred!",
    });
  }
};

// Delete an order
const deleteOrder = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found!",
      });
    }

    await Order.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Order deleted successfully!",
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({
      success: false,
      message: "Some error occurred!",
    });
  }
};

module.exports = {
  getAllOrdersOfAllUsers,
  getOrderDetailsForAdmin,
  updateOrderStatus,
  getTotalNumberOfOrders,
  deleteOrder,
};
