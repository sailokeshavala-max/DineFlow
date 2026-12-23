
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import type { Prisma } from "../generated/prisma/client.js";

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

function validDate(value: string) {
  const date = new Date(
    `${value}T00:00:00.000Z`
  );

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

const dateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(validDate, "Invalid date.");

const querySchema = z.object({

  page: z.coerce.number()
    .int()
    .min(1)
    .max(100000)
    .default(1),

  orderId: z.coerce.number()
    .int()
    .positive()
    .max(2147483647)
    .optional(),

  tableNumber: z.coerce.number()
    .int()
    .positive()
    .max(9999)
    .optional(),

  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "READY",
    "SERVED",
    "PAID",
    "CANCELLED",
  ]).optional(),

  payment: z.enum([
    "PAID",
    "PENDING",
    "FAILED",
    "NONE",
  ]).optional(),

  from: dateSchema.optional(),

  to: dateSchema.optional(),
});

// ==========================================
// GET HISTORICAL ORDERS
// ==========================================

router.get("/", async (req, res) => {

  const parsed = querySchema.safeParse(
    req.query
  );

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid order filters.",
    });
  }

  const {
    page,
    orderId,
    tableNumber,
    status,
    payment,
    from,
    to,
  } = parsed.data;

  if (from && to && from > to) {
    return res.status(400).json({
      success: false,
      message: "Start date must not be after end date.",
    });
  }

  const pageSize = 15;

  const where: Prisma.OrderWhereInput = {};

  // ========================================
  // APPLY SEARCH FILTERS
  // ========================================

  if (orderId !== undefined) {
    where.id = orderId;
  }

  if (tableNumber !== undefined) {
    where.session = {
      table: {
        number: tableNumber,
      },
    };
  }

  if (status) {
    where.status = status;
  }

  if (payment === "NONE") {
    where.payment = {
      is: null,
    };
  } else if (payment) {
    where.payment = {
      is: {
        status: payment,
      },
    };
  }

  // Date filters use Indian Standard Time.

  if (from || to) {

    const range: {
      gte?: Date;
      lt?: Date;
    } = {};

    if (from) {
      range.gte = new Date(
        `${from}T00:00:00+05:30`
      );
    }

    if (to) {
      const end = new Date(
        `${to}T00:00:00+05:30`
      );

      range.lt = new Date(
        end.getTime() + 86400000
      );
    }

    where.createdAt = range;
  }

  try {

    const [total, orders] =
      await prisma.$transaction([

        prisma.order.count({
          where,
        }),

        prisma.order.findMany({

          where,

          skip: (page - 1) * pageSize,

          take: pageSize,

          orderBy: [
            { createdAt: "desc" },
            { id: "desc" },
          ],

          select: {
            id: true,
            status: true,
            subtotal: true,
            discount: true,
            tax: true,
            total: true,
            note: true,
            createdAt: true,

            session: {
              select: {
                openedAt: true,
                closedAt: true,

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
                unitPrice: true,
                variant: true,
                addOns: true,
                total: true,
              },
            },

            payment: {
              select: {
                method: true,
                status: true,
                amount: true,
                reference: true,
                paidAt: true,
              },
            },
          },
        }),

      ], {
        isolationLevel: "RepeatableRead",
      });

    const formattedOrders = orders.map(
      ({ session, ...order }) => ({

        ...order,

        tableNumber: session.table.number,

        sessionStatus: session.closedAt
          ? "CLOSED"
          : "ACTIVE",

        sessionOpenedAt: session.openedAt,

        sessionClosedAt: session.closedAt,

        receiptAvailable:
          order.status === "PAID" &&
          order.payment?.status === "PAID" &&
          Boolean(order.payment.paidAt) &&
          order.payment.amount.equals(order.total),

      })
    );

    return res.json({
      success: true,

      orders: formattedOrders,

      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(
          1,
          Math.ceil(total / pageSize)
        ),
      },
    });

  } catch (error) {

    console.error(
      "Admin order history error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve order history.",
    });
  }
});

export default router;
