const express = require("express");
const { body } = require("express-validator");
const controller = require("../controllers/orders.controller");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

const orderRules = [
  body("customerEmail").isEmail().withMessage("Enter a valid email"),
  body("quantity").isInt({ min: 1, max: 100 }).withMessage("Quantity must be between 1 and 100"),
  body("note").optional().isLength({ max: 200 }),
];

router.get("/", requireAuth, controller.list);
router.get("/:id", requireAuth, controller.get);
router.post("/", requireAuth, orderRules, controller.create);
router.delete("/:id", requireAuth, controller.cancel);

module.exports = router;
