import { useEffect, useRef, useState } from "react";
import "./BillingPanel.css";

const API = "http://localhost:5000/api/billing";
type Method = "CASH" | "UPI_SIM";
type Filter = "ALL" | "SERVED" | "PAID";
interface Payment {
  id: number;
  method: Method;
  amount: string;
  status: "PENDING" | "PAID" | "FAILED";
  reference: string | null;
  paidAt: string | null;
}
interface Bill {
  id: number;
  tableNumber: number;
  status: "SERVED" | "PAID";
  subtotal: string;
  discount: string;
  gstPercent: string;
  tax: string;
  total: string;
  createdAt: string;
  items: { id: number; name: string; quantity: number; variant: string | null; addOns: { name: string }[]; unitPrice: string; total: string }[];
  payment: Payment | null;
}
interface Props {
  token: string;
  refreshVersion: number;
  selectedTable: number | null;
  onPaymentRecorded: () => void;
}
class BillingError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
async function apiRequest<T>(path: string, token: string, signal: AbortSignal, method?: Method): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: method ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(method ? { "Content-Type": "application/json" } : {}) },
    body: method ? JSON.stringify({ method }) : undefined,
    signal,
    cache: "no-store",
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new BillingError(`Billing API returned HTTP ${response.status} instead of JSON. Check the billing route.`, response.status);
  }
  const data = await response.json();
  if (!response.ok || !data.success) throw new BillingError(data.message || `Billing request failed (${response.status}).`, response.status);
  return data as T;
}
const money = (value: string | number) => Number(value).toLocaleString("en-IN", { style: "currency", currency: "INR" });
// Amounts arrive as decimal strings from Prisma. Sum in integer paise for display.
const paise = (value: string) => {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2)) * (whole.startsWith("-") ? -1 : 1);
};
const dateTime = (value: string) => new Date(value).toLocaleString("en-IN");


