
import { Router } from "express";
import { prisma } from "../db.js";
import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

router.use(
  authenticate,
  authorize("ADMIN", "WAITER")
);

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// SESSION ERROR HANDLING
// ==========================================

class SessionError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ==========================================
// COMPLETE DINING SESSION
// ==========================================

router.post(
  "/:number/:sessionId/close",
  async (req, res) => {

    const number = Number(req.params.number);
    const sessionId = Number(req.params.sessionId);

    if (
      ![number, sessionId].every(
        (n) =>
          Number.isInteger(n) &&
          n > 0 &&
          n <= 2147483647
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid table or session ID.",
      });
    }

    try {

      const result = await prisma.$transaction(
        async (tx) => {

          // Find the restaurant table

          const table = await tx.table.findUnique({
            where: { number },

            select: {
              id: true,
              number: true,
              status: true,
              isActive: true,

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

          if (!table || !table.isActive) {
            throw new SessionError(
              404,
              "Table unavailable."
            );
          }

          if (
            table.status !== "OCCUPIED" ||
            table.sessions.length !== 1 ||
            table.sessions[0].id !== sessionId
          ) {
            throw new SessionError(
              409,
              "Dining session changed. Refresh the table before retrying."
            );
          }

          // ==================================
          // VERIFY ALL ORDER PAYMENTS
          // ==================================

          const orders = await tx.order.findMany({
            where: {
              sessionId,
            },

            select: {
              id: true,
              status: true,
              total: true,

              payment: {
                select: {
                  status: true,
                  amount: true,
                  paidAt: true,
                },
              },
            },
          });

          const unpaid = orders.filter(
            (order) =>
              order.status !== "PAID" ||
              order.payment?.status !== "PAID" ||
              !order.payment.paidAt ||
              !order.payment.amount.equals(
                order.total
              )
          );

          if (unpaid.length > 0) {
            throw new SessionError(
              409,
              `Cannot release table: ${unpaid.length} order(s) are not fully paid.`
            );
          }

          // ==================================
          // VERIFY SERVICE REQUESTS
          // ==================================

          const activeRequests =
            await tx.serviceRequest.count({
              where: {
                sessionId,

                status: {
                  not: "RESOLVED",
                },
              },
            });

          if (activeRequests > 0) {
            throw new SessionError(
              409,
              `Resolve ${activeRequests} active service request(s) before closing this session.`
            );
          }

          // ==================================
          // CLOSE DINING SESSION
          // ==================================

          const closedAt = new Date();

          const closed =
            await tx.tableSession.updateMany({
              where: {
                id: sessionId,
                tableId: table.id,
                closedAt: null,
              },

              data: {
                closedAt,
              },
            });

          if (closed.count !== 1) {
            throw new SessionError(
              409,
              "Session changed. Refresh and retry."
            );
          }

          // ==================================
          // RELEASE RESTAURANT TABLE
          // ==================================

          const released =
            await tx.table.updateMany({
              where: {
                id: table.id,
                status: "OCCUPIED",
                isActive: true,
              },

              data: {
                status: "AVAILABLE",
              },
            });

          if (released.count !== 1) {
            throw new SessionError(
              409,
              "Table changed. Refresh and retry."
            );
          }

          return {
            sessionId,
            tableNumber: table.number,
            closedAt,
            status: "AVAILABLE" as const,
            paidOrders: orders.length,
          };

        },

        {
          isolationLevel: "Serializable",
          maxWait: 5000,
          timeout: 15000,
        }
      );

      return res.json({
        success: true,

        message:
          "Dining session closed and table released.",

        ...result,
      });

    } catch (error) {

      if (error instanceof SessionError) {
        return res.status(error.status).json({
          success: false,
          message: error.message,
        });
      }

      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2034"
      ) {
        return res.status(409).json({
          success: false,

          message:
            "Concurrent change detected. Refresh and retry.",
        });
      }

      console.error(
        "Session completion failed:",
        error instanceof Error
          ? error.name
          : "Unknown error"
      );

      return res.status(500).json({
        success: false,

        message:
          "Unable to close the dining session.",
      });
    }
  }
);

export default router;
