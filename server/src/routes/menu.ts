
import { Router } from "express";
import { prisma } from "../db.js";

const router = Router();

// ==========================================
// GET ALL AVAILABLE FOOD ITEMS
// GET /api/menu
// ==========================================

router.get("/", async (_req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: {
        menuItems: {
          some: {
            isAvailable: true,
          },
        },
      },

      orderBy: {
        sortOrder: "asc",
      },

      select: {
        id: true,
        name: true,
        sortOrder: true,

        menuItems: {
          where: {
            isAvailable: true,
          },

          orderBy: [
            { isBestseller: "desc" },
            { name: "asc" },
          ],

          select: {
            id: true,
            name: true,
            description: true,
            price: true,
            imageUrl: true,
            isVeg: true,
            isAvailable: true,
            isBestseller: true,

            variants: {
              select: {
                id: true,
                name: true,
                extraPrice: true,
              },
            },

            addOns: {
              select: {
                id: true,
                name: true,
                price: true,
              },
            },
          },
        },
      },
    });

    const totalItems = categories.reduce(
      (total, category) =>
        total + category.menuItems.length,
      0
    );

    return res.status(200).json({
      success: true,
      message: "Menu fetched successfully",
      totalCategories: categories.length,
      totalItems,
      categories,
    });

  } catch (error) {
    console.error("Failed to fetch restaurant menu");

    return res.status(500).json({
      success: false,
      message: "Unable to load restaurant menu.",
    });
  }
});

export default router;
