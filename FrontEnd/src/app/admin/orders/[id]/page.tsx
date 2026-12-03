'use client';

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { useDispatch, useSelector } from "react-redux";
import {
  getOrderDetailsForAdmin,
  resetOrderDetails,
} from "@/store/admin/order-slice";
import AdminOrderDetailsView from "@/components/admin-view/order-details";

export default function AdminOrderDetailPage() {
  const params = useParams();
  const orderId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const dispatch = useDispatch();
  const { orderDetails, isLoading } = useSelector((state) => state.adminOrder);

  useEffect(() => {
    if (orderId) {
      dispatch(getOrderDetailsForAdmin(orderId));
    }
    return () => {
      dispatch(resetOrderDetails());
    };
  }, [dispatch, orderId]);

  return (
    <AdminOrderDetailsView
      orderDetails={orderDetails}
      isLoadingOrder={isLoading && !orderDetails}
      orderId={orderId}
    />
  );
}
