import { notifyNewOrder } from "../realtime.js";
import { Router } from "express";
import { z } from "zod";
import { createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { prisma } from "../db.js";

const router = Router();
// Notify the kitchen after a new order is saved

router.post("/", (_req, res, next) => {
  res.once("finish", () => {
    if (res.statusCode === 201) {
      notifyNewOrder();
    }
  });

  next();
});

// ==========================================
// ORDER VALIDATION SCHEMA
// ==========================================

const idSchema = z.number()
  .int()
  .positive()
  .max(2147483647);

const orderSchema = z.object({

  tableToken: z.string().uuid(),

  sessionToken: z.string().regex(
    /^[A-Za-z0-9_-]{43}$/
  ),

  requestToken: z.string().regex(
    /^[a-f0-9]{64}$/
  ),

  note: z.string()
    .trim()
    .max(500)
    .optional(),

  // Validate customer's displayed price

  expectedTotalPaise: z.number()
    .int()
    .min(0)
    .max(9999999999)
    .optional(),

  items: z.array(

    z.object({

      menuItemId: idSchema,

      quantity: z.number()
        .int()
        .min(1)
        .max(99),

      variantId: idSchema
        .nullable()
        .optional(),

      addOnIds: z.array(idSchema)
        .max(20)
        .default([]),

      instructions: z.string()
        .trim()
        .max(200)
        .optional(),

    })

  ).min(1).max(50),

});

// ==========================================
// RATE LIMITING
// ==========================================

const orderLimiter = rateLimit({

  windowMs: 5 * 60 * 1000,

  limit: 30,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many order requests. Try again later.",
  },

});

// ==========================================
// CUSTOM ERROR HANDLING
// ==========================================

class CheckoutError extends Error {

  constructor(
    public status: number,
    message: string
  ) {

    super(message);

  }
}

// ==========================================
// TOKEN SECURITY
// ==========================================

function hashToken(token: string) {

  return createHash("sha256")
    .update(token)
    .digest("hex");

}

// ==========================================
// PRICE CALCULATION HELPERS
// ==========================================

const MAX_MONEY = 9999999999;

function toPaise(value: string | number) {

  const text = String(value);

  const match =
    /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);

  if (!match) {
    throw new Error("Invalid database price.");
  }

  const amount =

    Number(match[1]) * 100 +

    Number(
      (match[2] ?? "").padEnd(2, "0")
    );

  if (
    !Number.isSafeInteger(amount) ||
    amount > MAX_MONEY
  ) {

    throw new Error(
      "Price exceeds supported range."
    );

  }

  return amount;
}

function money(paise: number) {

  if (
    !Number.isSafeInteger(paise) ||
    paise < 0 ||
    paise > MAX_MONEY
  ) {

    throw new CheckoutError(
      400,
      "Order amount exceeds the supported limit."
    );

  }

  return (

    `${Math.floor(paise / 100)}.` +

    String(paise % 100).padStart(2, "0")

  );

}

// ==========================================
// ORDER RESPONSE FIELDS
// ==========================================

const orderSelection = {

  id: true,

  status: true,

  subtotal: true,

  gstPercent: true,

  tax: true,

  discount: true,

  total: true,

  createdAt: true,

  items: {

    select: {

      id: true,

      menuItemId: true,

      name: true,

      quantity: true,

      variant: true,

      addOns: true,

      unitPrice: true,

      total: true,

    },

  },

} as const;

// ==========================================
// PLACE CUSTOMER ORDER
// POST /api/orders
// ==========================================

