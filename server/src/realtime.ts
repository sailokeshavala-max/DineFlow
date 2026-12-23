
import { Server } from "socket.io";
import type { Server as HTTPServer } from "node:http";
import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "./db.js";

let io: Server | null = null;

// ==========================================
// SOCKET.IO INITIALIZATION
// ==========================================

export function initializeRealtime(
  httpServer: HTTPServer
) {

  const allowedOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ];

  io = new Server(httpServer, {

    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST"],
    },

    allowRequest: (req, callback) => {
      const origin = req.headers.origin;

      callback(
        null,
        !origin || allowedOrigins.includes(origin)
      );
    },

    pingTimeout: 20000,

    pingInterval: 25000,

  });

  // ==========================================
  // SOCKET AUTHENTICATION
  // ==========================================

  io.use(async (socket, next) => {

    try {

      const auth = socket.handshake.auth;

      // ======================================
      // STAFF AUTHENTICATION
      // ======================================

      if (auth.type === "staff") {

        const token = auth.token;

        if (
          typeof token !== "string" ||
          !process.env.JWT_SECRET
        ) {
          return next(
            new Error("Authentication required")
          );
        }

        const decoded = jwt.verify(
          token,
          process.env.JWT_SECRET,
          {
            algorithms: ["HS256"],
            issuer: "dineflow",
            audience: "dineflow-staff",
          }
        );

        if (
          typeof decoded === "string" ||
          !decoded.sub ||
          !decoded.exp
        ) {
          return next(
            new Error("Invalid staff token")
          );
        }

        const userId = Number(decoded.sub);

        if (
          !Number.isInteger(userId) ||
          userId <= 0 ||
          userId > 2147483647
        ) {
          return next(
            new Error("Invalid staff account")
          );
        }

        const user = await prisma.user.findUnique({
          where: {
            id: userId,
          },
          select: {
            id: true,
            role: true,
            isActive: true,
          },
        });

        if (!user || !user.isActive) {
          return next(
            new Error("Staff account unavailable")
          );
        }

        socket.data.type = "staff";
        socket.data.userId = user.id;
        socket.data.role = user.role;
        socket.data.expiresAt = decoded.exp * 1000;

        return next();

      }

      // ======================================
      // CUSTOMER AUTHENTICATION
      // ======================================

      if (auth.type === "customer") {

        const orderId = auth.orderId;
        const trackingToken = auth.trackingToken;

        if (
          typeof orderId !== "number" ||
          !Number.isInteger(orderId) ||
          orderId <= 0 ||
          orderId > 2147483647 ||
          typeof trackingToken !== "string" ||
          !/^[a-f0-9]{64}$/.test(trackingToken)
        ) {
          return next(
            new Error("Invalid tracking credentials")
          );
        }

        const tokenHash = createHash("sha256")
          .update(trackingToken)
          .digest("hex");

        const order = await prisma.order.findFirst({
          where: {
            id: orderId,
            trackingTokenHash: tokenHash,
          },
          select: {
            id: true,
          },
        });

        if (!order) {
          return next(
            new Error("Order tracking unavailable")
          );
        }

        socket.data.type = "customer";
        socket.data.orderId = order.id;

        return next();

      }

      return next(
        new Error("Authentication required")
      );

    } catch {

      return next(
        new Error("Authentication failed")
      );

    }

  });

  // ==========================================
  // SOCKET CONNECTION
  // ==========================================

  io.on("connection", async (socket) => {

    let expiryTimer:
      ReturnType<typeof setTimeout> | undefined;

    socket.on("disconnect", () => {

      if (expiryTimer) {
        clearTimeout(expiryTimer);
      }

    });

    try {

      // Staff join authorized rooms

      if (socket.data.type === "staff") {

        const remaining =
          socket.data.expiresAt - Date.now();

        if (remaining <= 0) {
          socket.disconnect(true);
          return;
        }

        expiryTimer = setTimeout(() => {
          socket.disconnect(true);
        }, remaining);

        if (
          socket.data.role === "ADMIN" ||
          socket.data.role === "KITCHEN"
        ) {
          await socket.join("kitchen");
        }

        if (
          socket.data.role === "ADMIN" ||
          socket.data.role === "WAITER"
        ) {
          await socket.join("waiter");
        }

        if (socket.data.role === "ADMIN") {
          await socket.join("admin");
        }

      }

      // Customers join only their own order room

      if (socket.data.type === "customer") {

        await socket.join(
          `order:${socket.data.orderId}`
        );

      }

      if (!socket.connected) return;

      socket.emit("realtime:connected", {
        success: true,
      });

      console.log(
        "Socket.IO authenticated connection"
      );

    } catch {

      socket.disconnect(true);

    }

  });

  console.log("Socket.IO initialized successfully");

  return io;

}

// ==========================================
// NEW ORDER NOTIFICATION
// ==========================================

export function notifyNewOrder() {

  io?.to("kitchen").emit("order:new");

  io?.to("admin").emit("orders:changed");

}

// ==========================================
// ORDER STATUS NOTIFICATION
// ==========================================

export function notifyOrderStatusUpdated(
  orderId: number
) {

  io?.to(`order:${orderId}`)
    .emit("order:status-updated");

  io?.to("kitchen")
    .emit("orders:changed");

  io?.to("waiter")
    .emit("orders:changed");

  io?.to("admin")
    .emit("orders:changed");

}
export function notifyServiceRequestsChanged() {
  io?.to("waiter")
    .to("admin")
    .emit("service-requests:changed");
}