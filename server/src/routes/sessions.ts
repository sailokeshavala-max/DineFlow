
import { Router } from "express";
import { z } from "zod";
import { randomBytes, createHash } from "node:crypto";
import { prisma } from "../db.js";

import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

const numberSchema = z.coerce
  .number()
  .int()
  .positive()
  .max(2147483647);

function hashToken(token: string) {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

function isConflict(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2034"
  );
}

// ==========================================
// OPEN A TABLE SESSION
// POST /api/sessions/open/:number
// Admin and Waiter only
// ==========================================

router.post(
  "/open/:number",
  authenticate,
  authorize("ADMIN", "WAITER"),
  async (req, res) => {
    try {
      const validation = numberSchema.safeParse(
        req.params.number
      );

      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid table number.",
        });
      }

      const sessionToken =
        randomBytes(32).toString("base64url");

      const result = await prisma.$transaction(
        async (tx) => {
          const table = await tx.table.findUnique({
            where: {
              number: validation.data,
            },
          });

          if (!table || !table.isActive) {
            return { type: "NOT_FOUND" as const };
          }

          const existingSession =
            await tx.tableSession.findFirst({
              where: {
                tableId: table.id,
                closedAt: null,
              },
            });

          if (
            existingSession ||
            table.status !== "AVAILABLE"
          ) {
            return { type: "UNAVAILABLE" as const };
          }

          await tx.table.update({
            where: { id: table.id },
            data: { status: "OCCUPIED" },
          });

          const session =
            await tx.tableSession.create({
              data: {
                tableId: table.id,
                accessTokenHash:
                  hashToken(sessionToken),
              },
            });

          return {
            type: "SUCCESS" as const,
            table,
            session,
          };
        },
        {
          isolationLevel: "Serializable",
          timeout: 15000,
        }
      );

      if (result.type === "NOT_FOUND") {
        return res.status(404).json({
          success: false,
          message: "Table not found.",
        });
      }

      if (result.type === "UNAVAILABLE") {
        return res.status(409).json({
          success: false,
          message: "Table is already occupied or unavailable.",
        });
      }

      res.setHeader("Cache-Control", "no-store");

      return res.status(201).json({
        success: true,
        message: "Table session opened successfully",
        session: {
          id: result.session.id,
          tableNumber: result.table.number,
          openedAt: result.session.openedAt,
        },
        sessionToken,
      });

    } catch (error) {
      if (isConflict(error)) {
        return res.status(409).json({
          success: false,
          message: "Table status changed. Please try again.",
        });
      }

      console.error("Session creation failed");

      return res.status(500).json({
        success: false,
        message: "Unable to open table session.",
      });
    }
  }
);

// ==========================================
// VERIFY CUSTOMER TABLE SESSION
// POST /api/sessions/verify
// ==========================================

router.post("/verify", async (req, res) => {
  try {
    const validation = z.object({
      tableToken: z.string().uuid(),
      sessionToken: z.string().regex(
        /^[A-Za-z0-9_-]{43}$/
      ),
    }).safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid session information.",
      });
    }

    const { tableToken, sessionToken } =
      validation.data;

    const session =
      await prisma.tableSession.findFirst({
        where: {
          accessTokenHash: hashToken(sessionToken),
          closedAt: null,

          table: {
            token: tableToken,
            isActive: true,
            status: "OCCUPIED",
          },
        },

        select: {
          id: true,
          openedAt: true,

          table: {
            select: {
              number: true,
            },
          },
        },
      });

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Invalid or closed table session.",
      });
    }

    res.setHeader("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Table session verified successfully",
      session: {
        id: session.id,
        tableNumber: session.table.number,
        openedAt: session.openedAt,
      },
    });

  } catch {
    console.error("Session verification failed");

    return res.status(500).json({
      success: false,
      message: "Unable to verify table session.",
    });
  }
});

// ==========================================
// CLOSE AN EMPTY TABLE SESSION
// POST /api/sessions/close/:number
// Admin and Waiter only
// ==========================================

router.post(
  "/close/:number",
  authenticate,
  authorize("ADMIN", "WAITER"),
  async (req, res) => {
    try {
      const validation = numberSchema.safeParse(
        req.params.number
      );

      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid table number.",
        });
      }

      const result = await prisma.$transaction(
        async (tx) => {
          const session =
            await tx.tableSession.findFirst({
              where: {
                table: {
                  number: validation.data,
                },
                closedAt: null,
              },

              include: {
                _count: {
                  select: {
                    orders: true,
                    serviceRequests: true,
                  },
                },
              },
            });

          if (!session) {
            return "NOT_FOUND";
          }

          // Until billing is implemented, only
          // empty sessions may be closed.

          if (
            session._count.orders > 0 ||
            session._count.serviceRequests > 0
          ) {
            return "HAS_ACTIVITY";
          }

          await tx.tableSession.update({
            where: {
              id: session.id,
            },

            data: {
              closedAt: new Date(),
            },
          });

          await tx.table.update({
            where: {
              id: session.tableId,
            },

            data: {
              status: "AVAILABLE",
            },
          });

          return "SUCCESS";
        },
        {
          isolationLevel: "Serializable",
          timeout: 15000,
        }
      );

      if (result === "NOT_FOUND") {
        return res.status(404).json({
          success: false,
          message: "No active session found.",
        });
      }

      if (result === "HAS_ACTIVITY") {
        return res.status(409).json({
          success: false,
          message: "This session has existing activity.",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Table session closed successfully",
      });

    } catch (error) {
      if (isConflict(error)) {
        return res.status(409).json({
          success: false,
          message: "Session changed. Please try again.",
        });
      }

      console.error("Session closing failed");

      return res.status(500).json({
        success: false,
        message: "Unable to close table session.",
      });
    }
  }
);

export default router;
