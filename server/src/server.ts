import { createServer } from "node:http";
import { initializeRealtime } from "./realtime.js";
import authRoutes from "./routes/auth.js";
import menuRoutes from "./routes/menu.js";
import tableRoutes from "./routes/tables.js";
import sessionRoutes from "./routes/sessions.js";
import orderRoutes from "./routes/orders.js";
import orderTrackingRoutes from "./routes/orderTracking.js";
import kitchenRoutes from "./routes/kitchen.js";
import waiterRoutes from "./routes/waiter.js";
import serviceRequestRoutes from "./routes/serviceRequests.js";
import billingRoutes from "./routes/billing.js";
import invoiceRoutes from "./routes/invoices.js";
import sessionCompletionRoutes from "./routes/sessionCompletion.js";
import adminRoutes from "./routes/admin.js";
import adminMenuRoutes from "./routes/adminMenu.js";
import adminStaffRoutes from "./routes/adminStaff.js";
import adminTableRoutes from "./routes/adminTables.js";
import adminOrderRoutes from "./routes/adminOrders.js";
import adminSettingsRoutes from "./routes/adminSettings.js";
import adminAnalyticsRoutes from "./routes/adminAnalytics.js";
import publicSettingsRoutes from "./routes/publicSettings.js";
import adminMenuOptionsRoutes from "./routes/adminMenuOptions.js";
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
app.use("/api/menu", menuRoutes);
app.use("/api/tables", tableRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/order-tracking", orderTrackingRoutes);
app.use("/api/kitchen", kitchenRoutes);
app.use("/api/waiter", waiterRoutes);
app.use("/api/service-requests", serviceRequestRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/session-completion", sessionCompletionRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/admin-menu", adminMenuRoutes);
app.use("/api/admin-staff", adminStaffRoutes);
app.use("/api/admin-tables", adminTableRoutes);
app.use("/api/admin-orders", adminOrderRoutes);
app.use("/api/admin-settings", adminSettingsRoutes);
app.use("/api/admin-analytics", adminAnalyticsRoutes);
app.use("/api/public-settings", publicSettingsRoutes);
app.use("/api/admin-menu-options", adminMenuOptionsRoutes);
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
const httpServer = createServer(app);

initializeRealtime(httpServer);

httpServer.listen(PORT, () => {
  console.log("================================");
  console.log(" DineFlow Backend is Running");
  console.log(` Server: http://localhost:${PORT}`);
  console.log(" Socket.IO Real-Time Server Active");
  console.log("================================");
});