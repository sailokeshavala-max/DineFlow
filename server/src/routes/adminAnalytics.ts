
import { Router } from "express";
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

const DAY = 86400000;
const IST_OFFSET = 19800000;

// ==========================================
// DATE AND MONEY HELPERS
// ==========================================

function validDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

const dateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(validDate);

const querySchema = z.object({
  from: dateSchema,
  to: dateSchema,
});

function istDate(date: Date) {
  return new Date(
    date.getTime() + IST_OFFSET
  ).toISOString().slice(0, 10);
}

// Perform money calculations using integer paise

function toPaise(value: {
  toFixed: (digits: number) => string;
}) {
  return BigInt(value.toFixed(2).replace(".", ""));
}

function money(value: bigint) {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;

  return (
    sign +
    String(absolute / 100n) +
    "." +
    String(absolute % 100n).padStart(2, "0")
  );
}

// ==========================================
// SALES ANALYTICS
// GET /api/admin-analytics
// ==========================================

router.get("/", async (req, res) => {

  const parsed = querySchema.safeParse(req.query);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Enter valid start and end dates.",
    });
  }

  const { from, to } = parsed.data;

  const start = new Date(
    `${from}T00:00:00+05:30`
  );

  const end = new Date(
    new Date(
      `${to}T00:00:00+05:30`
    ).getTime() + DAY
  );

  const dayCount =
    (end.getTime() - start.getTime()) / DAY;

  if (dayCount < 1 || dayCount > 92) {
    return res.status(400).json({
      success: false,
      message:
        "Select a valid date range of up to 92 days.",
    });
  }

  try {

    const paymentFilter = {
      status: "PAID" as const,

      paidAt: {
        gte: start,
        lt: end,
      },
    };

    // Read payments and bestselling items
    // from a consistent database snapshot.

    const [payments, bestsellers] =
      await prisma.$transaction([

        prisma.payment.findMany({
          where: {
            ...paymentFilter,

            order: {
              status: "PAID",
            },
          },

          select: {
            amount: true,
            method: true,
            paidAt: true,
          },
        }),

        prisma.orderItem.groupBy({
          by: ["menuItemId", "name"],

          where: {
            order: {
              status: "PAID",

              payment: {
                is: paymentFilter,
              },
            },
          },

          _sum: {
            quantity: true,
            total: true,
          },

          orderBy: [
            {
              _sum: {
                quantity: "desc",
              },
            },
            {
              menuItemId: "asc",
            },
            {
              name: "asc",
            },
          ],

          take: 10,
        }),

      ], {
        isolationLevel: "RepeatableRead",
      });

    // ======================================
    // INITIALIZE DAILY REPORT
    // ======================================

    const daily = new Map<
      string,
      {
        date: string;
        orders: number;
        cash: bigint;
        upi: bigint;
        total: bigint;
      }
    >();

    for (let i = 0; i < dayCount; i++) {

      const date = istDate(
        new Date(start.getTime() + i * DAY)
      );

      daily.set(date, {
        date,
        orders: 0,
        cash: 0n,
        upi: 0n,
        total: 0n,
      });
    }

    let cashTotal = 0n;
    let upiTotal = 0n;
    let totalSales = 0n;
    let paidOrders = 0;

    // ======================================
    // CALCULATE PAYMENT TOTALS
    // ======================================

    for (const payment of payments) {

      if (!payment.paidAt) continue;

      const date = istDate(payment.paidAt);
      const row = daily.get(date);

      if (!row) continue;

      const amount = toPaise(payment.amount);

      if (payment.method === "CASH") {
        cashTotal += amount;
        row.cash += amount;
      }

      if (payment.method === "UPI_SIM") {
        upiTotal += amount;
        row.upi += amount;
      }

      totalSales += amount;
      paidOrders += 1;

      row.total += amount;
      row.orders += 1;
    }

    const averageOrderValue =
      paidOrders > 0
        ? (
            totalSales + BigInt(paidOrders) / 2n
          ) / BigInt(paidOrders)
        : 0n;

    // ======================================
    // FORMAT API RESPONSE
    // ======================================

    return res.json({
      success: true,

      range: {
        from,
        to,
        timezone: "Asia/Kolkata",
      },

      statistics: {
        recordedSales: money(totalSales),
        paidOrders,
        averageOrderValue: money(averageOrderValue),
        cashSales: money(cashTotal),
        simulatedUPI: money(upiTotal),
      },

      daily: Array.from(daily.values()).map(
        (row) => ({
          date: row.date,
          orders: row.orders,
          cash: money(row.cash),
          upi: money(row.upi),
          total: money(row.total),
        })
      ),

      bestsellers: bestsellers.map(
        (item) => ({
          menuItemId: item.menuItemId,
          name: item.name,
          quantity: item._sum.quantity ?? 0,

          total: item._sum.total
            ? money(toPaise(item._sum.total))
            : "0.00",
        })
      ),
    });

  } catch (error) {

    console.error(
      "Analytics error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve sales analytics.",
    });

  }
});

export default router;
