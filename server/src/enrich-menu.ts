
import "dotenv/config";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { prisma } from "./db.js";

// ==========================================
// FOOD DESCRIPTIONS
// ==========================================

const descriptions: Record<string, string> = {
  "Paneer Tikka":
    "Marinated paneer grilled with peppers and traditional spices.",

  "Gobi Manchurian":
    "Crispy cauliflower tossed in a tangy Indo-Chinese sauce.",

  "Chicken 65":
    "Crispy chicken bites seasoned with aromatic South Indian spices.",

  "Veg Spring Rolls":
    "Golden crispy rolls filled with seasoned vegetables.",

  "Masala Dosa":
    "Crispy dosa filled with seasoned potatoes, served with chutney and sambar.",

  "Idli":
    "Soft steamed rice cakes served with chutney and sambar.",

  "Medu Vada":
    "Crispy lentil fritters with a soft and fluffy centre.",

  "Onion Uttapam":
    "Thick South Indian pancake topped with fresh onions.",

  "Butter Naan":
    "Soft Indian flatbread brushed with melted butter.",

  "Paneer Butter Masala":
    "Tender paneer cubes cooked in a creamy tomato and butter gravy.",

  "Dal Tadka":
    "Comforting lentil curry tempered with aromatic spices.",

  "Butter Chicken":
    "Tender chicken cooked in a rich and creamy tomato gravy.",

  "Chicken Biryani":
    "Fragrant basmati rice cooked with spiced chicken and aromatic herbs.",

  "Veg Biryani":
    "Aromatic basmati rice layered with vegetables and traditional spices.",

  "Mutton Biryani":
    "Slow-cooked mutton served with fragrant spiced basmati rice.",

  "Egg Biryani":
    "Flavourful basmati rice prepared with eggs and aromatic spices.",

  "Veg Fried Rice":
    "Wok-tossed rice with fresh vegetables and savoury seasonings.",

  "Chicken Fried Rice":
    "Wok-tossed rice with tender chicken and vegetables.",

  "Veg Noodles":
    "Stir-fried noodles tossed with colourful vegetables.",

  "Chicken Noodles":
    "Savoury stir-fried noodles with chicken and vegetables.",

  "Veg Burger":
    "A vegetable patty served in a soft bun with fresh toppings.",

  "Chicken Burger":
    "A delicious chicken patty served with fresh vegetables and sauce.",

  "Margherita Pizza":
    "Classic pizza topped with tomato sauce and melted cheese.",

  "French Fries":
    "Golden and crispy potato fries lightly seasoned.",

  "Fresh Lime Soda":
    "Refreshing lime juice mixed with chilled sparkling soda.",

  "Cold Coffee":
    "Chilled creamy coffee blended into a refreshing drink.",

  "Mango Milkshake":
    "Smooth and creamy milkshake with delicious mango flavour.",

  "Gulab Jamun":
    "Soft traditional Indian sweets soaked in aromatic sugar syrup.",

  "Vanilla Ice Cream":
    "Classic smooth and creamy vanilla-flavoured ice cream.",

  "Chocolate Brownie":
    "Rich chocolate brownie with a soft and indulgent centre.",
};

// ==========================================
// FOOD VARIANTS
// ==========================================

const variants = [
  { food: "Chicken Biryani", name: "Regular", extraPrice: 0 },
  { food: "Chicken Biryani", name: "Large", extraPrice: 80 },

  { food: "Veg Biryani", name: "Regular", extraPrice: 0 },
  { food: "Veg Biryani", name: "Large", extraPrice: 60 },

  { food: "Paneer Tikka", name: "Regular", extraPrice: 0 },
  { food: "Paneer Tikka", name: "Large", extraPrice: 70 },

  { food: "Cold Coffee", name: "Regular", extraPrice: 0 },
  { food: "Cold Coffee", name: "Large", extraPrice: 40 },

  { food: "Margherita Pizza", name: "Regular", extraPrice: 0 },
  { food: "Margherita Pizza", name: "Large", extraPrice: 100 },
];

