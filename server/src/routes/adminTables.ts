
import { Router } from "express";
import type { Response } from "express";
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

// ==========================================
// VALIDATION
// ==========================================

const createSchema = z.object({
  number: z.number().int().min(1).max(9999),
  capacity: z.number().int().min(1).max(100),
});

const updateSchema = z.object({
  capacity: z.number().int().min(1).max(100).optional(),

  isActive: z.boolean().optional(),

  status: z.enum([
    "AVAILABLE",
    "CLEANING",
  ]).optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  "No changes supplied."
);

const tableSelection = {
  id: true,
  number: true,
  capacity: true,
  status: true,
  isActive: true,
  token: true,
  createdAt: true,

  sessions: {
    where: {
      closedAt: null,
    },

    select: {
      id: true,
    },

    take: 2,
  },
} as const;

// ==========================================
// ERROR HANDLING
// ==========================================

class TableError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function handleError(
  error: unknown,
  res: Response
) {

  if (error instanceof TableError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
    });
  }

  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error
      ? error.code
      : null;

  if (code === "P2002") {
    return res.status(409).json({
      success: false,
      message: "This table number already exists.",
    });
  }

  if (code === "P2034") {
    return res.status(409).json({
      success: false,
      message: "Table changed. Refresh and retry.",
    });
  }

  console.error(
    "Admin tables error:",
    error instanceof Error
      ? error.name
      : "Unknown error"
  );

  return res.status(500).json({
    success: false,
    message: "Unable to manage restaurant tables.",
  });
}

// ==========================================
// GET ALL RESTAURANT TABLES
// ==========================================

router.get("/", async (_req, res) => {
  try {

    const tables = await prisma.table.findMany({
      orderBy: {
        number: "asc",
      },

      select: tableSelection,
    });

    const active = tables.filter(
      (table) => table.isActive
    );

    return res.json({
      success: true,

      statistics: {
        total: tables.length,

        active: active.length,

        available: active.filter(
          (table) => table.status === "AVAILABLE"
        ).length,

        occupied: active.filter(
          (table) => table.status === "OCCUPIED"
        ).length,

        cleaning: active.filter(
          (table) => table.status === "CLEANING"
        ).length,

        capacity: active.reduce(
          (total, table) =>
            total + table.capacity,
          0
        ),
      },

      tables,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// CREATE NEW RESTAURANT TABLE
// ==========================================

router.post("/", async (req, res) => {

  const parsed = createSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Enter a valid table number and seating capacity.",
    });
  }

  try {

    const table = await prisma.table.create({
      data: {
        number: parsed.data.number,
        capacity: parsed.data.capacity,
        status: "AVAILABLE",
        isActive: true,
      },

      select: tableSelection,
    });

    return res.status(201).json({
      success: true,
      message: "Restaurant table created successfully.",
      table,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// UPDATE TABLE INFORMATION
// ==========================================

router.patch("/:id", async (req, res) => {

  const id = Number(req.params.id);

  const parsed = updateSchema.safeParse(req.body);

  if (
    !Number.isInteger(id) ||
    id <= 0 ||
    id > 2147483647 ||
    !parsed.success
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid table information.",
    });
  }

  const changes = parsed.data;

  try {

    const table = await prisma.$transaction(
      async (tx) => {

        const existing = await tx.table.findUnique({
          where: { id },
          select: tableSelection,
        });

        if (!existing) {
          throw new TableError(
            404,
            "Table not found."
          );
        }

        // Protect active dining sessions

        if (
          existing.status === "OCCUPIED" ||
          existing.sessions.length > 0
        ) {
          throw new TableError(
            409,
            "Finish the active dining session before modifying this table."
          );
        }

        const nextActive =
          changes.isActive ?? existing.isActive;

        const nextStatus =
          changes.status ?? existing.status;

        if (
          !nextActive &&
          nextStatus !== "AVAILABLE"
        ) {
          throw new TableError(
            409,
            "Only available tables can be deactivated."
          );
        }

        return tx.table.update({
          where: { id },

          data: {
            capacity:
              changes.capacity ??
              existing.capacity,

            isActive: nextActive,

            status: nextStatus,
          },

          select: tableSelection,
        });

      },

      {
        isolationLevel: "Serializable",
      }
    );

    return res.json({
      success: true,
      message: "Table updated successfully.",
      table,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

export default router;
