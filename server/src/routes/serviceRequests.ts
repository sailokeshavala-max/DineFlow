import {
  notifyServiceRequestsChanged,
} from "../realtime.js";
import { Router } from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { prisma } from "../db.js";
import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// ==========================================
// CUSTOMER REQUEST VALIDATION
// ==========================================

const requestSchema = z.object({
  tableToken: z.string().uuid(),

  sessionToken: z.string().regex(
    /^[A-Za-z0-9_-]{43}$/
  ),

  type: z.enum([
    "WAITER",
    "WATER",
    "BILL",
  ]),
});

const requestLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 30,

  message: {
    success: false,
    message: "Too many requests. Please try again later.",
  },
});

// ==========================================
// CUSTOMER CREATES SERVICE REQUEST
// POST /api/service-requests
// ==========================================

router.post("/", requestLimiter, async (req, res) => {
  try {
    const validation =
      requestSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid service request.",
      });
    }

    const {
      tableToken,
      sessionToken,
      type,
    } = validation.data;

    const tokenHash = createHash("sha256")
      .update(sessionToken)
      .digest("hex");

    const result = await prisma.$transaction(
      async (tx) => {

        const session =
          await tx.tableSession.findFirst({
            where: {
              accessTokenHash: tokenHash,
              closedAt: null,

              table: {
                token: tableToken,
                isActive: true,
                status: "OCCUPIED",
              },
            },

            select: {
              id: true,

              table: {
                select: {
                  number: true,
                },
              },
            },
          });

        if (!session) {
          return null;
        }

        // Prevent repeated active requests

        const existing =
          await tx.serviceRequest.findFirst({
            where: {
              sessionId: session.id,
              type,

              status: {
                in: ["PENDING", "IN_PROGRESS"],
              },
            },

            select: {
              id: true,
              type: true,
              status: true,
              createdAt: true,
              resolvedAt: true,
            },
          });

        if (existing) {
          return {
            duplicate: true,

            request: {
              ...existing,
              tableNumber: session.table.number,
            },
          };
        }

        const request =
          await tx.serviceRequest.create({
            data: {
              sessionId: session.id,
              type,
              status: "PENDING",
            },

            select: {
              id: true,
              type: true,
              status: true,
              createdAt: true,
              resolvedAt: true,
            },
          });

        return {
          duplicate: false,

          request: {
            ...request,
            tableNumber: session.table.number,
          },
        };
      },

      {
        isolationLevel: "Serializable",
      }
    );

    if (!result) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired dining session.",
      });
    }

    if (!result.duplicate) {
  notifyServiceRequestsChanged();
}
    return res.status(
      result.duplicate ? 200 : 201
    ).json({
      success: true,

      message: result.duplicate
        ? "Your request is already active."
        : "Service request submitted successfully.",

      duplicate: result.duplicate,
      request: result.request,
    });

  } catch (error) {

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2034"
    ) {
      return res.status(409).json({
        success: false,
        message: "Request conflict. Please retry.",
      });
    }

    console.error(
      "Service request creation failed:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to submit service request.",
    });
  }
});

// ==========================================
// STAFF AUTHORIZATION
// ==========================================

router.use(
  authenticate,
  authorize("ADMIN", "WAITER")
);

// ==========================================
// GET ACTIVE SERVICE REQUESTS
// GET /api/service-requests
// ==========================================

router.get("/", async (_req, res) => {
  try {

    const requests =
      await prisma.serviceRequest.findMany({
        where: {
          status: {
            in: ["PENDING", "IN_PROGRESS"],
          },

          session: {
            closedAt: null,
          },
        },

        orderBy: {
          createdAt: "asc",
        },

        select: {
          id: true,
          type: true,
          status: true,
          createdAt: true,
          resolvedAt: true,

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
      });

    const formattedRequests =
      requests.map(({ session, ...request }) => ({
        ...request,
        tableNumber: session.table.number,
      }));

    return res.json({
      success: true,

      statistics: {
        total: requests.length,

        pending: requests.filter(
          (request) =>
            request.status === "PENDING"
        ).length,

        inProgress: requests.filter(
          (request) =>
            request.status === "IN_PROGRESS"
        ).length,
      },

      requests: formattedRequests,
    });

  } catch (error) {
    console.error(
      "Service request retrieval failed:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve service requests.",
    });
  }
});

// ==========================================
// UPDATE SERVICE REQUEST STATUS
// ==========================================

const updateSchema = z.object({
  status: z.enum([
    "IN_PROGRESS",
    "RESOLVED",
  ]),
});

// PATCH /api/service-requests/:id/status

router.patch("/:id/status", async (req, res) => {
  try {

    const requestId = Number(req.params.id);

    if (
      !Number.isInteger(requestId) ||
      requestId <= 0 ||
      requestId > 2147483647
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid request ID.",
      });
    }

    const validation =
      updateSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid request status.",
      });
    }

    const { status } = validation.data;

    const previousStatus =
      status === "IN_PROGRESS"
        ? "PENDING"
        : "IN_PROGRESS";

    const result = await prisma.$transaction(
      async (tx) => {

        const updated =
          await tx.serviceRequest.updateMany({
            where: {
              id: requestId,
              status: previousStatus,

              session: {
                closedAt: null,
              },
            },

            data: {
              status,

              resolvedAt:
                status === "RESOLVED"
                  ? new Date()
                  : null,
            },
          });

        if (updated.count !== 1) {
          return null;
        }

        const request =
          await tx.serviceRequest.findUniqueOrThrow({
            where: {
              id: requestId,
            },

            select: {
              id: true,
              type: true,
              status: true,
              createdAt: true,
              resolvedAt: true,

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
          });

        const {
          session,
          ...requestDetails
        } = request;

        return {
          ...requestDetails,
          tableNumber: session.table.number,
        };
      }
    );

    if (!result) {
      return res.status(409).json({
        success: false,

        message:
          "Request unavailable or invalid status transition.",
      });
    }

    notifyServiceRequestsChanged();
    return res.json({
      success: true,

      message:
        status === "RESOLVED"
          ? "Service request resolved."
          : "Service request accepted.",

      request: result,
    });

  } catch (error) {
    console.error(
      "Service request update failed:",
      error instanceof Error
        ? error.name
        : "Unknown error"
    );

    return res.status(500).json({
      success: false,
      message: "Unable to update service request.",
    });
  }
});

export default router;
