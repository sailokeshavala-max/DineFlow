
import { Router } from "express";
import { z } from "zod";
import { createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { prisma } from "../db.js";

const router = Router();

// ==========================================
// TRACKING REQUEST VALIDATION
// ==========================================

const trackingSchema = z.object({
  orderId: z.number()
    .int()
    .positive()
    .max(2147483647),

  trackingToken: z.string().regex(
    /^[a-f0-9]{64}$/
  ),
});

// ==========================================
// RATE LIMITING
// ==========================================

const trackingLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many tracking requests.",
  },
});

// ==========================================
// CUSTOMER ORDER TRACKING
// POST /api/order-tracking
// ==========================================

router.post(
  "/",
  trackingLimiter,
  async (req, res) => {

    res.setHeader(
      "Cache-Control",
      "no-store"
    );

    try {

      const validation =
        trackingSchema.safeParse(req.body);

      if (!validation.success) {

        return res.status(400).json({
          success: false,
          message: "Invalid tracking information.",
        });

      }

      const {
        orderId,
        trackingToken,
      } = validation.data;

      // Hash the customer tracking token

      const trackingTokenHash =
        createHash("sha256")
          .update(trackingToken)
          .digest("hex");

      // Retrieve only the authorized order

      const order = await prisma.order.findFirst({

        where: {
          id: orderId,
          trackingTokenHash,
        },

        select: {
          id: true,
          status: true,
          subtotal: true,
          tax: true,
          discount: true,
          total: true,
          createdAt: true,
          updatedAt: true,

          session: {
            select: {
              table: {
                select: {
                  number: true,
                },
              },
            },
          },

          items: {
            select: {
              id: true,
              name: true,
              quantity: true,
              variant: true,
              addOns: true,
              unitPrice: true,
              total: true,
            },
          },

          statusHistory: {
            orderBy: {
              createdAt: "asc",
            },

            select: {
              id: true,
              status: true,
              createdAt: true,
            },
          },
        },

      });

      if (!order) {

        return res.status(404).json({
          success: false,
          message: "Order not found.",
        });

      }

      const {
        session,
        ...orderDetails
      } = order;

      return res.json({
        success: true,

        tableNumber: session.table.number,

        order: orderDetails,
      });

    } catch (error) {

      console.error(
        "Order tracking failed:",
        error instanceof Error
          ? error.name
          : "Unknown error"
      );

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve order status.",
      });

    }
  }
);

export default router;