function ReceiptDownload({
  token,
  orderId,
}: {
  token: string;
  orderId: number;
}) {
  const storageKey =
    `dineflow-receipt-${orderId}`;

  const [downloaded, setDownloaded] =
    useState(() => {
      try {
        return sessionStorage.getItem(storageKey) === "true";
      } catch {
        return false;
      }
    });

  const [downloading, setDownloading] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const busy = useRef(false);

  async function download() {

    if (busy.current || downloaded) return;

    busy.current = true;
    setDownloading(true);
    setMessage("");

    const controller =
      new AbortController();

    const timeout = window.setTimeout(
      () => controller.abort(),
      20000
    );

    try {

      const response = await fetch(
        `http://localhost:5000/api/invoices/orders/${orderId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },

          signal: controller.signal,
          cache: "no-store",
        }
      );

      if (
        !response.ok ||
        !response.headers
          .get("content-type")
          ?.includes("application/pdf")
      ) {
        let detail =
          `Receipt unavailable (HTTP ${response.status}).`;

        if (
          response.headers
            .get("content-type")
            ?.includes("application/json")
        ) {
          const data = await response.json();

          detail = data.message || detail;
        }

        throw new Error(detail);
      }

      const blob = await response.blob();

      const url =
        URL.createObjectURL(blob);

      const link =
        document.createElement("a");

      link.href = url;

      link.download =
        `DineFlow-Receipt-${orderId}.pdf`;

      document.body.appendChild(link);

      link.click();

      link.remove();

      window.setTimeout(
        () => URL.revokeObjectURL(url),
        30000
      );

      // Prevent repeated downloads

      setDownloaded(true);

      try {
        sessionStorage.setItem(
          storageKey,
          "true"
        );
      } catch {
        // In-memory state still prevents
        // repeated downloads.
      }

    } catch (error) {

      setMessage(
        controller.signal.aborted
          ? "Receipt download timed out. Please retry."
          : error instanceof Error
            ? error.message
            : "Unable to download receipt."
      );

    } finally {

      window.clearTimeout(timeout);

      busy.current = false;

      setDownloading(false);

    }
  }

  return (
    <>

      <button

        type="button"

        className="df-bill-pay"

        disabled={
          downloading || downloaded
        }

        onClick={() => void download()}

        style={
          downloaded
            ? {
                background: "#304234",
                color: "#b7e59c",
                cursor: "not-allowed",
                opacity: 0.8,
              }
            : undefined
        }

      >

        {downloaded
          ? "✓ Receipt Download Started"
          : downloading
            ? "Preparing PDF..."
            : "Download PDF Receipt"}

      </button>

      {downloaded && (
        <p className="df-billing-muted">
          Check your Downloads folder for the receipt.
        </p>
      )}

      {message && (
        <p
          className="waiter-error"
          role="alert"
        >
          {message}
        </p>
      )}

    </>
  );
}


export default function BillingPanel({ token, refreshVersion, selectedTable, onPaymentRecorded }: Props) {
  const [bills, setBills] = useState<Bill[]>([]);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [methods, setMethods] = useState<Record<number, Method>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [manualRefresh, setManualRefresh] = useState(0);
  const [lastChecked, setLastChecked] = useState("");
  const busy = useRef(false);
  const action = useRef<AbortController | null>(null);

  // Existing waiter socket increments refreshVersion on order changes.
  // A sequential polling request also reconciles missed events.
  useEffect(() => {
    if (busyId !== null) return;
    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    async function load() {
      let retry = true;
      const current = new AbortController();
      controller = current;
      const timeout = window.setTimeout(() => current.abort(), 15000);
      try {
        const data = await apiRequest<{ orders: Bill[] }>("/orders", token, current.signal);
        if (!active) return;
        if (!Array.isArray(data.orders)) throw new Error("Billing response is incomplete.");
        setBills(data.orders);
        setError("");
        setLastChecked(new Date().toLocaleTimeString("en-IN"));
      } catch (err) {
        if (!active) return;
        if (err instanceof BillingError && [401, 403].includes(err.status)) retry = false;
        setError(current.signal.aborted ? "Billing request timed out. Refresh to retry." : err instanceof Error ? err.message : "Unable to load bills.");
      } finally {
        window.clearTimeout(timeout);
        if (active) {
          setLoading(false);
          if (retry) timer = window.setTimeout(load, 10000);
        }
      }
    }
    void load();
    return () => {
      active = false;
      controller?.abort();
      window.clearTimeout(timer);
    };
  }, [token, refreshVersion, manualRefresh, busyId]);

  useEffect(() => () => action.current?.abort(), []);

  async function recordPayment(bill: Bill) {
    if (busy.current || error || bill.status !== "SERVED" || bill.payment) return;
    const method = methods[bill.id] ?? "CASH";
    const prompt = method === "CASH"
      ? `Confirm that you received ${money(bill.total)} in cash for Order #${bill.id}, Table ${bill.tableNumber}. Record payment?`
      : `Simulate a UPI payment of ${money(bill.total)} for Order #${bill.id}? No real money will be transferred.`;
    if (!window.confirm(prompt)) return;
    busy.current = true;
    setBusyId(bill.id);
    setActionError("");
    setNotice("");
    const controller = new AbortController();
    action.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    try {
      const data = await apiRequest<{ payment: Payment; duplicate: boolean; message: string }>(`/orders/${bill.id}/pay`, token, controller.signal, method);
      if (data.payment?.status !== "PAID") throw new Error("Payment response is incomplete. Check the refreshed bill before retrying.");
      setBills((old) => old.map((entry) => entry.id === bill.id ? { ...entry, status: "PAID", payment: data.payment } : entry));
      setNotice(`Order #${bill.id}: ${data.message || "Payment recorded."}`);
      onPaymentRecorded();
    } catch (err) {
      setActionError(controller.signal.aborted ? "Payment confirmation timed out. Check the refreshed bill before retrying; payment may already have been recorded." : err instanceof Error ? `${err.message} Check the refreshed bill before retrying.` : "Unable to confirm payment. Check the refreshed bill before retrying.");
      // Disable payment actions until the next authoritative GET succeeds.
      setError("Refreshing payment status. Check the latest bill before retrying.");
    } finally {
      window.clearTimeout(timeout);
      action.current = null;
      busy.current = false;
      setBusyId(null);
      setManualRefresh((old) => old + 1);
    }
  }

  const tableBills = bills.filter((bill) => selectedTable === null || bill.tableNumber === selectedTable);
  const pending = tableBills.filter((bill) => bill.status === "SERVED");
  const paid = tableBills.filter((bill) => bill.status === "PAID");
  const visible = tableBills.filter((bill) => filter === "ALL" || filter === bill.status);
  const locked = busyId !== null || loading || Boolean(error);

  return (
    <section className="waiter-section df-billing" aria-labelledby="df-billing-title">
      <div className="waiter-toolbar">
        <div><p className="df-billing-kicker">CHECKOUT & PAYMENTS</p><h2 id="df-billing-title">Billing &amp; Payments</h2><p>{selectedTable === null ? "All active dining sessions" : `Table ${selectedTable}`} · Per-order billing</p></div>
        <button type="button" disabled={busyId !== null} onClick={() => setManualRefresh((old) => old + 1)}>↻ Refresh Bills</button>
      </div>
      <div className="df-billing-summary">
        <div><span>Pending bills</span><strong>{pending.length}</strong></div>
        <div><span>Amount due</span><strong>{money(pending.reduce((sum, bill) => sum + paise(bill.total), 0) / 100)}</strong></div>
        <div><span>Paid orders</span><strong>{paid.length}</strong></div>
      </div>
      <div className="df-billing-filters">
        {(["ALL", "SERVED", "PAID"] as Filter[]).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "ALL" ? "All Bills" : value === "SERVED" ? "Pending" : "Paid"}</button>)}
      </div>
      <p className="df-billing-muted">UPI is a demonstration only. No real money is transferred. Cash payments must be recorded only after receiving the full amount.</p>
      {lastChecked && <p className="df-billing-muted">Last checked: {lastChecked}</p>}
      {loading && <p role="status" className="waiter-empty">Loading bills…</p>}
      {error && <div className="waiter-error" role="alert">{error}</div>}
      {actionError && <div className="waiter-error" role="alert">{actionError}</div>}
      {notice && <div className="waiter-notice" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></div>}
      {!loading && !error && visible.length === 0 && <div className="waiter-empty"><h3>No matching bills</h3><p>Mark an order as served to make it available for payment.</p></div>}
      <div className="df-billing-grid">
        {visible.map((bill) => (
          <article className="df-bill" key={bill.id}>
            <div className="df-bill-heading"><div><h3>Order #{bill.id}</h3><span>Table {bill.tableNumber}</span></div><span className={`df-bill-status ${bill.status === "PAID" ? "paid" : "due"}`}>{bill.status === "PAID" ? "PAID" : "UNPAID"}</span></div>
            <p className="df-billing-muted">Ordered {dateTime(bill.createdAt)}</p>
            <div className="df-bill-items">
              {bill.items.map((item) => <div className="df-bill-item" key={item.id}><div><strong>{item.name} × {item.quantity}</strong><small>{money(item.unitPrice)} each</small>{item.variant && <small>Portion: {item.variant}</small>}{Array.isArray(item.addOns) && item.addOns.length > 0 && <small>Extras: {item.addOns.map((extra) => extra.name).join(", ")}</small>}</div><strong>{money(item.total)}</strong></div>)}
            </div>
            <dl className="df-bill-totals"><div><dt>Subtotal</dt><dd>{money(bill.subtotal)}</dd></div><div><dt>Discount</dt><dd>{money(bill.discount)}</dd></div><div><dt>GST ({bill.gstPercent}%)</dt><dd>{money(bill.tax)}</dd></div><div className="df-bill-grand"><dt>Total amount</dt><dd>{money(bill.total)}</dd></div></dl>
            {bill.status === "PAID" ? (
              <div className="df-bill-receipt"><strong>✓ Payment recorded</strong>{bill.payment ? <><span>{bill.payment.method === "UPI_SIM" ? "UPI — simulation" : "Cash"} · {money(bill.payment.amount)}</span>{bill.payment.paidAt && <small>{dateTime(bill.payment.paidAt)}</small>}{bill.payment.reference && <small>Demo reference: {bill.payment.reference}</small>}</> : <small>Payment details unavailable. Ask an administrator to check this order.</small>}</div>
            ) : bill.payment ? <p className="waiter-error">An existing payment record needs review before another payment can be recorded.</p> : (
              <><fieldset className="df-bill-methods" disabled={locked}><legend>Payment method</legend>{(["CASH", "UPI_SIM"] as Method[]).map((method) => <label key={method}><input type="radio" name={`payment-${bill.id}`} checked={(methods[bill.id] ?? "CASH") === method} onChange={() => setMethods((old) => ({ ...old, [bill.id]: method }))} />{method === "CASH" ? "Cash received" : "UPI (simulation)"}</label>)}</fieldset><button className="df-bill-pay" type="button" disabled={locked} onClick={() => void recordPayment(bill)}>{busyId === bill.id ? "Recording payment…" : (methods[bill.id] ?? "CASH") === "CASH" ? "Confirm Cash Payment" : "Simulate UPI Payment"}</button></>
            )}
            {bill.status === "PAID" && bill.payment?.status === "PAID" && <ReceiptDownload token={token} orderId={bill.id} />}
          </article>
        ))}
      </div>
    </section>
  );
}
