
import { Router } from "express";
import type { Response } from "express";
import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "../db.js";

import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

router.use(authenticate, authorize("ADMIN"));

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// VALIDATION
// ==========================================

const passwordSchema = z.string()
  .min(12)
  .max(72)
  .refine(
    (value) =>
      Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed 72 bytes."
  );

const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(100),

  email: z.string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),

  password: passwordSchema,

  role: z.enum(["KITCHEN", "WAITER"]),
});

const statusSchema = z.object({
  isActive: z.boolean(),
});

const resetPasswordSchema = z.object({
  password: passwordSchema,
});

const staffSelection = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
} as const;

function validId(id: number) {
  return (
    Number.isInteger(id) &&
    id > 0 &&
    id <= 2147483647
  );
}

// ==========================================
// ERROR HANDLING
// ==========================================

function handleError(
  error: unknown,
  res: Response
) {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error
      ? error.code
      : null;

  if (code === "P2002") {
    return res.status(409).json({
      success: false,
      message: "This email is already registered.",
    });
  }

  console.error(
    "Admin staff error:",
    error instanceof Error
      ? error.name
      : "Unknown error"
  );

  return res.status(500).json({
    success: false,
    message: "Unable to manage staff.",
  });
}

// ==========================================
// GET ALL STAFF MEMBERS
// ==========================================

router.get("/", async (_req, res) => {
  try {
    const staff = await prisma.user.findMany({
      select: staffSelection,

      orderBy: {
        createdAt: "asc",
      },
    });

    const statistics = {
      total: staff.length,

      active: staff.filter(
        (user) => user.isActive
      ).length,

      inactive: staff.filter(
        (user) => !user.isActive
      ).length,

      admins: staff.filter(
        (user) => user.role === "ADMIN"
      ).length,

      kitchen: staff.filter(
        (user) => user.role === "KITCHEN"
      ).length,

      waiters: staff.filter(
        (user) => user.role === "WAITER"
      ).length,
    };

    return res.json({
      success: true,
      statistics,
      staff,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// CREATE NEW STAFF ACCOUNT
// ==========================================

router.post("/", async (req, res) => {

  const parsed =
    createStaffSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message:
        "Enter valid staff details and a password of at least 12 characters.",
    });
  }

  try {
    const {
      name,
      email,
      password,
      role,
    } = parsed.data;

    const passwordHash =
      await bcrypt.hash(password, 12);

    const staff = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        role,
        isActive: true,
      },

      select: staffSelection,
    });

    return res.status(201).json({
      success: true,
      message: "Staff account created successfully.",
      staff,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// ACTIVATE OR DEACTIVATE STAFF
// ==========================================

router.patch("/:id/status", async (req, res) => {

  const id = Number(req.params.id);

  const parsed =
    statusSchema.safeParse(req.body);

  if (!validId(id) || !parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid staff information.",
    });
  }

  try {

    const updated = await prisma.user.updateMany({
      where: {
        id,

        role: {
          in: ["KITCHEN", "WAITER"],
        },
      },

      data: {
        isActive: parsed.data.isActive,
      },
    });

    if (updated.count !== 1) {
      return res.status(404).json({
        success: false,
        message:
          "Staff member not found or account is protected.",
      });
    }

    return res.json({
      success: true,

      message: parsed.data.isActive
        ? "Staff account activated."
        : "Staff account deactivated.",
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// RESET STAFF PASSWORD
// ==========================================

router.patch("/:id/password", async (req, res) => {

  const id = Number(req.params.id);

  const parsed =
    resetPasswordSchema.safeParse(req.body);

  if (!validId(id) || !parsed.success) {
    return res.status(400).json({
      success: false,
      message:
        "Enter a valid password of at least 12 characters.",
    });
  }

  try {

    const passwordHash =
      await bcrypt.hash(
        parsed.data.password,
        12
      );

    const updated = await prisma.user.updateMany({
      where: {
        id,

        role: {
          in: ["KITCHEN", "WAITER"],
        },
      },

      data: {
        passwordHash,
      },
    });

    if (updated.count !== 1) {
      return res.status(404).json({
        success: false,
        message:
          "Staff member not found or account is protected.",
      });
    }

    return res.json({
      success: true,
      message: "Staff password reset successfully.",
    });

  } catch (error) {
    return handleError(error, res);
  }
});

export default router;
