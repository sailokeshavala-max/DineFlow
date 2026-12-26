
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import {
  authenticate,
  authorize,
} from "../middleware/auth.js";

const router = Router();

router.use(authenticate, authorize("ADMIN"));

const priceSchema = z.string()
  .regex(/^\d{1,8}(\.\d{1,2})?$/);

const optionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  price: priceSchema,
});

const schema = z.object({
  imageUrl: z.string().trim().max(2000)
    .refine((value) => {
      if (!value) return true;

      try {
        const url = new URL(value);

        return url.protocol === "https:" &&
          !url.username &&
          !url.password;
      } catch {
        return false;
      }
    }),

  variants: z.array(optionSchema).max(30),
  addOns: z.array(optionSchema).max(30),
}).strict();

const selection = {
  id: true,
  name: true,
  imageUrl: true,
  price: true,
  category: {
    select: { name: true },
  },
  variants: {
    orderBy: { id: "asc" as const },
  },
  addOns: {
    orderBy: { id: "asc" as const },
  },
} as const;

// GET ALL MENU ITEMS AND OPTIONS

router.get("/", async (_req, res) => {
  try {

    const items = await prisma.menuItem.findMany({
      orderBy: { name: "asc" },
      select: selection,
    });

    res.setHeader("Cache-Control", "no-store");

    return res.json({
      success: true,
      items,
    });

  } catch {
    return res.status(500).json({
      success: false,
      message: "Unable to load menu options.",
    });
  }
});

// UPDATE FOOD IMAGE, VARIANTS AND ADD-ONS

router.put("/:id", async (req, res) => {

  const id = Number(req.params.id);
  const parsed = schema.safeParse(req.body);

  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !parsed.success
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid menu options or image URL.",
    });
  }

  const { imageUrl, variants, addOns } =
    parsed.data;

  function uniqueNames(
    options: { name: string }[]
  ) {
    return new Set(
      options.map((option) =>
        option.name.toLowerCase()
      )
    ).size === options.length;
  }

  if (
    !uniqueNames(variants) ||
    !uniqueNames(addOns)
  ) {
    return res.status(400).json({
      success: false,
      message: "Duplicate option names are not allowed.",
    });
  }

  try {

    const item = await prisma.$transaction(
      async (tx) => {

        const existing = await tx.menuItem.findUnique({
          where: { id },
        });

        if (!existing) return null;

        await tx.menuItem.update({
          where: { id },
          data: {
            imageUrl: imageUrl || null,
          },
        });

        // Remove deleted variants.

        await tx.variant.deleteMany({
          where: {
            menuItemId: id,
            ...(variants.length > 0
              ? {
                  name: {
                    notIn: variants.map(v => v.name),
                  },
                }
              : {}),
          },
        });

        // Create or update variants.

        for (const variant of variants) {
          await tx.variant.upsert({
            where: {
              menuItemId_name: {
                menuItemId: id,
                name: variant.name,
              },
            },

            update: {
              extraPrice: variant.price,
            },

            create: {
              menuItemId: id,
              name: variant.name,
              extraPrice: variant.price,
            },
          });
        }

        // Remove deleted add-ons.

        await tx.addOn.deleteMany({
          where: {
            menuItemId: id,
            ...(addOns.length > 0
              ? {
                  name: {
                    notIn: addOns.map(a => a.name),
                  },
                }
              : {}),
          },
        });

        // Create or update add-ons.

        for (const addOn of addOns) {
          await tx.addOn.upsert({
            where: {
              menuItemId_name: {
                menuItemId: id,
                name: addOn.name,
              },
            },

            update: {
              price: addOn.price,
            },

            create: {
              menuItemId: id,
              name: addOn.name,
              price: addOn.price,
            },
          });
        }

        return tx.menuItem.findUnique({
          where: { id },
          select: selection,
        });

      },

      {
        isolationLevel: "Serializable",
      }
    );

    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Food item not found.",
      });
    }

    return res.json({
      success: true,
      message: "Menu options saved successfully.",
      item,
    });

  } catch (error) {

    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "P2034"
    ) {
      return res.status(409).json({
        success: false,
        message: "Concurrent update. Reload before retrying.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to update menu options.",
    });
  }
});

export default router;
