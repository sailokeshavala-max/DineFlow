
import { Router } from "express";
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
// WAITER AUTHORIZATION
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
// ORDER RESPONSE FIELDS
// ==========================================

const waiterOrderSelection = {
  id: true,
  status: true,
  total: true,
  note: true,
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
      instructions: true,
      total: true,
    },
  },

  statusHistory: {
    orderBy: {
      createdAt: "asc",
    },

    select: {
      status: true,
      createdAt: true,
    },
  },
} as const;

// ==========================================
// GET WAITER ORDERS
// GET /api/waiter/orders
// ==========================================

router.get("/orders", async (_req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: {
        status: {
          in: ["READY", "SERVED"],
        },

        session: {
          closedAt: null,
        },
      },

      orderBy: {
        createdAt: "asc",
      },

      select: waiterOrderSelection,
    });

    const formattedOrders = orders.map(
      ({ session, ...order }) => ({
        ...order,
        tableNumber: session.table.number,
      })
    );

    return res.json({
      success: true,

      statistics: {
        total: orders.length,

        ready: orders.filter(
          (order) => order.status === "READY"
        ).length,

        served: orders.filter(
          (order) => order.status === "SERVED"
        ).length,
      },

      orders: formattedOrders,
    });

  } catch (error) {
    console.error(
      "Waiter orders error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve waiter orders.",
    });
  }
});

// ==========================================
// GET RESTAURANT TABLES
// GET /api/waiter/tables
// ==========================================

router.get("/tables", async (_req, res) => {
  try {
    const tables = await prisma.table.findMany({
      where: {
        isActive: true,
      },

      orderBy: {
        number: "asc",
      },

      select: {
        id: true,
        number: true,
        capacity: true,
        status: true,
        isActive: true,

        // Required for customer menu links

        token: true,

        // Required for dining session management

        sessions: {
          where: {
            closedAt: null,
          },

          select: {
            id: true,
          },

          take: 2,
        },
      },
    });

    const statistics = {
      total: tables.length,

      available: tables.filter(
        (table) =>
          table.status === "AVAILABLE"
      ).length,

      occupied: tables.filter(
        (table) =>
          table.status === "OCCUPIED"
      ).length,

      cleaning: tables.filter(
        (table) =>
          table.status === "CLEANING"
      ).length,
    };

    return res.json({
      success: true,
      statistics,
      tables,
    });

  } catch (error) {
    console.error(
      "Waiter tables error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve tables.",
    });
  }
});

// ==========================================
// MARK ORDER AS SERVED
// PATCH /api/waiter/orders/:id/serve
// ==========================================

router.patch("/orders/:id/serve", async (req, res) => {

  try {

    // Declare the order ID

    const orderId = Number(req.params.id);

    // Validate the order ID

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

    // ======================================
    // DATABASE TRANSACTION
    // ======================================

    const result = await prisma.$transaction(
      async (tx) => {

        // Find the existing order

        const existingOrder =
          await tx.order.findUnique({
            where: {
              id: orderId,
            },

            select: {
              id: true,
              status: true,

              session: {
                select: {
                  closedAt: true,
                },
              },
            },
          });

        // Check whether the order exists

        if (!existingOrder) {
          return {
            success: false as const,
            code: 404,
            message: "Order not found.",
          };
        }

        // Check whether the dining session is active

        if (existingOrder.session.closedAt) {
          return {
            success: false as const,
            code: 409,
            message: "Dining session is closed.",
          };
        }

        // Only READY orders can be served

        if (existingOrder.status !== "READY") {
          return {
            success: false as const,
            code: 409,

            message:
              "Only ready orders can be marked as served.",
          };
        }

        // Update the order status

        const updated = await tx.order.updateMany({
          where: {
            id: orderId,
            status: "READY",

            session: {
              closedAt: null,
            },
          },

          data: {
            status: "SERVED",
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

        // Record the serving timestamp

        await tx.orderStatusHistory.create({
          data: {
            orderId,
            status: "SERVED",
          },
        });

        // Retrieve the updated order

        const order =
          await tx.order.findUniqueOrThrow({
            where: {
              id: orderId,
            },

            select: waiterOrderSelection,
          });

        const {
          session,
          ...orderDetails
        } = order;

        return {
          success: true as const,

          order: {
            ...orderDetails,
            tableNumber: session.table.number,
          },
        };
      }
    );

    // Handle unsuccessful transactions

    if (!result.success) {
      return res.status(result.code).json({
        success: false,
        message: result.message,
      });
    }

    // ======================================
    // REAL-TIME NOTIFICATION
    // ======================================

    notifyOrderStatusUpdated(orderId);

    return res.json({
      success: true,
      message: "Food served successfully.",
      order: result.order,
    });

  } catch (error) {

    console.error(
      "Serve order error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to mark order as served.",
    });

  }
});

// ==========================================
// EXPORT ROUTER
// ==========================================

export default router;
