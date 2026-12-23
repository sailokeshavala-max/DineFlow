import QRCode from "qrcode";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";

import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

// ==========================================
// GET ALL RESTAURANT TABLES
// Admin access only
// GET /api/tables
// ==========================================

router.get(
  "/",
  authenticate,
  authorize("ADMIN"),
  async (_req, res) => {
    try {
      const tables = await prisma.table.findMany({
        orderBy: {
          number: "asc",
        },

        select: {
          id: true,
          number: true,
          token: true,
          capacity: true,
          status: true,
          isActive: true,
        },
      });

      return res.status(200).json({
        success: true,
        message: "Restaurant tables fetched successfully",
        totalTables: tables.length,
        tables,
      });

    } catch {
      console.error("Failed to fetch restaurant tables");

      return res.status(500).json({
        success: false,
        message: "Unable to load restaurant tables.",
      });
    }
  }
);

// ==========================================
// IDENTIFY TABLE USING QR TOKEN
// Public customer access
// GET /api/tables/lookup/:token
// ==========================================

router.get("/lookup/:token", async (req, res) => {
  try {
    const validation = z.string().uuid().safeParse(
      req.params.token
    );

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid table QR code.",
      });
    }

    const table = await prisma.table.findUnique({
      where: {
        token: validation.data,
      },

      select: {
        number: true,
        capacity: true,
        isActive: true,
      },
    });

    if (!table || !table.isActive) {
      return res.status(404).json({
        success: false,
        message: "Table not found or unavailable.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Restaurant table identified successfully",
      table: {
        number: table.number,
        capacity: table.capacity,
      },
    });

  } catch {
    console.error("Table identification failed");

    return res.status(500).json({
      success: false,
      message: "Unable to identify restaurant table.",
    });
  }
});

// ==========================================
// GENERATE RESTAURANT TABLE QR CODE
// Admin access only
// GET /api/tables/:number/qr
// ==========================================

router.get(
  "/:number/qr",
  authenticate,
  authorize("ADMIN"),
  async (req, res) => {
    try {
      const validation = z.coerce
        .number()
        .int()
        .positive()
        .max(2147483647)
        .safeParse(req.params.number);

      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid table number.",
        });
      }

      const table = await prisma.table.findUnique({
        where: {
          number: validation.data,
        },
        select: {
          number: true,
          token: true,
          isActive: true,
        },
      });

      if (!table || !table.isActive) {
        return res.status(404).json({
          success: false,
          message: "Table not found or unavailable.",
        });
      }

      const customerAppUrl =
        process.env.CUSTOMER_APP_URL ||
        "http://localhost:5173";

      const customerUrl = new URL(
        "/menu",
        customerAppUrl
      );

      customerUrl.searchParams.set(
        "table",
        table.token
      );

      const qrImage = await QRCode.toBuffer(
        customerUrl.toString(),
        {
          type: "png",
          width: 600,
          margin: 4,
          errorCorrectionLevel: "H",
          color: {
            dark: "#000000",
            light: "#FFFFFF",
          },
        }
      );

      const filename =
        `DineFlow-Table-${String(table.number).padStart(2, "0")}.png`;

      res.setHeader("Content-Type", "image/png");

      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename}"`
      );

      res.setHeader(
        "Cache-Control",
        "private, no-store"
      );

      return res.status(200).send(qrImage);

    } catch {
      console.error("QR code generation failed");

      return res.status(500).json({
        success: false,
        message: "Unable to generate QR code.",
      });
    }
  }
);

export default router;
