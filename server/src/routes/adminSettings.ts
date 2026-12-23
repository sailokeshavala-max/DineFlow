
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";

import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

// Only administrators can access settings

router.use(authenticate, authorize("ADMIN"));

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// SETTINGS VALIDATION
// ==========================================

const settingsSchema = z.object({
  name: z.string()
    .trim()
    .min(2)
    .max(100),

  openingHours: z.string()
    .trim()
    .max(150),
}).strict();

const settingsSelection = {
  id: true,
  name: true,
  gstPercent: true,
  openingHours: true,
  currency: true,
  updatedAt: true,
} as const;

// ==========================================
// GET RESTAURANT SETTINGS
// GET /api/admin-settings
// ==========================================

router.get("/", async (_req, res) => {

  try {

    const settings = await prisma.settings.findUnique({
      where: {
        id: 1,
      },

      select: settingsSelection,
    });

    if (!settings) {
      return res.status(404).json({
        success: false,
        message: "Restaurant settings have not been initialized.",
      });
    }

    return res.json({
      success: true,
      settings,
    });

  } catch (error) {

    console.error(
      "Restaurant settings error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to load restaurant settings.",
    });

  }
});

// ==========================================
// UPDATE RESTAURANT SETTINGS
// PUT /api/admin-settings
// ==========================================

router.put("/", async (req, res) => {

  const parsed =
    settingsSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Enter a valid restaurant name and opening hours.",
    });
  }

  try {

    const settings = await prisma.settings.upsert({

      where: {
        id: 1,
      },

      update: {
        name: parsed.data.name,

        openingHours:
          parsed.data.openingHours || null,
      },

      create: {
        id: 1,

        name: parsed.data.name,

        openingHours:
          parsed.data.openingHours || null,

        gstPercent: 0,

        currency: "INR",
      },

      select: settingsSelection,
    });

    return res.json({
      success: true,

      message:
        "Restaurant settings saved successfully.",

      settings,
    });

  } catch (error) {

    console.error(
      "Update restaurant settings error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to save restaurant settings.",
    });

  }
});

export default router;
