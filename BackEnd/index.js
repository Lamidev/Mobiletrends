const express = require("express");
const mongoose = require("mongoose");
const cookieParser = require("cookie-parser");
const cors = require("cors");
require("dotenv").config();

const authRouter = require("./routes/auth/auth-routes");
const adminProductsRouter = require("./routes/admin/products-routes");
const adminOrdersRouter = require("./routes/admin/order-routes");
const adminVerifiedUsersRouter = require("./routes/admin/verified-user-routes");
const shopProductsRouter = require("./routes/shop/products-routes");
const shopCartRouter = require("./routes/shop/cart-routes");
const shopAddressesRouter = require("./routes/shop/address-routes");
const shopOrderRouter = require("./routes/shop/order-routes");
const shopSearchRouter = require("./routes/shop/search-routes");
const commonFeaturesRouter = require("./routes/common/features-routes");
const commonNewsletterRouter = require("./routes/common/newsletter-routes");
const commonDeliverySettingsRouter = require("./routes/common/delivery-settings-routes");
const shopShareRouter = require("./routes/shop/share-routes");

const dbURL = process.env.MONGODB_URL || process.env.MONGO_URI;

// Connect to MongoDB
mongoose
  .connect(dbURL)
  .then(() => {
    console.log("Connected to MongoDB");

    const app = express();
    const PORT = process.env.PORT || 8050;

    // Trust Nginx reverse proxy for accurate client IP in rate limiting
    app.set("trust proxy", 1);
    app.disable("x-powered-by");

    // Security headers middleware
    app.use((req, res, next) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
      res.setHeader("X-XSS-Protection", "0");
      if (process.env.NODE_ENV === "production") {
        res.setHeader(
          "Strict-Transport-Security",
          "max-age=31536000; includeSubDomains"
        );
      }
      next();
    });

    // Lightweight in-memory rate limiter (blocks brute force, checkout spam, and aggressive scraping)
    const createRateLimiter = ({ windowMs, max, message }) => {
      const hits = new Map();
      setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits.entries()) {
          if (now > entry.resetAt) hits.delete(key);
        }
      }, Math.min(windowMs, 60000)).unref();

      return (req, res, next) => {
        const ip = req.ip || req.socket?.remoteAddress || "unknown";
        const now = Date.now();
        let entry = hits.get(ip);
        if (!entry || now > entry.resetAt) {
          entry = { count: 1, resetAt: now + windowMs };
          hits.set(ip, entry);
        } else {
          entry.count += 1;
        }
        if (entry.count > max) {
          return res.status(429).json({
            success: false,
            message: message || "Too many requests. Please try again shortly.",
          });
        }
        next();
      };
    };

    const authLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 25,
      message: "Too many authentication attempts. Please wait 15 minutes and try again.",
    });
    const paymentLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 30,
      message: "Too many checkout requests. Please wait a few minutes and try again.",
    });
    const generalApiLimiter = createRateLimiter({
      windowMs: 60 * 1000,
      max: 180,
      message: "Rate limit exceeded. Please slow down.",
    });

    // Middleware setup
    const allowedOrigins = [
      process.env.CLIENT_URL,
      "http://localhost:3000",
      "http://localhost:5173",
      "https://mobiletrends.ng",
      "https://www.mobiletrends.ng",
    ].filter(Boolean);

    app.use(
      cors({
        origin: function (origin, callback) {
          if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
          }
          if (process.env.NODE_ENV !== "production") {
            return callback(null, true);
          }
          return callback(new Error("CORS policy violation: origin not allowed"));
        },
        methods: ["GET", "POST", "PUT", "DELETE"],
        allowedHeaders: [
          "Content-Type",
          "Authorization",
          "Cache-Control",
          "Expires",
          "Pragma",
        ],
        credentials: true,
      })
    );

    app.use(
      express.json({
        limit: "1mb",
        verify: (req, res, buf) => {
          req.rawBody = buf.toString("utf8");
        },
      })
    );
    app.use(cookieParser());

    // Apply rate limiters (never rate-limit signed Bachs webhooks)
    app.use("/api/auth/login", authLimiter);
    app.use("/api/auth/register", authLimiter);
    app.use("/api/auth/forgot-password", authLimiter);
    app.use("/api/auth/verify-email", authLimiter);
    app.use("/api/shop/order/create", paymentLimiter);
    app.use("/api/shop/order/capture", paymentLimiter);
    app.use("/api", (req, res, next) => {
      if (req.path === "/shop/order/bachs-webhook" || req.path === "/ping") {
        return next();
      }
      return generalApiLimiter(req, res, next);
    });

    // Routes
    app.use("/api/auth", authRouter);
    app.use("/api/admin/products", adminProductsRouter);
    app.use("/api/admin/orders", adminOrdersRouter);
    app.use("/api/admin/verified-users", adminVerifiedUsersRouter);
    app.use("/api/shop/products", shopProductsRouter);
    app.use("/api/shop/cart", shopCartRouter);
    app.use("/api/shop/address", shopAddressesRouter);
    app.use("/api/shop/order", shopOrderRouter);
    app.use("/api/shop/search", shopSearchRouter);
    app.use("/api/common/features", commonFeaturesRouter);
    app.use("/api/common/newsletter", commonNewsletterRouter);
    app.use("/api/common/delivery-settings", commonDeliverySettingsRouter);
    app.use("/api/share", shopShareRouter);

    // --- Lightweight Ping Route ---
    // Keeps server alive on Render or uptime monitors
    app.get("/api/ping", (req, res) => {
      res.status(200).json({
        success: true,
        message: "Server is awake 🚀",
        time: new Date().toISOString(),
      });
    });

    // Start the server bound strictly to localhost (all external traffic goes through Nginx HTTPS)
    const HOST = process.env.HOST || "127.0.0.1";
    app.listen(PORT, HOST, () =>
      console.log(`😍😍 Server is now running on ${HOST}:${PORT} 🎉🥳`)
    );
  })
  .catch((error) => console.error("Failed to connect to MongoDB", error));
