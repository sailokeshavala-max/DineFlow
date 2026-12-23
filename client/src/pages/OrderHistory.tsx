
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./OrderHistory.css";

const API = "http://localhost:5000/api";

interface Props {
  token: string;
}

interface OrderItem {
  id: number;
  name: string;
  quantity: number;
  unitPrice: string;
  variant: string | null;
  addOns: {
    name: string;
  }[];
  total: string;
}

interface Payment {
  method: string;
  status: string;
  amount: string;
  reference: string | null;
  paidAt: string | null;
}

interface HistoricalOrder {
  id: number;
  tableNumber: number;
  status: string;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  note: string | null;
  createdAt: string;
  sessionStatus: "ACTIVE" | "CLOSED";
  sessionOpenedAt: string;
  sessionClosedAt: string | null;
  receiptAvailable: boolean;
  items: OrderItem[];
  payment: Payment | null;
}

interface HistoryData {
  orders: HistoricalOrder[];

  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

interface Filters {
  orderId: string;
  tableNumber: string;
  status: string;
  payment: string;
  from: string;
  to: string;
}

const emptyFilters: Filters = {
  orderId: "",
  tableNumber: "",
  status: "",
  payment: "",
  from: "",
  to: "",
};

function currency(value: string) {
  return Number(value).toLocaleString(
    "en-IN",
    {
      style: "currency",
      currency: "INR",
    }
  );
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(
    "en-IN",
    {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }
  );
}

// ==========================================
// ORDER HISTORY COMPONENT
// ==========================================

export default function OrderHistory({
  token,
}: Props) {

  const [data, setData] =
    useState<HistoryData | null>(null);

  const [draft, setDraft] =
    useState<Filters>({ ...emptyFilters });

  const [filters, setFilters] =
    useState<Filters>({ ...emptyFilters });

  const [page, setPage] =
    useState(1);

  const [refresh, setRefresh] =
    useState(0);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [expandedId, setExpandedId] =
    useState<number | null>(null);

  const [downloadingId, setDownloadingId] =
    useState<number | null>(null);

  const [receiptMessage, setReceiptMessage] =
    useState("");

  const [receiptError, setReceiptError] =
    useState("");

  // ========================================
  // LOAD ORDER HISTORY
  // ========================================

  useEffect(() => {

    const controller =
      new AbortController();

    let active = true;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    async function loadOrders() {

      try {

        const params =
          new URLSearchParams();

        params.set("page", String(page));

        for (
          const [key, value]
          of Object.entries(filters)
        ) {
          if (value.trim()) {
            params.set(key, value.trim());
          }
        }

        const response = await fetch(
          `${API}/admin-orders?${params.toString()}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
            cache: "no-store",
          }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message ||
            "Unable to load order history."
          );
        }

        if (!active) return;

        setData(result);
        setError("");

      } catch (err) {

        if (!active) return;

        setData(null);

        setError(
          controller.signal.aborted
            ? "Order history request timed out."
            : err instanceof Error
              ? err.message
              : "Unable to load orders."
        );

      } finally {

        window.clearTimeout(timeout);

        if (active) {
          setLoading(false);
        }
      }
    }

    void loadOrders();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };

  }, [token, filters, page, refresh]);

  // ========================================
  // APPLY FILTERS
  // ========================================

  function applyFilters(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (
      draft.from &&
      draft.to &&
      draft.from > draft.to
    ) {
      setError(
        "Start date must not be after end date."
      );
      return;
    }

    setError("");
    setLoading(true);
    setExpandedId(null);
    setPage(1);
    setFilters({ ...draft });
  }

  function clearFilters() {
    setDraft({ ...emptyFilters });
    setFilters({ ...emptyFilters });
    setPage(1);
    setExpandedId(null);
    setError("");
    setLoading(true);
  }

  function changePage(nextPage: number) {

    if (nextPage < 1) return;

    setLoading(true);
    setExpandedId(null);
    setPage(nextPage);
  }

  // ========================================
  // DOWNLOAD HISTORICAL RECEIPT
  // ========================================

  async function downloadReceipt(
    orderId: number
  ) {

    if (downloadingId !== null) return;

    setDownloadingId(orderId);
    setReceiptError("");
    setReceiptMessage("");

    const controller =
      new AbortController();

    const timeout = window.setTimeout(
      () => controller.abort(),
      20000
    );

    try {

      const response = await fetch(
        `${API}/invoices/orders/${orderId}`,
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

        let message =
          `Receipt unavailable (HTTP ${response.status}).`;

        if (
          response.headers
            .get("content-type")
            ?.includes("application/json")
        ) {
          const result = await response.json();

          message = result.message || message;
        }

        throw new Error(message);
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

      setReceiptMessage(
        `Receipt download started for Order #${orderId}.`
      );

    } catch (err) {

      setReceiptError(
        controller.signal.aborted
          ? "Receipt download timed out."
          : err instanceof Error
            ? err.message
            : "Unable to download receipt."
      );

    } finally {

      window.clearTimeout(timeout);
      setDownloadingId(null);

    }
  }

  // ========================================
  // ORDER HISTORY INTERFACE
  // ========================================

  return (

    <section className="oh-section">

      <div className="oh-heading">

        <div>

          <span className="oh-eyebrow">
            RESTAURANT RECORDS
          </span>

          <h2>Order History & Receipts</h2>

          <p>
            View current and completed orders,
            payment details and previous receipts.
          </p>

        </div>

        <button
          type="button"
          className="oh-secondary"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setRefresh((value) => value + 1);
          }}
        >
          Refresh Orders
        </button>

      </div>

      {/* SEARCH AND FILTERS */}

      <div className="oh-panel">

        <h3>Search & Filter Orders</h3>

        <form onSubmit={applyFilters}>

          <div className="oh-filters">

            <label>

              Order ID

              <input
                type="number"
                min={1}
                max={2147483647}
                step={1}
                placeholder="Example: 12"
                value={draft.orderId}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    orderId: event.target.value,
                  })
                }
              />

            </label>

            <label>

              Table Number

              <input
                type="number"
                min={1}
                max={9999}
                step={1}
                placeholder="Example: 2"
                value={draft.tableNumber}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    tableNumber: event.target.value,
                  })
                }
              />

            </label>

            <label>

              Order Status

              <select
                value={draft.status}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    status: event.target.value,
                  })
                }
              >

                <option value="">
                  All Order Statuses
                </option>

                {[
                  "PLACED",
                  "ACCEPTED",
                  "PREPARING",
                  "READY",
                  "SERVED",
                  "PAID",
                  "CANCELLED",
                ].map((status) => (

                  <option
                    value={status}
                    key={status}
                  >
                    {status}
                  </option>

                ))}

              </select>

            </label>

            <label>

              Payment Status

              <select
                value={draft.payment}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    payment: event.target.value,
                  })
                }
              >

                <option value="">All Payments</option>
                <option value="PAID">Paid</option>
                <option value="PENDING">Pending</option>
                <option value="FAILED">Failed</option>
                <option value="NONE">No Payment Record</option>

              </select>

            </label>

            <label>

              From Date

              <input
                type="date"
                value={draft.from}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    from: event.target.value,
                  })
                }
              />

            </label>

            <label>

              To Date

              <input
                type="date"
                value={draft.to}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    to: event.target.value,
                  })
                }
              />

            </label>

          </div>

          <p className="oh-muted">
            Date filters refer to order creation
            dates in Indian Standard Time.
          </p>

          <div className="oh-buttons">

            <button
              type="submit"
              disabled={loading}
            >
              Apply Filters
            </button>

            <button
              type="button"
              className="oh-secondary"
              disabled={loading}
              onClick={clearFilters}
            >
              Clear Filters
            </button>

          </div>

        </form>

      </div>

      {/* MESSAGES */}

      {error && (
        <div className="oh-error" role="alert">
          {error}
        </div>
      )}

      {receiptError && (
        <div className="oh-error" role="alert">
          {receiptError}
        </div>
      )}

      {receiptMessage && (
        <div className="oh-success" role="status">
          {receiptMessage}
        </div>
      )}

      {loading && (
        <p role="status">
          Loading order history...
        </p>
      )}

      {/* HISTORICAL ORDER LIST */}

      {data && !loading && (

        <div className="oh-panel">

          <div className="oh-heading">

            <div>

              <h3>Restaurant Orders</h3>

              <p>
                {data.pagination.total}
                {" "}matching orders found
              </p>

            </div>

          </div>

          <div className="oh-table-wrapper">

            <table className="oh-table">

              <thead>
                <tr>
                  <th>Order</th>
                  <th>Table</th>
                  <th>Order Status</th>
                  <th>Session</th>
                  <th>Total</th>
                  <th>Payment</th>
                  <th>Date & Time</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>

                {data.orders.map((order) => (

                  <tr key={order.id}>

                    <td>#{order.id}</td>

                    <td>Table {order.tableNumber}</td>

                    <td>

                      <span className={
                        `oh-status ${order.status.toLowerCase()}`
                      }>
                        {order.status}
                      </span>

                    </td>

                    <td>

                      <span className={
                        `oh-status ${order.sessionStatus.toLowerCase()}`
                      }>
                        {order.sessionStatus}
                      </span>

                    </td>

                    <td>{currency(order.total)}</td>

                    <td>

                      {order.payment
                        ? order.payment.method === "UPI_SIM"
                          ? `UPI Demo (${order.payment.status})`
                          : `${order.payment.method} (${order.payment.status})`
                        : "Not recorded"}

                    </td>

                    <td>
                      {formatDate(order.createdAt)}
                    </td>

                    <td>

                      <div className="oh-buttons">

                        <button
                          type="button"
                          className="oh-secondary"
                          onClick={() =>
                            setExpandedId(
                              expandedId === order.id
                                ? null
                                : order.id
                            )
                          }
                        >
                          {expandedId === order.id
                            ? "Hide Details"
                            : "View Details"}
                        </button>

                        {order.receiptAvailable && (

                          <button
                            type="button"
                            disabled={
                              downloadingId !== null
                            }
                            onClick={() =>
                              void downloadReceipt(
                                order.id
                              )
                            }
                          >
                            {downloadingId === order.id
                              ? "Preparing..."
                              : "Download PDF"}
                          </button>

                        )}

                      </div>

                    </td>

                  </tr>

                ))}

                {data.orders.length === 0 && (

                  <tr>
                    <td colSpan={8}>
                      No matching orders found.
                    </td>
                  </tr>

                )}

              </tbody>

            </table>

          </div>

          {/* EXPANDED ORDER DETAILS */}

          {data.orders
            .filter(
              (order) => order.id === expandedId
            )
            .map((order) => (

              <article
                className="oh-details"
                key={order.id}
              >

                <div className="oh-heading">

                  <div>

                    <h3>Order #{order.id} Details</h3>

                    <p>
                      Table {order.tableNumber}
                      {" · "}
                      {order.sessionStatus} session
                    </p>

                  </div>

                  <button
                    type="button"
                    className="oh-secondary"
                    onClick={() => setExpandedId(null)}
                  >
                    Close Details
                  </button>

                </div>

                <p>
                  Session opened:{" "}
                  {formatDate(order.sessionOpenedAt)}
                </p>

                {order.sessionClosedAt && (
                  <p>
                    Session closed:{" "}
                    {formatDate(order.sessionClosedAt)}
                  </p>
                )}

                <div className="oh-items">

                  {order.items.map((item) => (

                    <div
                      className="oh-item"
                      key={item.id}
                    >

                      <div>

                        <strong>{item.name}</strong>

                        <p>
                          Quantity: {item.quantity}
                          {" × "}
                          {currency(item.unitPrice)}
                        </p>

                        {item.variant && (
                          <p>Portion: {item.variant}</p>
                        )}

                        {Array.isArray(item.addOns) &&
                          item.addOns.length > 0 && (
                            <p>
                              Extras:{" "}
                              {item.addOns
                                .map((extra) => extra.name)
                                .join(", ")}
                            </p>
                        )}

                      </div>

                      <strong>
                        {currency(item.total)}
                      </strong>

                    </div>

                  ))}

                </div>

                {order.note && (
                  <p>Customer note: {order.note}</p>
                )}

                <div className="oh-totals">

                  <div>
                    <span>Subtotal</span>
                    <strong>
                      {currency(order.subtotal)}
                    </strong>
                  </div>

                  <div>
                    <span>Discount</span>
                    <strong>
                      {currency(order.discount)}
                    </strong>
                  </div>

                  <div>
                    <span>GST</span>
                    <strong>
                      {currency(order.tax)}
                    </strong>
                  </div>

                  <div className="oh-grand-total">
                    <span>Grand Total</span>
                    <strong>
                      {currency(order.total)}
                    </strong>
                  </div>

                </div>

                {order.payment && (

                  <div className="oh-payment">

                    <h4>Payment Information</h4>

                    <p>
                      Method:{" "}
                      {order.payment.method === "UPI_SIM"
                        ? "Simulated UPI"
                        : order.payment.method}
                    </p>

                    <p>
                      Status: {order.payment.status}
                    </p>

                    <p>
                      Amount:{" "}
                      {currency(order.payment.amount)}
                    </p>

                    {order.payment.paidAt && (
                      <p>
                        Recorded at:{" "}
                        {formatDate(order.payment.paidAt)}
                      </p>
                    )}

                    {order.payment.reference && (
                      <p>
                        Reference:{" "}
                        {order.payment.reference}
                      </p>
                    )}

                    {order.payment.method === "UPI_SIM" && (
                      <p className="oh-warning">
                        Demo payment only.
                        No real money was transferred.
                      </p>
                    )}

                  </div>

                )}

                {order.receiptAvailable && (

                  <button
                    type="button"
                    disabled={downloadingId !== null}
                    onClick={() =>
                      void downloadReceipt(order.id)
                    }
                  >
                    Download PDF Receipt
                  </button>

                )}

              </article>

            ))}

          {/* PAGINATION */}

          <div className="oh-pagination">

            <button
              type="button"
              className="oh-secondary"
              disabled={page <= 1}
              onClick={() =>
                changePage(page - 1)
              }
            >
              Previous
            </button>

            <span>
              Page {page} of{" "}
              {data.pagination.totalPages}
            </span>

            <button
              type="button"
              className="oh-secondary"
              disabled={
                page >= data.pagination.totalPages
              }
              onClick={() =>
                changePage(page + 1)
              }
            >
              Next
            </button>

          </div>

        </div>

      )}

    </section>
  );
}
