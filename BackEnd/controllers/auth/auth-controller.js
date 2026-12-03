const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const User = require("../../models/users");
const Order = require("../../models/order");

const {
  generateTokenAndSetCookie,
} = require("../../utils/generateTokenAndSetCookie");

const {
  sendPasswordResetEmail,
  sendResetSuccessEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} = require("../../resend/emails");

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Strip all sensitive internal fields (password, OTPs, reset tokens) before sending user to client.
 * Prevents exposure in Chrome DevTools Network tab / Redux state.
 */
const sanitizeUser = (userDoc) => {
  if (!userDoc) return null;
  const obj = typeof userDoc.toObject === "function" ? userDoc.toObject() : { ...userDoc };
  return {
    id: obj._id || obj.id,
    userName: obj.userName,
    email: obj.email,
    phone: obj.phone || "",
    role: obj.role || "user",
    isVerified: Boolean(obj.isVerified),
    lastLogin: obj.lastLogin || null,
    createdAt: obj.createdAt || null,
  };
};

/**
 * Retroactively link past guest orders to newly registered / logged-in user
 */
const linkGuestOrdersToUser = async (userEmail, userId) => {
  if (!userEmail || !userId) return;
  try {
    const cleanEmail = String(userEmail).toLowerCase().trim();
    const emailRegex = new RegExp(`^${escapeRegex(cleanEmail)}$`, "i");
    const result = await Order.updateMany(
      {
        $and: [
          {
            $or: [
              { payerId: { $regex: emailRegex } },
              { "addressInfo.email": { $regex: emailRegex } },
            ],
          },
          {
            $or: [
              { userId: { $regex: /^guest_/ } },
              { isGuest: true },
              { userId: null },
              { userId: "" },
            ],
          },
        ],
      },
      {
        $set: {
          userId: userId.toString(),
          isGuest: false,
        },
      }
    );
    if (result.modifiedCount > 0) {
      console.log(`Retroactively linked ${result.modifiedCount} guest order(s) to user ${cleanEmail} (${userId})`);
    }
  } catch (err) {
    console.error("Error linking guest orders to user:", err);
  }
};

/**
 * Register a new user
 */
const registerUser = async (req, res) => {
  const { userName, email, password, phone } = req.body;

  try {
    if (
      typeof userName !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !userName.trim() ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({ success: false, message: "All fields are required" });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanUserName = userName.trim();
    const emailFormatRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailFormatRegex.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Please enter a valid email address" });
    }
    if (cleanUserName.length < 2) {
      return res.status(400).json({ success: false, message: "Name must be at least 2 characters" });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });
    }
    if (typeof phone === "string" && phone.trim()) {
      const phoneDigits = phone.replace(/\D/g, "");
      if (phoneDigits.length < 10 || phoneDigits.length > 15) {
        return res.status(400).json({ success: false, message: "Please enter a valid phone number" });
      }
    }
    const emailMatchRegex = new RegExp(`^${escapeRegex(cleanEmail)}$`, "i");

    // Check for existing user by email (case-insensitive)
    const checkUserEmail = await User.findOne({ email: { $regex: emailMatchRegex } });
    if (checkUserEmail) {
      return res.status(400).json({ success: false, message: "A user with this email already exists" });
    }

    // Check for existing user by userName
    const checkUserName = await User.findOne({ userName: cleanUserName });
    if (checkUserName) {
      return res.status(400).json({ success: false, message: "This username is already taken" });
    }

    const hashPassword = await bcrypt.hash(password, 12);
    const verificationToken = crypto.randomInt(100000, 1000000).toString();

    const newUser = new User({
      userName: cleanUserName,
      email: cleanEmail,
      phone: typeof phone === "string" ? phone.trim() : "",
      password: hashPassword,
      verificationToken,
      verificationTokenExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });

    await newUser.save();

    const token = generateTokenAndSetCookie(res, newUser._id);

    // Email sending - won't break registration if it fails
    try {
      const emailSent = await sendVerificationEmail(newUser.email, verificationToken);
      if (!emailSent) {
        console.error("Verification email sending failed for:", newUser.email);
      }
    } catch (emailErr) {
      console.error("Email service error:", emailErr.message);
    }

    const user = sanitizeUser(newUser);

    res.status(201).json({
      success: true,
      message: "Registration successful. Please check your email for verification code.",
      token,
      user,
    });
  } catch (e) {
    console.error("Registration error details:", e);
    if (e.code === 11000) {
      const field = Object.keys(e.keyPattern)[0];
      return res.status(400).json({
        success: false,
        message: `This ${field === "userName" ? "username" : field} is already taken`,
      });
    }
    res.status(500).json({ success: false, message: "Internal server error during registration" });
  }
};

/**
 * Verify user email with code
 */
const verifyEmail = async (req, res) => {
  const { code } = req.body;

  try {
    if (typeof code !== "string" || !code.trim()) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code",
      });
    }

    const user = await User.findOne({
      verificationToken: code.trim(),
      verificationTokenExpiresAt: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code",
      });
    }

    user.isVerified = true;
    user.verificationToken = undefined;
    user.verificationTokenExpiresAt = undefined;
    await user.save();

    // Link any previous guest orders placed with this email
    linkGuestOrdersToUser(user.email, user._id).catch((err) =>
      console.error("Order linking error on verify:", err)
    );

    await sendWelcomeEmail(user.email, user.userName);

    // Clear session so user logs in fresh after verification
    res.clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      path: "/",
    });

    res.status(200).json({ success: true, message: "Email verified successfully" });
  } catch (error) {
    console.error("Verify email error:", error);
    res.status(500).json({ success: false, message: "Internal server error during verification" });
  }
};

/**
 * Authenticate user
 */
