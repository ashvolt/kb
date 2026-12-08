const express = require("express");
const controller = require("../controllers/orders.controller");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

router.get("/", requireAuth, controller.list);
router.get("/:id", requireAuth, controller.get);
router.post("/", requireAuth, controller.create);
router.delete("/:id", requireAuth, controller.cancel);

module.exports = router;