router.post(
  "/",
  orderLimiter,
  async (req, res) => {

    res.setHeader(
      "Cache-Control",
      "no-store"
    );

    try {

      // ====================================
      // VALIDATE REQUEST
      // ====================================

      const validation =
        orderSchema.safeParse(req.body);

      if (!validation.success) {

        return res.status(400).json({

          success: false,

          message:
            "Invalid order information.",

        });

      }

      const {

        tableToken,

        sessionToken,

        requestToken,

        items,

        note,

        expectedTotalPaise,

      } = validation.data;

      const trackingTokenHash =
        hashToken(requestToken);

      // ====================================
      // START DATABASE TRANSACTION
      // ====================================

      const result =
        await prisma.$transaction(

          async (tx) => {

            // ==============================
            // VERIFY ACTIVE TABLE SESSION
            // ==============================

            const session =
              await tx.tableSession.findFirst({

                where: {

                  accessTokenHash:
                    hashToken(sessionToken),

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

              throw new CheckoutError(

                401,

                "Invalid or closed table session."

              );

            }

            // ==============================
            // DUPLICATE ORDER PROTECTION
            // ==============================

            const existingOrder =
              await tx.order.findUnique({

                where: {
                  trackingTokenHash,
                },

                select: {
                  ...orderSelection,
                  sessionId: true,
                },

              });

            if (existingOrder) {

              const {
                sessionId: existingSessionId,
                ...order
              } = existingOrder;

              if (
                existingSessionId !== session.id
              ) {

                throw new CheckoutError(

                  409,

                  "Checkout token is already in use."

                );

              }

              return {

                duplicate: true,

                tableNumber:
                  session.table.number,

                order,

              };

            }

            // ==============================
            // FETCH MENU ITEMS FROM DATABASE
            // ==============================

            const menuItems =
              await tx.menuItem.findMany({

                where: {

                  id: {

                    in: [

                      ...new Set(

                        items.map(
                          (item) =>
                            item.menuItemId
                        )

                      ),

                    ],

                  },

                },

                include: {

                  variants: true,

                  addOns: true,

                },

              });

            const menuMap = new Map(

              menuItems.map(
                (item) => [item.id, item]
              )

            );

            let subtotalPaise = 0;

            // ==============================
            // VALIDATE SELECTED FOOD ITEMS
            // ==============================

            const orderItems = items.map(
              (requested) => {

                const food =
                  menuMap.get(
                    requested.menuItemId
                  );

                if (
                  !food ||
                  !food.isAvailable
                ) {

                  throw new CheckoutError(

                    400,

                    "One or more food items are unavailable."

                  );

                }

                // ==========================
                // VALIDATE VARIANT
                // ==========================

                const selectedVariant =

                  requested.variantId == null

                    ? null

                    : food.variants.find(

                        (variant) =>

                          variant.id ===
                          requested.variantId

                      );

                if (

                  requested.variantId != null &&

                  !selectedVariant

                ) {

                  throw new CheckoutError(

                    400,

                    `Invalid portion for ${food.name}.`

                  );

                }

                if (

                  food.variants.length > 0 &&

                  !selectedVariant

                ) {

                  throw new CheckoutError(

                    400,

                    `Select a portion for ${food.name}.`

                  );

                }

                // ==========================
                // VALIDATE ADD-ONS
                // ==========================

                const uniqueAddOnIds = [

                  ...new Set(
                    requested.addOnIds
                  ),

                ];

                if (

                  uniqueAddOnIds.length !==

                  requested.addOnIds.length

                ) {

                  throw new CheckoutError(

                    400,

                    "Duplicate add-ons are not allowed."

                  );

                }

                const selectedAddOns =
                  food.addOns.filter(

                    (addOn) =>

                      uniqueAddOnIds.includes(
                        addOn.id
                      )

                  );

                if (

                  selectedAddOns.length !==

                  uniqueAddOnIds.length

                ) {

                  throw new CheckoutError(

                    400,

                    `Invalid add-ons for ${food.name}.`

                  );

                }

                // ==========================
                // CALCULATE ACTUAL FOOD PRICE
                // ==========================

                const unitPricePaise =

                  toPaise(
                    food.price.toString()
                  ) +

                  toPaise(

                    selectedVariant
                      ?.extraPrice.toString()
                      ?? 0

                  ) +

                  selectedAddOns.reduce(

                    (total, addOn) =>

                      total +

                      toPaise(
                        addOn.price.toString()
                      ),

                    0

                  );

                const lineTotalPaise =

                  unitPricePaise *

                  requested.quantity;

                subtotalPaise +=
                  lineTotalPaise;

                // ==========================
                // PREPARE ORDER ITEM
                // ==========================

                return {

                  menuItemId: food.id,

                  name: food.name,

                  unitPrice:
                    money(unitPricePaise),

                  quantity:
                    requested.quantity,

                  variant:
                    selectedVariant?.name
                    ?? null,

                  addOns:
                    selectedAddOns.map(
                      (addOn) => ({

                        id: addOn.id,

                        name: addOn.name,

                        price:
                          addOn.price.toString(),

                      })
                    ),

                  instructions:

                    requested.instructions
                    ?? null,

                  total:
                    money(lineTotalPaise),

                };

              }

            );

            // ==============================
            // VALIDATE SUBTOTAL
            // ==============================

            money(subtotalPaise);

            // ==============================
            // GET RESTAURANT GST SETTINGS
            // ==============================

            const settings =
              await tx.settings.findUnique({

                where: {
                  id: 1,
                },

                select: {
                  gstPercent: true,
                },

              });

            if (!settings) {

              throw new Error(

                "Restaurant settings are missing."

              );

            }

            const gstBasisPoints =
              toPaise(
                settings.gstPercent.toString()
              );

            if (gstBasisPoints > 10000) {

              throw new Error(

                "Invalid restaurant GST configuration."

              );

            }

            // ==============================
            // CALCULATE GST
            // ==============================

            const taxPaise = Number(

              (

                BigInt(subtotalPaise) *

                BigInt(gstBasisPoints) +

                5000n

              ) / 10000n

            );

            const totalPaise =

              subtotalPaise + taxPaise;

            // ==============================
            // NEW PRICE PROTECTION
            // ==============================

            if (

              expectedTotalPaise !== undefined &&

              expectedTotalPaise !== totalPaise

            ) {

              throw new CheckoutError(

                409,

                "Order total changed. Refresh the menu."

              );

            }

            // ==============================
            // CREATE ORDER IN DATABASE
            // ==============================

            const order =
              await tx.order.create({

                data: {

                  sessionId: session.id,

                  trackingTokenHash,

                  status: "PLACED",

                  note: note ?? null,

                  subtotal:
                    money(subtotalPaise),

                  discount: "0.00",

                  gstPercent:
                    settings.gstPercent.toString(),

                  tax:
                    money(taxPaise),

                  total:
                    money(totalPaise),

                  // Store all food items

                  items: {

                    create: orderItems,

                  },

                  // Store initial order status

                  statusHistory: {

                    create: {

                      status: "PLACED",

                    },

                  },

                },

                select: orderSelection,

              });

            // ==============================
            // RETURN SUCCESSFUL ORDER
            // ==============================

            return {

              duplicate: false,

              tableNumber:
                session.table.number,

              order,

            };

          },

          {

            isolationLevel: "Serializable",

            timeout: 15000,

            maxWait: 5000,

          }

        );

      // ====================================
      // SEND SUCCESS RESPONSE TO CUSTOMER
      // ====================================

      return res

        .status(
          result.duplicate ? 200 : 201
        )

        .json({

          success: true,

          message:

            result.duplicate

              ? "Existing order returned"

              : "Order placed successfully",

          duplicate:
            result.duplicate,

          tableNumber:
            result.tableNumber,

          order:
            result.order,

        });

    } catch (error) {

      // ====================================
      // HANDLE CHECKOUT ERRORS
      // ====================================

      if (error instanceof CheckoutError) {

        return res
          .status(error.status)
          .json({

            success: false,

            message: error.message,

          });

      }

      const code =

        typeof error === "object" &&

        error !== null &&

        "code" in error

          ? error.code

          : undefined;

      // ====================================
      // HANDLE DATABASE CONFLICTS
      // ====================================

      if (

        code === "P2034" ||

        code === "P2002"

      ) {

        return res.status(409).json({

          success: false,

          message:

            "Checkout conflict. Retry the same checkout request.",

        });

      }

      // ====================================
      // HANDLE UNEXPECTED ERRORS
      // ====================================

      console.error(

        "Order creation failed:",

        {

          name:

            error instanceof Error

              ? error.name

              : "Unknown",

          code,

        }

      );

      return res.status(500).json({

        success: false,

        message:
          "Unable to place order.",

      });

    }

  }
);

export default router;
