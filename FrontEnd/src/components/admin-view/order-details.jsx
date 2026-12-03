'use client';

import { useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { Label } from "../ui/label";
import { Separator } from "../ui/separator";
import { Button } from "../ui/button";
import {
  updateOrderStatus,
  getOrderDetailsForAdmin,
  getAllOrdersForAdmin,
} from "@/store/admin/order-slice";
import { useToast } from "../ui/use-toast";
import {
  Loader2,
  Package,
  MapPin,
  User,
  Phone,
  CreditCard,
  ArrowLeft,
  Mail,
  AlertCircle,
} from "lucide-react";

function formatFullNaira(num) {
  if (num === undefined || num === null || isNaN(num)) return "₦0.00";
  return `₦${Number(num).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatOrderId(id) {
  if (!id) return "ORD-00000000";
  const raw = id.toString().replace(/[^a-zA-Z0-9]/g, "");
  return `ORD-${raw.slice(-8).toUpperCase()}`;
}

function formatOrderDate(dateStr) {
  if (!dateStr) return "N/A";
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "N/A";
  }
}

function getStatusBadgeStyle(status) {
  const s = (status || "pending").toLowerCase();
  if (s.includes("pending")) {
    return "bg-amber-50 text-amber-700 border-amber-200/70";
  }
  if (s.includes("confirm") || s.includes("paid") || s === "success") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200/70";
  }
  if (s.includes("deliver")) {
    return "bg-indigo-50 text-indigo-700 border-indigo-200/70";
  }
  if (s.includes("ship")) {
    return "bg-purple-50 text-purple-700 border-purple-200/70";
  }
  if (
    s.includes("cancel") ||
    s.includes("reject") ||
    s.includes("fail") ||
    s.includes("expir")
  ) {
    return "bg-rose-50 text-rose-700 border-rose-200/70";
  }
  return "bg-amber-50 text-amber-700 border-amber-200/70";
}

function normalizeStatusLabel(status) {
  const s = (status || "pending").toLowerCase();
  if (s.includes("pending")) return "Pending Payment";
  if (s.includes("deliver")) return "Delivered";
  if (s.includes("ship")) return "Shipped";
  if (s.includes("fail")) return "Payment Failed";
  if (s.includes("expir")) return "Expired";
  if (s.includes("cancel") || s.includes("reject")) return "Cancelled";
  return "Confirmed";
}

function AdminOrderDetailsView({ orderDetails, isLoadingOrder = false }) {
  const [selectedStatus, setSelectedStatus] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { toast } = useToast();

  const handleUpdateStatus = (e) => {
    e.preventDefault();
    if (!selectedStatus) {
      toast({
        title: "Please select a status",
        variant: "destructive",
      });
      return;
    }

    setIsUpdating(true);
    dispatch(
      updateOrderStatus({ id: orderDetails?._id, orderStatus: selectedStatus })
    )
      .then((data) => {
        if (data?.payload?.success) {
          dispatch(getOrderDetailsForAdmin(orderDetails?._id));
          dispatch(getAllOrdersForAdmin());
          setSelectedStatus("");
          toast({
            title: "Status updated & email sent",
            description:
              "Order status has been updated and an automated notification was emailed to the customer.",
          });
        } else {
          toast({
            title: "Update failed",
            description: data?.payload?.message || "Could not update status",
            variant: "destructive",
          });
        }
      })
      .catch(() => {
        toast({
          title: "Error",
          description: "Something went wrong while updating the order status.",
          variant: "destructive",
        });
      })
      .finally(() => {
        setIsUpdating(false);
      });
  };

  if (isLoadingOrder) {
    return (
      <div className="font-body min-h-[55vh] flex flex-col items-center justify-center gap-3 text-gray-500">
        <Loader2 className="w-7 h-7 animate-spin text-[#111344]" />
        <p className="text-sm font-medium">Loading order details...</p>
      </div>
    );
  }

  if (!orderDetails) {
    return (
      <div className="font-body max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto text-gray-400">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-manrope text-lg font-extrabold text-[#111344]">
            Order not found
          </h2>
          <p className="text-sm text-gray-500">
            This order may have been deleted or the link is invalid.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => navigate("/admin/orders")}
          className="rounded-xl text-xs font-semibold"
        >
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Back to Orders
        </Button>
      </div>
    );
  }

  const totalItemsCount =
    orderDetails?.cartItems?.reduce(
      (sum, item) => sum + (Number(item.quantity) || 1),
      0
    ) || 0;
  const itemsSubtotal =
    orderDetails?.cartItems?.reduce(
      (sum, item) =>
        sum + (Number(item.price) || 0) * (Number(item.quantity) || 1),
      0
    ) || 0;

  const currentStatusLabel = normalizeStatusLabel(orderDetails?.orderStatus);
  const currentStatusStyle = getStatusBadgeStyle(orderDetails?.orderStatus);
  const paymentStatusLower = (orderDetails?.paymentStatus || "").toLowerCase();

  return (
    <div className="font-body w-full max-w-6xl mx-auto space-y-5 sm:space-y-6 pb-10">
      {/* Top Breadcrumb & Header */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => navigate("/admin/orders")}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-gray-600 hover:text-[#111344] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Orders</span>
        </button>

        <div className="bg-white rounded-2xl border border-gray-100 p-4 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#111344]/5 text-[#111344] flex items-center justify-center shrink-0">
              <Package size={20} />
            </div>
            <div>
              <h1 className="font-manrope text-lg sm:text-2xl font-extrabold text-[#111344] tracking-tight">
                Order {formatOrderId(orderDetails?._id)}
              </h1>
              <p className="text-xs sm:text-sm text-gray-500">
                Placed on{" "}
                {formatOrderDate(
                  orderDetails?.orderDate || orderDetails?.createdAt
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {orderDetails?.isGuest ||
            orderDetails?.userId?.startsWith("guest_") ? (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                GUEST
              </span>
            ) : (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                MEMBER
              </span>
            )}
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${currentStatusStyle}`}
            >
              {currentStatusLabel}
            </span>
          </div>
        </div>
      </div>

      {/* Main 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left Column: Items & Status Update */}
        <div className="lg:col-span-2 space-y-5">
          {/* Purchased Items */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <h2 className="font-manrope text-sm sm:text-base font-bold text-[#111344]">
                Purchased Items ({totalItemsCount}{" "}
                {totalItemsCount === 1 ? "unit" : "units"})
              </h2>
            </div>

            <div className="divide-y divide-gray-100">
              {orderDetails?.cartItems?.map((item, idx) => {
                const variantTags = [
                  item.selectedCondition,
                  item.selectedStorage,
                  item.selectedRam ? `${item.selectedRam} RAM` : null,
                  item.selectedColor,
                ].filter(Boolean);

                return (
                  <div
                    key={item._id || idx}
                    className="p-4 sm:px-6 flex items-center justify-between gap-3.5"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      {item.image ? (
                        <img
                          src={item.image}
                          alt={item.title}
                          className="w-14 h-14 rounded-xl object-cover border border-gray-100 shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-gray-100 flex items-center justify-center text-gray-400 shrink-0">
                          <Package size={22} />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-sm text-gray-900 truncate">
                          {item.title}
                        </p>

                        {variantTags.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap mt-1">
                            {variantTags.map((tag, tIdx) => (
                              <span
                                key={tIdx}
                                className="text-[10px] font-bold px-2 py-0.5 rounded bg-gray-100 text-gray-700"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="text-xs text-gray-500 mt-1">
                          Qty: {item.quantity} × {formatFullNaira(item.price)}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-manrope font-extrabold text-sm text-gray-900">
                        {formatFullNaira(
                          (Number(item.price) || 0) *
                            (Number(item.quantity) || 1)
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Totals Footer */}
              <div className="p-4 sm:px-6 bg-gray-50/70 space-y-2 text-xs sm:text-sm">
                <div className="flex justify-between text-gray-600">
                  <span>Items Subtotal</span>
                  <span className="font-semibold">
                    {formatFullNaira(itemsSubtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Delivery & Logistics</span>
                  <span className="font-semibold">
                    {Number(orderDetails?.deliveryPrice) > 0
                      ? formatFullNaira(orderDetails.deliveryPrice)
                      : "Free"}
                  </span>
                </div>
                <Separator className="my-2" />
                <div className="flex justify-between font-manrope font-extrabold text-base text-[#111344]">
                  <span>Total Amount</span>
                  <span>{formatFullNaira(orderDetails?.totalAmount)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Update Order Status Card */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-6 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <Label className="font-manrope text-sm font-bold text-[#111344]">
                Update Order Status
              </Label>
              <span className="text-xs text-gray-500">
                Customer is automatically notified by email
              </span>
            </div>

            {(() => {
              const s = (orderDetails?.orderStatus || "pending").toLowerCase();
              const isPaid = paymentStatusLower === "paid";
              const isDelivered = s.includes("deliver");
              const isCancelled = s.includes("cancel") || s.includes("reject");
              const isShipped = s.includes("ship");

              if (isDelivered || isCancelled) {
                return (
                  <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200/80 text-xs sm:text-sm text-gray-600">
                    This order is <strong className="text-[#111344]">{isDelivered ? "Delivered" : "Cancelled"}</strong> and locked — status can no longer be reverted.
                  </div>
                );
              }

              const availableOptions = !isPaid
                ? [{ value: "rejected", label: "Cancelled (Voided / Unpaid)" }]
                : isShipped
                ? [
                    { value: "delivered", label: "Delivered (Handed over to Customer)" },
                    { value: "rejected", label: "Cancelled (Voided / Refunded)" },
                  ]
                : [
                    { value: "shipping", label: "Shipped (Dispatched to Courier / Rider)" },
                    { value: "delivered", label: "Delivered (Handed over to Customer)" },
                    { value: "rejected", label: "Cancelled (Voided / Refunded)" },
                  ];

              return (
                <>
                  {!isPaid && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200/70 rounded-xl px-3 py-2">
                      Payment has not been confirmed yet. Only cancellation is available until payment is verified.
                    </p>
                  )}
                  <form
                    onSubmit={handleUpdateStatus}
                    className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                  >
                    <select
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value)}
                      className="flex-1 bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#111344]/15 focus:border-[#111344]"
                    >
                      <option value="">Select next status...</option>
                      {availableOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <Button
                      type="submit"
                      disabled={isUpdating || !selectedStatus}
                      className="h-10 sm:h-[42px] px-5 bg-[#111344] hover:bg-[#0C1172] text-white text-xs sm:text-sm font-semibold rounded-xl shrink-0"
                    >
                      {isUpdating ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Updating...
                        </>
                      ) : (
                        "Update Status"
                      )}
                    </Button>
                  </form>
                </>
              );
            })()}
          </div>
        </div>

        {/* Right Column: Payment, Customer, Shipping */}
        <div className="space-y-5">
          {/* Payment Details */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-500">
              <CreditCard size={14} className="text-[#111344]" />
              <span>Payment Details</span>
            </div>
            <div className="space-y-2 text-xs sm:text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Gateway</span>
                <span className="font-semibold text-gray-900 capitalize">
                  {orderDetails?.paymentMethod || "Bachs"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Payment Status</span>
                <span
                  className={`font-bold capitalize ${
                    paymentStatusLower === "paid"
                      ? "text-emerald-700"
                      : paymentStatusLower === "failed" ||
                        paymentStatusLower === "expired"
                      ? "text-rose-600"
                      : "text-amber-600"
                  }`}
                >
                  {orderDetails?.paymentStatus || "Pending"}
                </span>
              </div>
              {orderDetails?.paymentId && (
                <div className="pt-2 border-t border-gray-100">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-0.5">
                    Payment Reference
                  </span>
                  <span className="text-xs font-mono text-gray-700 break-all">
                    {orderDetails.paymentId}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Customer Profile */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-500">
              <User size={14} className="text-[#111344]" />
              <span>Customer Details</span>
            </div>
            <div className="text-xs sm:text-sm space-y-2 text-gray-600">
              <p className="font-bold text-gray-900">
                {orderDetails?.addressInfo?.fullName ||
                  orderDetails?.userName ||
                  "Customer"}
              </p>
              {orderDetails?.addressInfo?.phone && (
                <p className="flex items-center gap-2">
                  <Phone size={13} className="text-gray-400 shrink-0" />
                  <span>{orderDetails.addressInfo.phone}</span>
                </p>
              )}
              {(orderDetails?.payerId || orderDetails?.addressInfo?.email) && (
                <p className="flex items-center gap-2 break-all">
                  <Mail size={13} className="text-gray-400 shrink-0" />
                  <span>
                    {orderDetails.payerId || orderDetails.addressInfo.email}
                  </span>
                </p>
              )}
            </div>
          </div>

          {/* Shipping Destination */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-500">
              <MapPin size={14} className="text-[#111344]" />
              <span>Shipping Destination</span>
            </div>
            <div className="text-xs sm:text-sm text-gray-600 space-y-1.5">
              <p className="font-medium text-gray-900">
                {orderDetails?.addressInfo?.address || "Address not provided"}
              </p>
              {(orderDetails?.addressInfo?.city ||
                orderDetails?.addressInfo?.lga ||
                orderDetails?.addressInfo?.state) && (
                <p className="text-gray-500">
                  {[
                    orderDetails?.addressInfo?.city,
                    orderDetails?.addressInfo?.lga,
                    orderDetails?.addressInfo?.state,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              )}
              {orderDetails?.addressInfo?.notes && (
                <div className="mt-2 p-2.5 bg-amber-50/60 border border-amber-200/60 rounded-xl text-xs text-amber-800">
                  <span className="font-bold block text-[10px] uppercase mb-0.5">
                    Delivery Notes
                  </span>
                  {orderDetails.addressInfo.notes}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminOrderDetailsView;
