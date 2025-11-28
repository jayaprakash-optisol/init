import { Router, Request, Response } from "express";
import { login, register } from "../services/authService";
import { authenticate } from "./middleware/auth";

const router = Router();

/**
 * POST /api/auth/register
 * Register a new user
 */
router.post("/register", async (req: Request, res: Response) => {
  try {
    const { email, password, role, channelSlug } = req.body;

    if (!email || !password) {
      res.status(400).json({ error: "Email and password are required" });
      return;
    }

    const result = await register({
      email,
      password,
      role: role || "fan",
      channelSlug,
    });

    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Registration failed";
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/auth/login
 * Login a user
 */
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      res.status(400).json({ error: "Email and password are required" });
      return;
    }

    const result = await login({ email, password });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Login failed";
    res.status(401).json({ error: message });
  }
});

/**
 * GET /api/auth/me
 * Get current user info
 */
router.get("/me", authenticate, async (req: Request, res: Response) => {
  try {
    const user = req.user!;
    res.json({
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      hostProfile: user.hostProfile,
    });
  } catch (error) {
    res.status(500).json({ error: "Failed to get user info" });
  }
});

export default router;
