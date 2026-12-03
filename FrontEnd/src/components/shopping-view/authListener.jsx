'use client';

import { useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  getOrCreateSessionId,
  clearSessionId,
} from "@/components/utils/session";
import { fetchCartItems, mergeCarts } from "@/store/shop/cart-slice";

const AuthListener = () => {
  const dispatch = useDispatch();
  const { user, isCheckingAuth } = useSelector((state) => state.auth);
  const wasAuthenticatedRef = useRef(false);

  useEffect(() => {
    // Wait until initial checkAuth() finishes so we don't wipe guest session or fetch wrong cart
    if (isCheckingAuth) return;

    const handleAuthChange = async () => {
      if (user?.id) {
        wasAuthenticatedRef.current = true;
        try {
          const sessionId = getOrCreateSessionId();

          if (sessionId && sessionId.startsWith("guest_")) {
            const result = await dispatch(
              mergeCarts({ userId: user.id })
            ).unwrap();

            if (result?.success) {
              clearSessionId();
            }
          }

          await dispatch(fetchCartItems()).unwrap();
        } catch {
          await dispatch(fetchCartItems()).unwrap();
        }
      } else {
        // Only clear guest session if user explicitly logged out from an authenticated session
        if (wasAuthenticatedRef.current) {
          wasAuthenticatedRef.current = false;
          clearSessionId();
        }
        await dispatch(fetchCartItems()).unwrap();
      }
    };

    handleAuthChange();
  }, [dispatch, user, isCheckingAuth]);

  return null;
};

export default AuthListener;
