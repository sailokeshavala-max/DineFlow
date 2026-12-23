
import { Router } from "express";
import { prisma } from "../db.js";

import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

// Only administrators can access this API

router.use(
  authenticate,
  authorize("ADMIN")
);

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// ADMIN DASHBOARD OVERVIEW
// ==========================================

router.get("/overview", async (_req, res) => {
  try {

    const [
      tables,
      totalOrders,
      activeStaff,
      menuItems,
      availableMenuItems,
      payments,
      simulatedPayments,
      recentOrders,
    ] = await Promise.all([

      prisma.table.findMany({
        where: {
          isActive: true,
        },
        select: {
          status: true,
        },
      }),

      prisma.order.count(),

      prisma.user.count({
        where: {
          isActive: true,
        },
      }),

      prisma.menuItem.count(),

      prisma.menuItem.count({
        where: {
          isAvailable: true,
        },
      }),

      prisma.payment.aggregate({
        where: {
          status: "PAID",
          order: {
            status: "PAID",
          },
        },
        _sum: {
          amount: true,
        },
      }),

      prisma.payment.aggregate({
        where: {
          status: "PAID",
          method: "UPI_SIM",
          order: {
            status: "PAID",
          },
        },
        _sum: {
          amount: true,
        },
      }),

      prisma.order.findMany({
        take: 10,

        orderBy: {
          createdAt: "desc",
        },

        select: {
          id: true,
          status: true,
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
        },
      }),

    ]);

    const statistics = {

      totalTables: tables.length,

      availableTables: tables.filter(
        (table) => table.status === "AVAILABLE"
      ).length,

      occupiedTables: tables.filter(
        (table) => table.status === "OCCUPIED"
      ).length,

      cleaningTables: tables.filter(
        (table) => table.status === "CLEANING"
      ).length,

      totalOrders,

      activeStaff,

      menuItems,

      availableMenuItems,

      totalPayments:
        payments._sum.amount?.toString() ?? "0",

      simulatedPayments:
        simulatedPayments._sum.amount?.toString() ?? "0",

    };

    const orders = recentOrders.map(
      ({ session, ...order }) => ({
        ...order,

        tableNumber: session.table.number,
      })
    );

    return res.json({
      success: true,
      statistics,
      recentOrders: orders,
    });

  } catch (error) {

    console.error(
      "Admin overview error:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to load admin dashboard.",
    });

  }
});

export default router;
