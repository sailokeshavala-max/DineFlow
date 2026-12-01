

import "dotenv/config";
import bcrypt from "bcrypt";
import { prisma } from "./db.js";

// ==========================================
// DINEFLOW DATABASE SEEDING
// ==========================================

const categories = [
  {
    name: "Starters",
    items: [
      { name: "Paneer Tikka", price: 180, isVeg: true },
      { name: "Gobi Manchurian", price: 140, isVeg: true },
      { name: "Chicken 65", price: 190, isVeg: false },
      { name: "Veg Spring Rolls", price: 120, isVeg: true },
    ],
  },
  {
    name: "South Indian",
    items: [
      { name: "Masala Dosa", price: 90, isVeg: true },
      { name: "Idli", price: 50, isVeg: true },
      { name: "Medu Vada", price: 60, isVeg: true },
      { name: "Onion Uttapam", price: 100, isVeg: true },
    ],
  },
  {
    name: "North Indian",
    items: [
      { name: "Butter Naan", price: 45, isVeg: true },
      { name: "Paneer Butter Masala", price: 220, isVeg: true },
      { name: "Dal Tadka", price: 150, isVeg: true },
      { name: "Butter Chicken", price: 260, isVeg: false },
    ],
  },
  {
    name: "Biryani",
    items: [
      { name: "Chicken Biryani", price: 220, isVeg: false },
      { name: "Veg Biryani", price: 160, isVeg: true },
      { name: "Mutton Biryani", price: 300, isVeg: false },
      { name: "Egg Biryani", price: 180, isVeg: false },
    ],
  },
  {
    name: "Chinese",
    items: [
      { name: "Veg Fried Rice", price: 130, isVeg: true },
      { name: "Chicken Fried Rice", price: 170, isVeg: false },
      { name: "Veg Noodles", price: 140, isVeg: true },
      { name: "Chicken Noodles", price: 180, isVeg: false },
    ],
  },
  {
    name: "Fast Food",
    items: [
      { name: "Veg Burger", price: 100, isVeg: true },
      { name: "Chicken Burger", price: 150, isVeg: false },
      { name: "Margherita Pizza", price: 220, isVeg: true },
      { name: "French Fries", price: 90, isVeg: true },
    ],
  },
  {
    name: "Beverages",
    items: [
      { name: "Fresh Lime Soda", price: 60, isVeg: true },
      { name: "Cold Coffee", price: 100, isVeg: true },
      { name: "Mango Milkshake", price: 120, isVeg: true },
    ],
  },
  {
    name: "Desserts",
    items: [
      { name: "Gulab Jamun", price: 70, isVeg: true },
      { name: "Vanilla Ice Cream", price: 80, isVeg: true },
      { name: "Chocolate Brownie", price: 130, isVeg: true },
    ],
  },
];

// Validate initial staff passwords

function getPassword(key: string): string {
  const password = process.env[key];

  if (
    !password ||
    password.startsWith("REPLACE_") ||
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    throw new Error(`Set a valid password for ${key} in .env`);
  }

  return password;
}

// Main seed function

async function main() {
  console.log("Starting DineFlow database seeding...");

  const staff = [
    {
      name: "DineFlow Admin",
      email: "admin@dineflow.test",
      role: "ADMIN" as const,
      password: getPassword("SEED_ADMIN_PASSWORD"),
    },
    {
      name: "Kitchen Manager",
      email: "kitchen@dineflow.test",
      role: "KITCHEN" as const,
      password: getPassword("SEED_KITCHEN_PASSWORD"),
    },
    {
      name: "Restaurant Waiter",
      email: "waiter@dineflow.test",
      role: "WAITER" as const,
      password: getPassword("SEED_WAITER_PASSWORD"),
    },
  ];

  if (new Set(staff.map((user) => user.password)).size !== 3) {
    throw new Error("Use a different password for every staff account.");
  }

  // 1. Restaurant settings

  await prisma.settings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      name: "DineFlow Restaurant",
      currency: "INR",
      gstPercent: 0,
      openingHours: "10:00 AM - 10:00 PM",
    },
  });

  console.log("Restaurant settings completed.");

  // 2. Food categories and menu items

  for (const [index, category] of categories.entries()) {
    const savedCategory = await prisma.category.upsert({
      where: { name: category.name },
      update: {},
      create: {
        name: category.name,
        sortOrder: index + 1,
      },
    });

    for (const item of category.items) {
      await prisma.menuItem.upsert({
        where: {
          categoryId_name: {
            categoryId: savedCategory.id,
            name: item.name,
          },
        },
        update: {},
        create: {
          categoryId: savedCategory.id,
          name: item.name,
          price: item.price,
          isVeg: item.isVeg,
          isAvailable: true,
          isBestseller: [
            "Chicken Biryani",
            "Masala Dosa",
            "Paneer Butter Masala",
          ].includes(item.name),
        },
      });
    }

    console.log(`Category completed: ${category.name}`);
  }

  // 3. Restaurant tables

  for (let number = 1; number <= 15; number++) {
    await prisma.table.upsert({
      where: { number },
      update: {},
      create: {
        number,
        capacity: number <= 5 ? 2 : number <= 12 ? 4 : 6,
        status: "AVAILABLE",
        isActive: true,
      },
    });
  }

  console.log("15 restaurant tables prepared.");

  // 4. Staff accounts

  for (const user of staff) {
    const passwordHash = await bcrypt.hash(user.password, 12);

    await prisma.user.upsert({
      where: { email: user.email },
      update: {},
      create: {
        name: user.name,
        email: user.email,
        passwordHash,
        role: user.role,
        isActive: true,
      },
    });

    console.log(`Staff account prepared: ${user.role}`);
  }

  // 5. Verify database records

  const counts = {
    Categories: await prisma.category.count(),
    MenuItems: await prisma.menuItem.count(),
    Tables: await prisma.table.count(),
    StaffAccounts: await prisma.user.count(),
    Settings: await prisma.settings.count(),
  };

  console.table(counts);

  console.log("======================================");
  console.log("DINEFLOW DATABASE SEEDED SUCCESSFULLY");
  console.log("======================================");
}

main()
  .catch((error) => {
    console.error("Database seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

