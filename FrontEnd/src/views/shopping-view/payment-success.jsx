'use client';

import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Package,
  ShoppingBag,
  Mail,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";

function formatOrderId(id) {
  if (!id) return "";
  const raw = String(id).replace(/[^a-zA-Z0-9]/g, "");
  return `ORD-${raw.slice(-8).toUpperCase()}`;
}

function PaymentSuccessPage() {
  const navigate = useNavigate();
  const { isAuthenticated } = useSelector((state) => state.auth);
  const [order, setOrder] = useState(null);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    let confirmedOrderId = null;
    let parsedOrder = null;

    try {
      confirmedOrderId = window.sessionStorage.getItem("lastConfirmedOrderId");
      const rawOrder = window.sessionStorage.getItem("lastConfirmedOrder");
      if (rawOrder) parsedOrder = JSON.parse(rawOrder);
    } catch {
      confirmedOrderId = null;
    }

    if (!confirmedOrderId) {
      navigate(isAuthenticated ? "/shop/account" : "/shop/home", {
        replace: true,
      });
      return;
    }

    setOrder(parsedOrder || { _id: confirmedOrderId });
    setVerified(true);
  }, [isAuthenticated, navigate]);

  if (!verified) {
    return null;
  }

  const customerEmail = order?.payerId || order?.addressInfo?.email || "";

  return (
    <div className="font-body min-h-[75vh] w-full bg-[#f8fafc] flex items-center justify-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-lg">
        <div className="bg-white rounded-[16px] sm:rounded-[20px] border border-gray-200/80 shadow-[0_4px_24px_rgba(17,19,68,0.06)] p-5 sm:p-8 space-y-6 text-center">
          <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200/70 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7 text-emerald-600" />
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-700">
              Payment Verified
            </p>
            <h1 className="font-manrope text-2xl sm:text-[26px] font-extrabold text-[#111344] tracking-tight">
              Order Confirmed
            </h1>
            {order?._id && (
              <p className="text-xs font-mono font-semibold text-gray-500">
                Order {formatOrderId(order._id)}
              </p>
            )}
          </div>

          <p className="text-xs sm:text-sm text-gray-600 flex items-center justify-center gap-1.5 flex-wrap">
            <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <span>
              {customerEmail
                ? `Your receipt has been emailed to ${customerEmail}.`
                : "Your order receipt has been emailed to you."}
            </span>
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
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
      </div>
    </div>
  );
}

export default PaymentSuccessPage;
