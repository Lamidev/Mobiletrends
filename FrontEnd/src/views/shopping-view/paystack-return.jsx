'use client';

import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  Package,
  ShoppingBag,
  ArrowLeft,
  Mail,
  MapPin,
  Clock,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { capturePayment, clearOrderStorage } from "@/store/shop/order-slice";
import { clearCart } from "@/store/shop/cart-slice";
import safeLocalStorage from "@/lib/safe-storage";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8050/api";

function formatOrderId(id) {
  if (!id) return "";
  const raw = String(id).replace(/[^a-zA-Z0-9]/g, "");
  return `ORD-${raw.slice(-8).toUpperCase()}`;
}

function formatNaira(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return "₦0";
  return `₦${num.toLocaleString("en-NG")}`;
}

function PaymentReturnPage() {
  const dispatch = useDispatch();
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated } = useSelector((state) => state.auth);

  const params = new URLSearchParams(location.search);
  const queryOrderId = params.get("orderId") || params.get("order_id");
  const queryReference =
    params.get("session_id") ||
    params.get("checkout_id") ||
    params.get("reference") ||
    params.get("trxref");

  const [status, setStatus] = useState("verifying"); // 'verifying' | 'confirmed' | 'failed' | 'expired' | 'pending'
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [displayReference, setDisplayReference] = useState("");
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const storedOrderId = safeLocalStorage.getItem("currentOrderId");
    const storedReference = safeLocalStorage.getItem("currentOrderReference");

    const cleanOrderId =
      (queryOrderId || storedOrderId || "").replace(/"/g, "").trim() || null;
    const cleanReference =
      (queryReference || storedReference || "").replace(/"/g, "").trim() ||
      null;

    setDisplayReference(cleanReference || cleanOrderId || "");

    const verifyWithRetries = async (orderId, reference, attempt = 1) => {
      try {
        let resolvedOrderId = orderId;
        if (!resolvedOrderId && reference) {
          const lookupRes = await fetch(
            `${API_BASE_URL}/shop/order/find-by-reference/${encodeURIComponent(
              reference
            )}`
          );
          if (lookupRes.ok) {
            const lookupData = await lookupRes.json();
            if (lookupData?.success && lookupData?.order?._id) {
              resolvedOrderId = lookupData.order._id;
            }
          }
        }

        const result = await dispatch(
          capturePayment({ reference, orderId: resolvedOrderId })
        ).unwrap();

        if (result?.success && result?.order?.paymentStatus === "paid") {
          setConfirmedOrder(result.order);
          setStatus("confirmed");
          try {
            window.sessionStorage.setItem(
              "lastConfirmedOrderId",
              String(result.order._id)
            );
            window.sessionStorage.setItem(
              "lastConfirmedOrder",
              JSON.stringify(result.order)
            );
          } catch {
            // ignore storage errors
          }
          dispatch(clearOrderStorage());
          dispatch(clearCart());
          return;
        }

        const err = new Error(
          result?.message || "Payment has not been confirmed yet."
        );
        err.paymentState = result?.paymentState || "pending";
        throw err;
      } catch (error) {
        const paymentState =
          error?.response?.data?.paymentState ||
          error?.paymentState ||
          "pending";
        const msg =
          error?.response?.data?.message ||
          error?.message ||
          "We could not confirm your payment yet.";

        const isTerminal =
          paymentState === "failed" || paymentState === "expired";

        if (!isTerminal && attempt < 4) {
          setTimeout(() => {
            verifyWithRetries(orderId, reference, attempt + 1);
          }, 2500);
          return;
        }

        setErrorMessage(msg);
        setStatus(
          paymentState === "failed"
            ? "failed"
            : paymentState === "expired"
            ? "expired"
            : "pending"
        );
      }
    };

    if (cleanOrderId || cleanReference) {
      verifyWithRetries(cleanOrderId, cleanReference, 1);
    } else {
      setErrorMessage("No order or payment reference was found.");
      setStatus("failed");
    }
  }, [queryOrderId, queryReference, dispatch]);

  const customerEmail =
    confirmedOrder?.payerId || confirmedOrder?.addressInfo?.email || "";

  return (
    <div className="font-body min-h-[75vh] w-full bg-[#f8fafc] flex items-center justify-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-lg">
        <div className="bg-white rounded-[16px] sm:rounded-[20px] border border-gray-200/80 shadow-[0_4px_24px_rgba(17,19,68,0.06)] p-5 sm:p-8">
          {/* VERIFYING STATE */}
          {status === "verifying" && (
            <div className="py-8 text-center space-y-5">
              <div className="w-14 h-14 rounded-full bg-[#111344]/5 border border-[#111344]/10 flex items-center justify-center mx-auto">
                <Loader2 className="w-6 h-6 text-[#111344] animate-spin" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-manrope text-xl sm:text-2xl font-extrabold text-[#111344] tracking-tight">
                  Confirming your payment
                </h1>
                <p className="text-sm text-gray-500">
                  Please wait a moment while we finalize your order. Do not
                  close this page.
                </p>
              </div>
            </div>
          )}

          {/* CONFIRMED STATE (Unified Final Order Confirmation) */}
          {status === "confirmed" && (
            <div className="space-y-6">
              <div className="text-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200/70 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7 text-emerald-600" />
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-700">
                    Payment Verified
                  </p>
                  <h1 className="font-manrope text-2xl sm:text-[26px] font-extrabold text-[#111344] tracking-tight">
                    Order Confirmed
                  </h1>
                  {confirmedOrder?._id && (
                    <p className="text-xs font-mono font-semibold text-gray-500">
                      Order {formatOrderId(confirmedOrder._id)}
                    </p>
                  )}
                </div>

                {customerEmail && (
                  <p className="text-xs sm:text-sm text-gray-600 flex items-center justify-center gap-1.5 flex-wrap">
                    <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    <span>
                      Receipt sent to{" "}
                      <span className="font-semibold text-gray-800 break-all">
                        {customerEmail}
                      </span>
                    </span>
                  </p>
                )}
              </div>

              {/* Compact Order Summary */}
              {confirmedOrder && (
                <div className="rounded-[12px] bg-[#f8fafc] border border-gray-200/70 p-4 space-y-3.5">
                  <div className="space-y-2">
                    {(confirmedOrder.cartItems || []).map((item, idx) => (
                      <div
                        key={item.productId || idx}
                        className="flex items-start justify-between gap-3 text-xs sm:text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-gray-500">
                            Qty {item.quantity}
                            {item.selectedStorage
                              ? ` · ${item.selectedStorage}`
                              : ""}
                            {item.selectedRam ? ` · ${item.selectedRam}` : ""}
                            {item.selectedColor
                              ? ` · ${item.selectedColor}`
                              : ""}
                          </p>
                        </div>
                        <span className="font-semibold text-gray-900 shrink-0">
                          {formatNaira(
                            Number(item.price || 0) * Number(item.quantity || 1)
                          )}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-gray-200/80 pt-3 space-y-1.5 text-xs sm:text-sm">
                    <div className="flex justify-between text-gray-500">
                      <span>Delivery</span>
                      <span className="font-medium text-gray-800">
                        {Number(confirmedOrder.deliveryPrice) > 0
                          ? formatNaira(confirmedOrder.deliveryPrice)
                          : "Free"}
                      </span>
                    </div>
                    <div className="flex justify-between items-baseline pt-1">
                      <span className="font-bold text-[#111344]">
                        Total Paid
                      </span>
                      <span className="font-manrope text-base sm:text-lg font-extrabold text-[#111344]">
                        {formatNaira(
                          confirmedOrder.paidAmount ||
                            confirmedOrder.totalAmount
                        )}
                      </span>
                    </div>
                  </div>

                  {confirmedOrder.addressInfo?.address && (
                    <div className="border-t border-gray-200/80 pt-3 flex items-start gap-2 text-xs text-gray-600">
                      <MapPin className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-800">
                          {confirmedOrder.addressInfo.fullName}
                        </p>
                        <p className="break-words">
                          {[
                            confirmedOrder.addressInfo.address,
                            confirmedOrder.addressInfo.lga,
                            confirmedOrder.addressInfo.state,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!isAuthenticated && (
                <p className="text-[11px] sm:text-xs text-gray-500 text-center leading-relaxed px-2">
                  Create an account anytime with{" "}
                  <span className="font-semibold text-gray-700">
                    {customerEmail || "your checkout email"}
                  </span>{" "}
                  to track this order and view your purchase history.
                </p>
              )}

              {/* Primary Actions */}
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                {isAuthenticated ? (
                  <>
                    <Button
                      className="w-full sm:flex-1 h-11 bg-[#111344] hover:bg-[#0C1172] text-white font-semibold rounded-[8px]"
                      onClick={() => navigate("/shop/account")}
                    >
                      <Package className="w-4 h-4 mr-2" />
                      View My Orders
                    </Button>
                    <Button
                      variant="outline"
                      className="w-full sm:flex-1 h-11 border-gray-200 text-[#111344] hover:bg-gray-50 font-semibold rounded-[8px]"
                      onClick={() => navigate("/shop/listing")}
                    >
                      <ShoppingBag className="w-4 h-4 mr-2" />
                      Continue Shopping
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      className="w-full sm:flex-1 h-11 bg-[#111344] hover:bg-[#0C1172] text-white font-semibold rounded-[8px]"
                      onClick={() => navigate("/shop/listing")}
                    >
                      <ShoppingBag className="w-4 h-4 mr-2" />
                      Continue Shopping
                    </Button>
                    <Button
                      variant="outline"
                      className="w-full sm:flex-1 h-11 border-gray-200 text-[#111344] hover:bg-gray-50 font-semibold rounded-[8px]"
                      onClick={() => navigate("/auth/register")}
                    >
                      <UserPlus className="w-4 h-4 mr-2" />
                      Create Account
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* FAILED / EXPIRED / PENDING STATE */}
          {(status === "failed" ||
            status === "expired" ||
            status === "pending") && (
            <div className="space-y-6 text-center">
              <div
                className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto border ${
                  status === "pending"
                    ? "bg-amber-50 border-amber-200/80"
                    : "bg-rose-50 border-rose-200/80"
                }`}
              >
                {status === "pending" ? (
                  <Clock className="w-7 h-7 text-amber-600" />
                ) : (
                  <AlertCircle className="w-7 h-7 text-rose-600" />
                )}
              </div>

              <div className="space-y-1.5">
                <h1 className="font-manrope text-xl sm:text-2xl font-extrabold text-[#111344] tracking-tight">
                  {status === "expired"
                    ? "Checkout Session Expired"
                    : status === "pending"
                    ? "Payment Confirmation Pending"
                    : "Payment Not Completed"}
                </h1>
                <p className="text-xs sm:text-sm text-gray-600 leading-relaxed max-w-sm mx-auto">
                  {errorMessage ||
                    (status === "pending"
                      ? "If you already completed your bank transfer, your order will be confirmed automatically as soon as it settles and your receipt will be emailed."
                      : "Your payment could not be completed. No order was confirmed.")}
                </p>
              </div>

              {displayReference && (
                <div className="rounded-[10px] bg-[#f8fafc] border border-gray-200/80 px-4 py-3 text-left">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-0.5">
                    Reference
                  </p>
                  <p className="text-xs font-mono text-gray-700 break-all">
                    {displayReference}
                  </p>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <Button
                  className="w-full sm:flex-1 h-11 bg-[#111344] hover:bg-[#0C1172] text-white font-semibold rounded-[8px]"
                  onClick={() => navigate("/shop/checkout")}
                >
                  Return to Checkout
                </Button>
                <Button
                  variant="outline"
                  className="w-full sm:flex-1 h-11 border-gray-200 text-[#111344] hover:bg-gray-50 font-semibold rounded-[8px]"
                  onClick={() =>
                    navigate(isAuthenticated ? "/shop/account" : "/")
                  }
                >
                  <ArrowLeft className="w-4 h-4 mr-2" />
                  {isAuthenticated ? "My Orders" : "Back to Home"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default PaymentReturnPage;
