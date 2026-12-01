
import "dotenv/config";
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import jwt from "jsonwebtoken";
import { prisma } from "../db.js";

type StaffRole = "ADMIN" | "KITCHEN" | "WAITER";

interface AuthenticatedStaff {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
}

declare global {
  namespace Express {
    interface Request {
      staff?: AuthenticatedStaff;
    }
  }
}

const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret || !/^[a-f0-9]{128}$/i.test(jwtSecret)) {
  throw new Error("Configure a valid JWT_SECRET in .env");
}

const secret: string = jwtSecret;

// ==========================================
// JWT AUTHENTICATION MIDDLEWARE
// ==========================================

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  const token = authorization.slice(7).trim();

  let userId: number;

  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ["HS256"],
      issuer: "dineflow",
      audience: "dineflow-staff",
    });

    if (typeof decoded === "string" || !decoded.sub) {
      throw new Error("Invalid token");
    }

    userId = Number(decoded.sub);

    if (
      !Number.isSafeInteger(userId) ||
      userId <= 0 ||
      userId > 2147483647
    ) {
      throw new Error("Invalid user ID");
    }
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired access token.",
    });
  }

  try {
    const user = await prisma.user.findUnique({
      where: {
        id: userId,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: "Account unavailable.",
      });
    }

    req.staff = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };

    next();
  } catch {
    console.error("Authentication database error");

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
}

// ==========================================
// ROLE-BASED AUTHORIZATION
// ==========================================

export function authorize(...allowedRoles: StaffRole[]) {
  return (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    if (!req.staff) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!allowedRoles.includes(req.staff.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission.",
      });
    }

    next();
  };
}
