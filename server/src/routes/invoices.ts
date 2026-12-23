import { Router } from "express";
import PDFDocument from "pdfkit";
import { prisma } from "../db.js";
import { authenticate, authorize } from "../middleware/auth.js";

const router = Router();
router.use(authenticate, authorize("ADMIN", "WAITER"));
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

const money = (amount: { toString(): string }) =>
  `INR ${Number(amount.toString()).toLocaleString("en-IN", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })}`;
const dateTime = (date: Date) => date.toLocaleString("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
});
// Built-in Helvetica supports Latin text. Use INR rather than a rupee glyph.
const plain = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, " ")
  .replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, "?");
function extraNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (entry && typeof entry === "object" && "name" in entry && typeof entry.name === "string") {
      return [plain(entry.name)];
    }
    return [];
  });
}

// GET /api/invoices/orders/:id — paid receipt, including closed sessions.
router.get("/orders/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
      return res.status(400).json({ success: false, message: "Invalid order ID." });
    }
    const order = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true, status: true, createdAt: true, subtotal: true, discount: true,
        gstPercent: true, tax: true, total: true,
        session: { select: { table: { select: { number: true } } } },
        items: { orderBy: { id: "asc" }, select: {
          name: true, quantity: true, variant: true, addOns: true,
          unitPrice: true, total: true,
        } },
        payment: { select: { status: true, method: true, amount: true, paidAt: true, reference: true } },
      },
    });
    if (!order) return res.status(404).json({ success: false, message: "Order not found." });
    const payment = order.payment;
    if (order.status !== "PAID" || payment?.status !== "PAID" || !payment.paidAt || !payment.amount.equals(order.total)) {
      return res.status(409).json({ success: false, message: "A confirmed full payment is required to generate a receipt." });
    }
    const restaurant = await prisma.settings.findUnique({ where: { id: 1 }, select: { name: true } });
    const simulated = payment.method === "UPI_SIM";
    const doc = new PDFDocument({ size: "A4", margin: 44, info: {
      Title: `DineFlow receipt ${order.id}`, Author: "DineFlow",
    } });
    // Buffer before sending so generation errors can return JSON instead of a partial PDF.
    const chunks: Buffer[] = [];
    const completed = new Promise<Buffer>((resolve, reject) => {
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.once("end", () => resolve(Buffer.concat(chunks)));
      doc.once("error", reject);
    });
    // Register a handler even if a synchronous drawing operation fails.
    void completed.catch(() => {});
    const left = 44, right = doc.page.width - 44;
    const width = right - left;
    const green = "#244834", ink = "#17251c", muted = "#52645a";
    function heading(continued = false) {
      doc.x = left; doc.y = 44;
      doc.font("Helvetica-Bold").fontSize(22).fillColor(green)
        .text(plain(restaurant?.name ?? "DineFlow Restaurant"), { width });
      doc.font("Helvetica").fontSize(10).fillColor(muted)
        .text(continued ? `Receipt DF-${id} | Continued` : `PAYMENT RECEIPT  /  DF-${id}`);
      doc.moveDown(0.8);
    }
    function ensureRoom(height: number) {
      if (doc.y + height > doc.page.height - 50) {
        doc.addPage(); heading(true);
      }
    }
    function line() {
      doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor("#d5dfd7").stroke();
      doc.y += 10;
    }
    function pair(label: string, amount: string, strong = false) {
      const y = doc.y;
      doc.font(strong ? "Helvetica-Bold" : "Helvetica").fontSize(strong ? 14 : 10).fillColor(ink);
      doc.text(label, left, y, { width: width - 150 });
      const end = doc.y;
      doc.text(amount, right - 150, y, { width: 150, align: "right" });
      doc.x = left; doc.y = Math.max(end, doc.y) + 6;
    }
    try {
      heading();
      doc.font("Helvetica-Bold").fontSize(11).fillColor(simulated ? "#9a5b13" : green)
        .text(simulated ? "DEMO PAYMENT - NO REAL MONEY TRANSFERRED" : "CASH PAYMENT RECORDED");
      doc.moveDown(0.6).font("Helvetica").fontSize(10).fillColor(ink);
      doc.text(`Order #${id}  |  Table ${order.session.table.number}`);
      doc.text(`Ordered: ${dateTime(order.createdAt)} IST`);
      doc.text(`Paid: ${dateTime(payment.paidAt)} IST`);
      if (payment.reference) doc.text(`Demo reference: ${plain(payment.reference)}`, { width });
      doc.moveDown(); line();
      doc.font("Helvetica-Bold").fontSize(12).fillColor(green).text("Order items");
      doc.moveDown(0.5);
      for (const item of order.items) {
        const details = [item.variant ? `Portion: ${plain(item.variant)}` : "",
          extraNames(item.addOns).length ? `Extras: ${extraNames(item.addOns).join(", ")}` : "",
          `${item.quantity} x ${money(item.unitPrice)}`].filter(Boolean).join(" | ");
        const title = plain(item.name);
        doc.font("Helvetica-Bold").fontSize(11);
        const nameHeight = doc.heightOfString(title, { width: width - 150 });
        doc.font("Helvetica").fontSize(10);
        const detailHeight = doc.heightOfString(details, { width });
        ensureRoom(nameHeight + detailHeight + 30);
        const y = doc.y;
        doc.font("Helvetica-Bold").fontSize(11).fillColor(ink).text(title, left, y, { width: width - 150 });
        const end = doc.y;
        doc.text(money(item.total), right - 150, y, { width: 150, align: "right" });
        doc.x = left; doc.y = Math.max(end, doc.y) + 3;
        doc.font("Helvetica").fontSize(10).fillColor(muted).text(details, { width });
        doc.moveDown(0.6); line();
      }
      ensureRoom(185);
      pair("Subtotal", money(order.subtotal));
      pair("Discount", money(order.discount));
      pair(`GST (${order.gstPercent.toString()}%)`, money(order.tax));
      line(); pair("Total paid", money(payment.amount), true);
      doc.moveDown().font("Helvetica").fontSize(9).fillColor(muted);
      doc.text("Development receipt - not a statutory GST tax invoice.", { width });
      doc.text("Thank you for dining with us.", { width });
      doc.end();
    } catch (error) {
      doc.destroy();
      throw error;
    }
    const pdf = await completed;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="DineFlow-Receipt-${id}.pdf"`);
    return res.send(pdf);
  } catch (error) {
    console.error("Receipt generation failed:", error instanceof Error ? error.name : "Unknown error");
    return res.status(500).json({ success: false, message: "Unable to generate receipt." });
  }
});

export default router;
