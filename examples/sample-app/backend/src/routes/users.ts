import { Router } from "express";
import { User } from "../models/user";

const router = Router();
router.get("/", async (_req, res) => res.json(await User.find()));
router.patch("/:id", async (req, res) => res.json(await User.findByIdAndUpdate(req.params.id, req.body)));
export default router;
