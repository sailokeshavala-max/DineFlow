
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

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const menuItemSchema = z.object({
  name: z.string().trim().min(2).max(100),

  categoryId: z.number()
    .int()
    .positive()
    .max(2147483647),

  description: z.string()
    .trim()
    .max(500),

  price: z.string()
    .trim()
    .regex(/^\d{1,8}(\.\d{1,2})?$/),

  isVeg: z.boolean(),

  isAvailable: z.boolean(),

  isBestseller: z.boolean(),
});

const availabilitySchema = z.object({
  isAvailable: z.boolean(),
});

function validId(id: number) {
  return (
    Number.isInteger(id) &&
    id > 0 &&
    id <= 2147483647
  );
}

function handleError(
  error: unknown,
  res: Response
) {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error
      ? error.code
      : null;

  if (code === "P2002") {
    return res.status(409).json({
      success: false,
      message: "This category or food item already exists.",
    });
  }

  if (code === "P2025") {
    return res.status(404).json({
      success: false,
      message: "Requested record was not found.",
    });
  }

  if (code === "P2003") {
    return res.status(400).json({
      success: false,
      message: "Selected category does not exist.",
    });
  }

  console.error(
    "Admin menu error:",
    error instanceof Error
      ? error.name
      : "Unknown error"
  );

  return res.status(500).json({
    success: false,
    message: "Unable to manage restaurant menu.",
  });
}

// ==========================================
// GET ALL CATEGORIES AND MENU ITEMS
// ==========================================

router.get("/", async (_req, res) => {
  try {
    const [categories, items] = await Promise.all([
      prisma.category.findMany({
        orderBy: [
          { sortOrder: "asc" },
          { name: "asc" },
        ],
      }),

      prisma.menuItem.findMany({
        orderBy: [
          { categoryId: "asc" },
          { name: "asc" },
        ],

        select: {
          id: true,
          categoryId: true,
          name: true,
          description: true,
          price: true,
          isVeg: true,
          isAvailable: true,
          isBestseller: true,

          category: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      }),
    ]);

    return res.json({
      success: true,
      categories,
      items,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// CREATE CATEGORY
// ==========================================

router.post("/categories", async (req, res) => {
  const parsed = categorySchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Enter a valid category name.",
    });
  }

  try {
    const category = await prisma.category.create({
      data: {
        name: parsed.data.name,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Category created successfully.",
      category,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// UPDATE CATEGORY
// ==========================================

router.put("/categories/:id", async (req, res) => {
  const id = Number(req.params.id);

  const parsed = categorySchema.safeParse(req.body);

  if (!validId(id) || !parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid category information.",
    });
  }

  try {
    const category = await prisma.category.update({
      where: { id },

      data: {
        name: parsed.data.name,
      },
    });

    return res.json({
      success: true,
      message: "Category updated successfully.",
      category,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// CREATE FOOD ITEM
// ==========================================

router.post("/items", async (req, res) => {
  const parsed = menuItemSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Enter valid food details and price.",
    });
  }

  try {
    const item = await prisma.menuItem.create({
      data: {
        ...parsed.data,

        description:
          parsed.data.description || null,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Food item added successfully.",
      item,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// UPDATE FOOD ITEM
// ==========================================

router.put("/items/:id", async (req, res) => {
  const id = Number(req.params.id);

  const parsed = menuItemSchema.safeParse(req.body);

  if (!validId(id) || !parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid food item information.",
    });
  }

  try {
    const item = await prisma.menuItem.update({
      where: { id },

      data: {
        ...parsed.data,

        description:
          parsed.data.description || null,
      },
    });

    return res.json({
      success: true,
      message: "Food item updated successfully.",
      item,
    });

  } catch (error) {
    return handleError(error, res);
  }
});

// ==========================================
// CHANGE FOOD AVAILABILITY
// ==========================================

router.patch(
  "/items/:id/availability",
  async (req, res) => {
    const id = Number(req.params.id);

    const parsed =
      availabilitySchema.safeParse(req.body);

    if (!validId(id) || !parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid availability information.",
      });
    }

    try {
      const item = await prisma.menuItem.update({
        where: { id },

        data: {
          isAvailable: parsed.data.isAvailable,
        },
      });

      return res.json({
        success: true,

        message: item.isAvailable
          ? "Food item is now available."
          : "Food item is now unavailable.",

        item,
      });

    } catch (error) {
      return handleError(error, res);
    }
  }
);

export default router;