const loginUser = async (req, res) => {
  const { email, password } = req.body;
  try {
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({
      email: { $regex: new RegExp(`^${escapeRegex(cleanEmail)}$`, "i") },
    });

    // Security: Use generic error message to prevent account enumeration
    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    const token = generateTokenAndSetCookie(res, user._id);
    user.lastLogin = new Date();
    await user.save();

    // Link any previous guest orders placed with this email
    linkGuestOrdersToUser(user.email, user._id).catch((err) =>
      console.error("Order linking error on login:", err)
    );

    const userData = sanitizeUser(user);

    res.status(200).json({
      success: true,
      message: "Logged in successfully",
      token,
      user: userData,
    });
  } catch (e) {
    console.error("Login error:", e);
    res.status(500).json({ success: false, message: "Internal server error during login" });
  }
};

/**
 * Log out user
 */
const logoutUser = (req, res) => {
  res
    .clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      path: "/",
    })
    .status(200)
    .json({ success: true, message: "Logged out successfully" });
};

/**
 * Handle forgot password request
 */
const forgotPassword = async (req, res) => {
  const { email } = req.body;

  if (typeof email !== "string" || !email.trim()) {
    return res.status(400).json({ success: false, message: "Email is required" });
  }

  try {
    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({
      email: { $regex: new RegExp(`^${escapeRegex(cleanEmail)}$`, "i") },
    });

    if (!user) {
      return res.status(200).json({
        success: true,
        message: "If an account exists with this email, a recovery link has been sent",
      });
    }

    const resetToken = crypto.randomBytes(20).toString("hex");

    user.resetPasswordToken = resetToken;
    user.resetPasswordExpiresAt = Date.now() + 3600000; // 1 hour
    await user.save();

    const baseUrl = process.env.FRONTEND_URL || process.env.CLIENT_URL || "https://mobiletrends.ng";
    const resetURL = `${baseUrl.replace(/\/$/, "")}/auth/reset-password/${resetToken}`;

    await sendPasswordResetEmail(user.email, resetURL);

    res.status(200).json({
      success: true,
      message: "If an account exists with this email, a recovery link has been sent",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * Reset password with token
 */
const resetPassword = async (req, res) => {
  const { token } = req.params;
  const { password } = req.body;

  try {
    if (typeof token !== "string" || typeof password !== "string" || !token.trim() || password.length < 6) {
      return res.status(400).json({ success: false, message: "Invalid reset token or password too short" });
    }

    const user = await User.findOne({
      resetPasswordToken: token.trim(),
      resetPasswordExpiresAt: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: "Invalid or expired reset token" });
    }

    user.password = await bcrypt.hash(password, 12);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpiresAt = undefined;
    await user.save();

    await sendResetSuccessEmail(user.email);
    res.status(200).json({ success: true, message: "Password reset successful" });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * Authentication Middleware
 * Supports both HTTP-only cookies and Bearer Authorization header (for mobile Safari / ITP resilience)
 */
const authMiddleware = async (req, res, next) => {
  let token = req.cookies?.token;

  if (!token || token === "undefined" || token === "null") {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const bearerToken = authHeader.split(" ")[1];
      if (bearerToken && bearerToken !== "undefined" && bearerToken !== "null") {
        token = bearerToken;
      }
    }
  }

  if (!token) {
    return res.status(401).json({ success: false, message: "Unauthorized: No token provided" });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.userId).select(
      "-password -verificationToken -verificationTokenExpiresAt -resetPasswordToken -resetPasswordExpiresAt"
    );
    if (!user) {
      return res.status(401).json({ success: false, message: "User not found or account deactivated" });
    }

    req.userId = user._id.toString();
    req.user = user;
    req.userRole = user.role || "user";
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({ success: false, message: "Session expired. Please log in again." });
    }
    return res.status(401).json({ success: false, message: "Invalid session token" });
  }
};

/**
 * Admin Role Authorization Middleware
 * Enforces authenticated user with role === 'admin'
 */
const adminAuthMiddleware = (req, res, next) => {
  authMiddleware(req, res, () => {
    if (req.userRole !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Admin privileges required",
      });
    }
    next();
  });
};

/**
 * Check current auth status
 */
const checkAuth = async (req, res) => {
  try {
    const user = req.user || (await User.findById(req.userId).select("-password"));
    if (!user) {
      return res.status(401).json({ success: false, message: "User not found" });
    }

    const userData = sanitizeUser(user);

    res.status(200).json({ success: true, user: userData });
  } catch (error) {
    console.error("checkAuth error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * Update user profile (userName, email)
 */
const updateProfile = async (req, res) => {
  try {
    const { userName, email } = req.body;
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    if (userName && userName.trim()) {
      user.userName = userName.trim();
    }

    if (email && email.trim() && email.trim().toLowerCase() !== user.email.toLowerCase()) {
      const cleanNewEmail = email.trim().toLowerCase();
      const existing = await User.findOne({
        email: { $regex: new RegExp(`^${escapeRegex(cleanNewEmail)}$`, "i") },
      });
      if (existing && existing._id.toString() !== user._id.toString()) {
        return res.status(400).json({ success: false, message: "Email is already in use by another account" });
      }
      user.email = cleanNewEmail;
    }

    await user.save();

    const userData = sanitizeUser(user);

    res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      user: userData,
    });
  } catch (error) {
    console.error("updateProfile error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * Change user password
 */
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: "All fields are required" });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: "New password must be at least 6 characters" });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: "Current password is incorrect" });
    }

    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();

    res.status(200).json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    console.error("changePassword error:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
};

module.exports = {
  registerUser,
  verifyEmail,
  loginUser,
  logoutUser,
  forgotPassword,
  resetPassword,
  authMiddleware,
  adminAuthMiddleware,
  checkAuth,
  updateProfile,
  changePassword,
};
