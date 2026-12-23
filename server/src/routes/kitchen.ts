import { notifyOrderStatusUpdated } from "../realtime.js";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

// ==========================================
// KITCHEN AUTHORIZATION
// ==========================================

router.use(
  authenticate,
  authorize("ADMIN", "KITCHEN")
);

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// KITCHEN ORDER RESPONSE
// ==========================================

const kitchenOrderSelection = {
  id: true,
  status: true,
  note: true,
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
      instructions: true,
      unitPrice: true,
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
// GET ALL ACTIVE KITCHEN ORDERS
// GET /api/kitchen/orders
// ==========================================

router.get("/orders", async (_req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: {
        status: {
          in: [
            "PLACED",
            "ACCEPTED",
            "PREPARING",
            "READY",
          ],
        },

        session: {
          closedAt: null,
        },
      },

      orderBy: {
        createdAt: "asc",
      },

      select: kitchenOrderSelection,
    });

    const formattedOrders = orders.map(
      ({ session, ...order }) => ({
        ...order,
        tableNumber: session.table.number,
      })
    );

    // Dashboard statistics

    const statistics = {
      total: orders.length,

      placed: orders.filter(
        (order) => order.status === "PLACED"
      ).length,

      accepted: orders.filter(
        (order) => order.status === "ACCEPTED"
      ).length,

      preparing: orders.filter(
        (order) => order.status === "PREPARING"
      ).length,

      ready: orders.filter(
        (order) => order.status === "READY"
      ).length,
    };

    return res.json({
      success: true,
      statistics,
      orders: formattedOrders,
    });

  } catch (error) {
    console.error(
      "Unable to retrieve kitchen orders:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve kitchen orders.",
    });
  }
});

// ==========================================
// ORDER STATUS VALIDATION
// ==========================================

const statusSchema = z.object({
  status: z.enum([
    "ACCEPTED",
    "PREPARING",
    "READY",
  ]),
});

const previousStatus = {
  ACCEPTED: "PLACED",
  PREPARING: "ACCEPTED",
  READY: "PREPARING",
} as const;

// ==========================================
// UPDATE KITCHEN ORDER STATUS
// PATCH /api/kitchen/orders/:id/status
// ==========================================

router.patch(
  "/orders/:id/status",
  async (req, res) => {
    try {

      // Validate order ID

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

      // Validate requested status

      const validation =
        statusSchema.safeParse(req.body);

      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid kitchen order status.",
        });
      }

      const newStatus =
        validation.data.status;

      const requiredStatus =
        previousStatus[newStatus];

      // ====================================
      // DATABASE TRANSACTION
      // ====================================

      const result = await prisma.$transaction(
        async (tx) => {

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

          if (!existingOrder) {
            return {
              success: false as const,
              code: 404,
              message: "Order not found.",
            };
          }

          if (existingOrder.session.closedAt) {
            return {
              success: false as const,
              code: 409,
              message: "Dining session is closed.",
            };
          }

          // Prevent invalid status transitions

          if (
            existingOrder.status !== requiredStatus
          ) {
            return {
              success: false as const,
              code: 409,

              message:
                `Cannot change ${existingOrder.status} ` +
                `to ${newStatus}.`,
            };
          }

          // Update only if the order still
          // has the expected previous status

          const updated = await tx.order.updateMany({
            where: {
              id: orderId,
              status: requiredStatus,

              session: {
                closedAt: null,
              },
            },

            data: {
              status: newStatus,
            },
          });

          if (updated.count !== 1) {
            return {
              success: false as const,
              code: 409,
              message:
                "Order status changed. Refresh and retry.",
            };
          }

          // Record order status and timestamp

          await tx.orderStatusHistory.create({
            data: {
              orderId,
              status: newStatus,
            },
          });

          // Retrieve updated order

          const order =
            await tx.order.findUniqueOrThrow({
              where: {
                id: orderId,
              },

              select: kitchenOrderSelection,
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

      if (!result.success) {
        return res.status(result.code).json({
          success: false,
          message: result.message,
        });
      }

// Notify customer and staff after successful update

notifyOrderStatusUpdated(orderId);

return res.json({
  success: true,
  message: `Order updated to ${newStatus}.`,
  order: result.order,
});

    } catch (error) {
      console.error(
        "Kitchen order update failed:",
        error instanceof Error
          ? error.name
          : "Unknown error"
      );

      return res.status(500).json({
        success: false,
        message: "Unable to update order status.",
      });
    }
  }
);

export default router;
