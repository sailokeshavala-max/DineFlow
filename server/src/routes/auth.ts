import {
  authenticate,
  authorize,
} from "../middleware/auth.js";
import "dotenv/config";
import { Router } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { randomBytes } from "node:crypto";
import { prisma } from "../db.js";

const router = Router();

const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret || !/^[a-f0-9]{128}$/i.test(jwtSecret)) {
  throw new Error("Configure a valid JWT_SECRET in .env");
}

// Dummy password hash prevents obvious timing differences
// when an email address does not exist.

const dummyHash = bcrypt.hashSync(
  randomBytes(32).toString("hex"),
  12
);

// Login input validation

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72
  ),
});

// Login rate limiting

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts. Try again later.",
  },
});

// POST /api/auth/login

router.post("/login", loginLimiter, async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email and password.",
      });
    }

    const { email, password } = parsed.data;

    // Find staff account

    const user = await prisma.user.findUnique({
      where: { email },
    });

    // Verify password

    const isPasswordValid = await bcrypt.compare(
      password,
      user?.passwordHash ?? dummyHash
    );

    if (!user || !user.isActive || !isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    // Generate signed JWT token

    const token = jwt.sign(
      {
        role: user.role,
      },
      jwtSecret,
      {
        algorithm: "HS256",
        subject: String(user.id),
        issuer: "dineflow",
        audience: "dineflow-staff",
        expiresIn: "1h",
      }
    );

    // Return successful response

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });

  } catch (error) {
    console.error("Staff login failed:", {
    name: error instanceof Error ? error.name : "Unknown",
    code: (error as { code?: string })?.code
    });

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
});

// Get current authenticated staff profile

router.get("/me", authenticate, (req, res) => {
  return res.json({
    success: true,
    user: req.staff,
  });
});

// Test admin permissions

router.get(
  "/admin/check",
  authenticate,
  authorize("ADMIN"),
  (req, res) => {
    return res.json({
      success: true,
      message: "Admin access granted",
    });
  }
);

// Test kitchen permissions

router.get(
  "/kitchen/check",
  authenticate,
  authorize("ADMIN", "KITCHEN"),
  (req, res) => {
    return res.json({
      success: true,
      message: "Kitchen access granted",
    });
  }
);

// Test waiter permissions

router.get(
  "/waiter/check",
  authenticate,
  authorize("ADMIN", "WAITER"),
  (req, res) => {
    return res.json({
      success: true,
      message: "Waiter access granted",
    });
  }
);

export default router;
