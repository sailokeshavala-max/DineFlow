
import { Router } from "express";
import { prisma } from "../db.js";

const router = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// PUBLIC RESTAURANT SETTINGS
// GET /api/public-settings
// ==========================================

router.get("/", async (_req, res) => {
  try {

    const settings =
      await prisma.settings.findUnique({

        where: {
          id: 1,
        },

        select: {
          name: true,
          openingHours: true,
          gstPercent: true,
          currency: true,
        },

      });

    if (!settings) {

      return res.status(503).json({
        success: false,
        message:
          "Restaurant settings are unavailable.",
      });

    }

    // Convert GST percentage to an integer.
    // Example: 5% becomes 500 basis points.

    const gstBasisPoints =
      settings.gstPercent.mul(100).toNumber();

    if (
      !Number.isInteger(gstBasisPoints) ||
      gstBasisPoints < 0 ||
      gstBasisPoints > 10000
    ) {

      return res.status(503).json({
        success: false,
        message:
          "Restaurant tax configuration is invalid.",
      });

    }

    return res.json({
      success: true,

      settings: {

        name: settings.name,

        openingHours:
          settings.openingHours,

        currency: settings.currency,

        gstPercent:
          settings.gstPercent.toString(),

        gstBasisPoints,

      },
    });

  } catch (error) {

    console.error(
      "Public settings error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,

      message:
        "Unable to load restaurant settings.",
    });

  }
});

export default router;
