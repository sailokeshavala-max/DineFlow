import authRoutes from "./routes/auth.js";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { prisma } from "./db.js";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(
  cors({
    origin: "http://localhost:5173",
    credentials: true,
  })
);

app.use(express.json());
app.use("/api/auth", authRoutes);

// Home API
app.get("/", (_req, res) => {
  res.json({
    message: "Welcome to DineFlow Backend",
    success: true,
  });
});

// Backend Health Check
app.get("/api/health", (_req, res) => {
  res.json({
    project: "DineFlow",
    status: "Running",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
  });
});

// Database Health Check
app.get("/api/database", async (_req, res) => {
  try {
    const categoryCount = await prisma.category.count();

    res.json({
      success: true,
      database: "PostgreSQL",
      provider: "Neon",
      status: "Connected Successfully",
      categories: categoryCount,
    });
  }  catch (error) {
  console.error("Database connection check failed:", error);
    res.status(503).json({
      success: false,
      status: "Database Connection Failed",
    });
  }
});

// Start Backend Server
app.listen(PORT, () => {
  console.log("================================");
  console.log(" DineFlow Backend is Running");
  console.log(` Server: http://localhost:${PORT}`);
  console.log("================================");
});
