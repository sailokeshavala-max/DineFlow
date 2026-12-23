
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db.js";
import {
  authenticate,
  authorize,
} from "../middleware/auth.js";
import {
  notifyOrderStatusUpdated,
} from "../realtime.js";

const router = Router();

// ==========================================
// BILLING AUTHORIZATION
// ==========================================

router.use(
  authenticate,
  authorize("ADMIN", "WAITER")
);

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// BILLING RESPONSE FIELDS
// ==========================================

const billingSelection = {
  id: true,
  status: true,
  subtotal: true,
  discount: true,
  gstPercent: true,
  tax: true,
  total: true,
  createdAt: true,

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

  payment: {
    select: {
      id: true,
      method: true,
      amount: true,
      status: true,
      reference: true,
      paidAt: true,
    },
  },
} as const;

// ==========================================
// RETRIEVE BILLING ORDERS
// GET /api/billing/orders
// ==========================================

router.get("/orders", async (_req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: {
        status: {
          in: ["SERVED", "PAID"],
        },

        session: {
          closedAt: null,
        },
      },

      orderBy: {
        createdAt: "desc",
      },

      select: billingSelection,
    });

    const formattedOrders = orders.map(
      ({ session, ...order }) => ({
        ...order,
        tableNumber: session.table.number,
      })
    );

    return res.json({
      success: true,
      orders: formattedOrders,
    });

  } catch (error) {
    console.error(
      "Billing retrieval failed:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve billing orders.",
    });
  }
});

// ==========================================
// PAYMENT VALIDATION
// ==========================================

const paymentSchema = z.object({
  method: z.enum([
    "CASH",
    "UPI_SIM",
  ]),
});

// ==========================================
// RECORD PAYMENT
// POST /api/billing/orders/:id/pay
// ==========================================

router.post("/orders/:id/pay", async (req, res) => {
  try {
    const orderId = Number(req.params.id);

    if (
      !Number.isInteger(orderId) ||
      orderId <= 0 ||
      orderId > 2147483647
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const validation =
      paymentSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment method.",
      });
    }

    const { method } = validation.data;

    // ======================================
    // SECURE DATABASE TRANSACTION
    // ======================================

    const result = await prisma.$transaction(
      async (tx) => {

        const order = await tx.order.findUnique({
          where: {
            id: orderId,
          },

          select: {
            id: true,
            status: true,
            total: true,

            payment: true,

            session: {
              select: {
                closedAt: true,
              },
            },
          },
        });

        if (!order) {
          return {
            success: false as const,
            code: 404,
            message: "Order not found.",
          };
        }

        // Prevent duplicate payments

        if (
          order.status === "PAID" &&
          order.payment?.status === "PAID" &&
          order.payment.method === method
        ) {
          return {
            success: true as const,
            duplicate: true,
            payment: order.payment,
          };
        }

        if (order.session.closedAt) {
          return {
            success: false as const,
            code: 409,
            message: "Dining session is closed.",
          };
        }

        // Only served orders can be paid

        if (order.status !== "SERVED") {
          return {
            success: false as const,
            code: 409,
            message:
              "Only served orders can be paid.",
          };
        }

        if (order.payment) {
          return {
            success: false as const,
            code: 409,
            message:
              "A payment record already exists.",
          };
        }

        // Update order status

        const updated = await tx.order.updateMany({
          where: {
            id: orderId,
            status: "SERVED",

            session: {
              closedAt: null,
            },
          },

          data: {
            status: "PAID",
          },
        });

        if (updated.count !== 1) {
          return {
            success: false as const,
            code: 409,
            message:
              "Order changed. Refresh and retry.",
          };
        }

        // Use the amount stored in the database

        const payment = await tx.payment.create({
          data: {
            orderId,
            method,
            amount: order.total,
            status: "PAID",

            reference:
              method === "UPI_SIM"
                ? `SIM-${randomUUID()}`
                : null,

            paidAt: new Date(),
          },
        });

        // Record payment completion timestamp

        await tx.orderStatusHistory.create({
          data: {
            orderId,
            status: "PAID",
          },
        });

        return {
          success: true as const,
          duplicate: false,
          payment,
        };
      },

      {
        isolationLevel: "Serializable",
      }
    );

    if (!result.success) {
      return res.status(result.code).json({
        success: false,
        message: result.message,
      });
    }

    // Notify customer and staff

    if (!result.duplicate) {
      notifyOrderStatusUpdated(orderId);
    }

    return res.json({
      success: true,
      duplicate: result.duplicate,
      simulated: method === "UPI_SIM",

      message: result.duplicate
        ? "Payment already recorded."
        : method === "UPI_SIM"
          ? "Simulated UPI payment completed."
          : "Cash payment recorded successfully.",

      payment: result.payment,
    });

  } catch (error) {

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (
        error.code === "P2034" ||
        error.code === "P2002"
      )
    ) {
      return res.status(409).json({
        success: false,
        message:
          "Payment conflict. Refresh and retry.",
      });
    }

    console.error(
      "Payment recording failed:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to record payment.",
    });
  }
});

export default router;