// ==========================================
// FOOD ADD-ONS
// ==========================================

const addOns = [
  { food: "Chicken Biryani", name: "Extra Egg", price: 25 },
  { food: "Chicken Biryani", name: "Extra Chicken", price: 80 },

  { food: "Paneer Tikka", name: "Extra Paneer", price: 50 },

  { food: "Masala Dosa", name: "Extra Cheese", price: 30 },
  { food: "Masala Dosa", name: "Extra Chutney", price: 15 },

  { food: "Veg Burger", name: "Extra Cheese", price: 30 },

  { food: "Chicken Burger", name: "Extra Cheese", price: 30 },

  { food: "Margherita Pizza", name: "Extra Cheese", price: 50 },

  { food: "Cold Coffee", name: "Ice Cream Topping", price: 40 },

  { food: "Chocolate Brownie", name: "Vanilla Ice Cream", price: 50 },
];

// ==========================================
// MAIN ENHANCEMENT FUNCTION
// ==========================================

async function main() {
  console.log("Starting DineFlow menu enhancement...");

  const items = await prisma.menuItem.findMany({
    select: {
      id: true,
      name: true,
      description: true,
      imageUrl: true,
    },
  });

  const itemIds = new Map<string, number>();

  for (const item of items) {
    if (itemIds.has(item.name)) {
      throw new Error(
        `Duplicate menu item name: ${item.name}`
      );
    }

    itemIds.set(item.name, item.id);
  }

  function getItemId(name: string) {
    const id = itemIds.get(name);

    if (id === undefined) {
      throw new Error(`Menu item not found: ${name}`);
    }

    return id;
  }

  // Verify all required food items exist

  for (const name of Object.keys(descriptions)) {
    getItemId(name);
  }

  let updatedDescriptions = 0;
  let linkedImages = 0;

  // Update descriptions and available local images

  for (const item of items) {
    const description = descriptions[item.name];

    if (description && !item.description) {
      await prisma.menuItem.update({
        where: { id: item.id },
        data: { description },
      });

      updatedDescriptions++;
    }

    const filename =
      item.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-") + ".jpg";

    const imagePath = resolve(
      process.cwd(),
      "../client/public/images/food",
      filename
    );

    if (existsSync(imagePath) && !item.imageUrl) {
      await prisma.menuItem.update({
        where: { id: item.id },
        data: {
          imageUrl: `/images/food/${filename}`,
        },
      });

      linkedImages++;
    }
  }

  console.log("Descriptions completed.");

  // Insert variants

  for (const variant of variants) {
    const menuItemId = getItemId(variant.food);

    await prisma.variant.upsert({
      where: {
        menuItemId_name: {
          menuItemId,
          name: variant.name,
        },
      },

      update: {},

      create: {
        menuItemId,
        name: variant.name,
        extraPrice: variant.extraPrice,
      },
    });
  }

  console.log("Food variants completed.");

  // Insert add-ons

  for (const addOn of addOns) {
    const menuItemId = getItemId(addOn.food);

    await prisma.addOn.upsert({
      where: {
        menuItemId_name: {
          menuItemId,
          name: addOn.name,
        },
      },

      update: {},

      create: {
        menuItemId,
        name: addOn.name,
        price: addOn.price,
      },
    });
  }

  console.log("Food add-ons completed.");

  const result = {
    UpdatedDescriptions: updatedDescriptions,
    LinkedImages: linkedImages,
    TotalMenuItems: await prisma.menuItem.count(),
    TotalVariants: await prisma.variant.count(),
    TotalAddOns: await prisma.addOn.count(),
  };

  console.table(result);

  console.log(
    "DINEFLOW MENU ENHANCED SUCCESSFULLY"
  );
}

main()
  .catch((error) => {
    console.error("Menu enhancement failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
