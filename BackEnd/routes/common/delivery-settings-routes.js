const express = require("express");
const {
  getDeliverySettings,
  updateDeliverySettings,
} = require("../../controllers/common/delivery-settings-controller");
const { adminAuthMiddleware } = require("../../controllers/auth/auth-controller");

const router = express.Router();

router.get("/", getDeliverySettings);
router.put("/", adminAuthMiddleware, updateDeliverySettings);

module.exports = router;

