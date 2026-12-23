import useKitchenRealtime from "../hooks/useKitchenRealtime";
import { useEffect, useState } from "react";
import "./KitchenDashboard.css";

const API = "http://localhost:5000/api";

// ==========================================
// TYPES AND INTERFACES
// ==========================================

type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "READY";

interface AddOn {
  id: number;
  name: string;
  price: string;
}

interface OrderItem {
  id: number;
  name: string;
  quantity: number;
  variant: string | null;
  addOns: AddOn[];
  instructions: string | null;
  unitPrice: string;
  total: string;
}

interface KitchenOrder {
  id: number;
  tableNumber: number;
  status: OrderStatus;
  note: string | null;
  total: string;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
}

interface KitchenDashboardProps {
  token: string;
  onLogout: () => void;
}

// ==========================================
// ORDER STATUS CONFIGURATION
// ==========================================

const stages: {
  status: OrderStatus;
  label: string;
  icon: string;
}[] = [
  {
    status: "PLACED",
    label: "New Orders",
    icon: "📋",
  },
  {
    status: "ACCEPTED",
    label: "Accepted",
    icon: "✅",
  },
  {
    status: "PREPARING",
    label: "Preparing",
    icon: "👨‍🍳",
  },
  {
    status: "READY",
    label: "Ready to Serve",
    icon: "🍽️",
  },
];

const nextStatus: Record<
  OrderStatus,
  OrderStatus | null
> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "READY",
  READY: null,
};

const buttonLabels: Record<
  OrderStatus,
  string
> = {
  PLACED: "Accept Order",
  ACCEPTED: "Start Preparing",
  PREPARING: "Mark as Ready",
  READY: "Ready for Waiter ✓",
};

// ==========================================
// KITCHEN DASHBOARD COMPONENT
// ==========================================

function KitchenDashboard({
  token,
  onLogout,
}: KitchenDashboardProps) {

  const [orders, setOrders] =
    useState<KitchenOrder[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [actionError, setActionError] =
    useState("");

  const [lastUpdated, setLastUpdated] =
    useState("");

  const [updatingId, setUpdatingId] =
    useState<number | null>(null);

  const [refreshVersion, setRefreshVersion] =
    useState(0);

    const {
  connectionStatus,
  soundEnabled,
  newOrderCount,
  soundError,
  toggleSound,
  clearNotifications,
} = useKitchenRealtime(
  token,
  setRefreshVersion
);

  const [selectedFilter, setSelectedFilter] =
    useState<OrderStatus | "ALL">("ALL");

  // ==========================================
  // FETCH KITCHEN ORDERS AUTOMATICALLY
  // ==========================================

  useEffect(() => {

    // Pause polling during a status update

    if (updatingId !== null) return;

    const controller = new AbortController();

    let active = true;

    let timer: number | undefined;

    async function loadOrders() {

      let retry = true;

      try {

        const response = await fetch(
          `${API}/kitchen/orders`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },

            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {

          if (
            response.status === 401 ||
            response.status === 403
          ) {
            retry = false;
          }

          throw new Error(
            data.message ||
              "Unable to retrieve kitchen orders."
          );

        }

        if (!active) return;

        setOrders(data.orders);

        setError("");

        setLastUpdated(
          new Date().toLocaleTimeString("en-IN")
        );

      } catch (err) {

        if (
          active &&
          !controller.signal.aborted
        ) {

          setError(
            err instanceof Error
              ? err.message
              : "Unable to connect to server."
          );

        }

      } finally {

        if (active) {

          setLoading(false);

          if (retry) {
            timer = window.setTimeout(
              loadOrders,
              5000
            );
          }

        }

      }
    }

    void loadOrders();

    return () => {

      active = false;

      controller.abort();

      window.clearTimeout(timer);

    };

  }, [
    token,
    updatingId,
    refreshVersion,
  ]);

  // ==========================================
  // UPDATE ORDER STATUS
  // ==========================================

  async function updateOrder(
    order: KitchenOrder
  ) {

    const status = nextStatus[order.status];

    if (
      !status ||
      updatingId !== null
    ) {
      return;
    }

    setUpdatingId(order.id);

    setActionError("");

    try {

      const response = await fetch(
        `${API}/kitchen/orders/${order.id}/status`,
        {
          method: "PATCH",

          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },

          body: JSON.stringify({
            status,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {

        throw new Error(
          data.message ||
            "Unable to update order status."
        );

      }

      // Update the dashboard immediately

      setOrders((previous) =>
        previous.map((entry) =>
          entry.id === order.id
            ? data.order
            : entry
        )
      );

      setLastUpdated(
        new Date().toLocaleTimeString("en-IN")
      );

    } catch (err) {

      setActionError(
        err instanceof Error
          ? err.message
          : "Order update failed."
      );

    } finally {

      setUpdatingId(null);

    }
  }

  // ==========================================
  // DASHBOARD CALCULATIONS
  // ==========================================

  const visibleOrders =
    selectedFilter === "ALL"
      ? orders
      : orders.filter(
          (order) =>
            order.status === selectedFilter
        );

  function formatTime(value: string) {

    return new Date(value).toLocaleTimeString(
      "en-IN",
      {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }
    );

  }

  // ==========================================
  // KITCHEN INTERFACE
  // ==========================================

  return (

    <div className="kitchen-page">

      {/* HEADER */}

      <header className="kitchen-header">

        <div>

          <h1>👨‍🍳 DineFlow Kitchen</h1>

          <p>
            Kitchen Management System
          </p>

        </div>

        <div className="kitchen-header-actions">
        <button
  type="button"
  className="kitchen-sound-button"
  aria-pressed={soundEnabled}
  onClick={() => void toggleSound()}
>
  {soundEnabled
    ? "🔊 Sound ON"
    : "🔇 Enable Sound"}
</button>

<span className="kitchen-notification-count">
  🔔 {newOrderCount}
</span>

          <span
            className={
              error
                ? "kitchen-offline"
                : "kitchen-online"
            }
          >
            {error
  ? "● Connection issue"
  : loading
    ? "● Connecting"
    : connectionStatus === "CONNECTED"
      ? "● Live updates active"
      : connectionStatus === "CONNECTING"
        ? "● Connecting to live server"
        : "● Polling mode active"}
          </span>

          <button
            className="kitchen-logout"
            onClick={onLogout}
          >
            Logout
          </button>

        </div>

      </header>

      <main className="kitchen-main">
      {newOrderCount > 0 && (
  <div
    className="kitchen-new-order-alert"
    role="status"
  >
    <span className="kitchen-alert-bell">
      🔔
    </span>

    <div>
      <h3>New Customer Order!</h3>

      <p>
        {newOrderCount} new order
        notification(s) received.
        Check your order dashboard.
      </p>
    </div>

    <button
      type="button"
      onClick={clearNotifications}
      aria-label="Dismiss notifications"
    >
      ✕
    </button>
  </div>
)}

{soundError && (
  <p className="kitchen-error">
    {soundError}
  </p>
)}

        {/* WELCOME SECTION */}

        <section className="kitchen-welcome">

          <p className="kitchen-eyebrow">
            RESTAURANT OPERATIONS
          </p>

          <h2>Kitchen Dashboard</h2>

          <p>
            Manage incoming orders and keep
            every customer updated.
          </p>

        </section>

        {/* STATISTICS */}

        <section className="kitchen-statistics">

          {stages.map((stage) => (

            <button
              type="button"
              key={stage.status}

              aria-pressed={
                selectedFilter === stage.status
              }

              className={
                `kitchen-stat-card ${
                  stage.status.toLowerCase()
                } ${
                  selectedFilter === stage.status
                    ? "kitchen-stat-active"
                    : ""
                }`
              }

              onClick={() =>
                setSelectedFilter(
                  selectedFilter === stage.status
                    ? "ALL"
                    : stage.status
                )
              }
            >

              <span className="kitchen-stat-icon">
                {stage.icon}
              </span>

              <span>
                {stage.label}
              </span>

              <strong>

                {orders.filter(
                  (order) =>
                    order.status === stage.status
                ).length}

              </strong>

            </button>

          ))}

        </section>

        {/* ORDER FILTERS */}

        <section className="kitchen-toolbar">

          <div>

            <h2>
              {selectedFilter === "ALL"
                ? "All Active Orders"
                : stages.find(
                    (stage) =>
                      stage.status === selectedFilter
                  )?.label}
            </h2>

            <p>
              {visibleOrders.length} orders displayed
            </p>

          </div>

          <div className="kitchen-toolbar-actions">

            <button
              className="kitchen-refresh"
              onClick={() =>
                setSelectedFilter("ALL")
              }
            >
              All Orders
            </button>

            <button
              className="kitchen-refresh"

              disabled={
                updatingId !== null
              }

              onClick={() =>
                setRefreshVersion(
                  (version) => version + 1
                )
              }
            >
              ↻ Refresh
            </button>

          </div>

        </section>

        {lastUpdated && (

          <p className="kitchen-last-updated">
            Last updated: {lastUpdated}
            {" · "}
            Auto-refresh every 5 seconds
          </p>

        )}

        {/* LOADING STATE */}

        {loading && (

          <div className="kitchen-empty">

            <div className="kitchen-spinner" />

            <h3>Loading orders...</h3>

          </div>

        )}

        {/* ERROR STATE */}

        {error && (

          <div
            className="kitchen-error"
            role="alert"
          >
            {error}

            <p>
              Check your backend connection.
              If your login expired, log in again.
            </p>
          </div>

        )}

        {actionError && (

          <div
            className="kitchen-error"
            role="alert"
          >
            {actionError}
          </div>

        )}

        {/* EMPTY STATE */}

        {!loading &&
          !error &&
          visibleOrders.length === 0 && (

            <div className="kitchen-empty">

              <span>🍽️</span>

              <h3>No orders available</h3>

              <p>
                Orders will appear here automatically.
              </p>

            </div>

        )}

        {/* ORDER CARDS */}

        <section className="kitchen-order-grid">

          {visibleOrders.map((order) => (

            <article
              key={order.id}
              className="kitchen-order-card"
            >

              <div className="kitchen-order-heading">

                <div>

                  <h2>Order #{order.id}</h2>

                  <p>
                    Table {order.tableNumber}
                  </p>

                </div>

                <span
                  className={
                    `kitchen-status ${
                      order.status.toLowerCase()
                    }`
                  }
                >
                  {order.status}
                </span>

              </div>

              <div className="kitchen-order-time">

                🕒 Ordered at:{" "}

                {formatTime(order.createdAt)}

              </div>

              {/* FOOD ITEMS */}

              <div className="kitchen-order-items">

                {order.items.map((item) => (

                  <div
                    className="kitchen-food-item"
                    key={item.id}
                  >

                    <div className="kitchen-food-heading">

                      <h3>{item.name}</h3>

                      <span>
                        × {item.quantity}
                      </span>

                    </div>

                    {item.variant && (

                      <p>
                        Portion: {item.variant}
                      </p>

                    )}

                    {Array.isArray(item.addOns) &&
                      item.addOns.length > 0 && (

                        <p className="kitchen-extras">

                          Extras:{" "}

                          {item.addOns
                            .map(
                              (extra) => extra.name
                            )
                            .join(", ")}

                        </p>

                    )}

                    {item.instructions && (

                      <p className="kitchen-instructions">

                        Instructions:{" "}

                        {item.instructions}

                      </p>

                    )}

                  </div>

                ))}

              </div>

              {order.note && (

                <div className="kitchen-note">
                  📝 {order.note}
                </div>

              )}

              {/* ORDER QUANTITY */}

              <div className="kitchen-order-summary">

                <span>Total quantity</span>

                <strong>

                  {order.items.reduce(
                    (total, item) =>
                      total + item.quantity,
                    0
                  )}

                </strong>

              </div>

              {/* STATUS UPDATE BUTTON */}

              <button

                className={
                  `kitchen-action-button ${
                    order.status.toLowerCase()
                  }`
                }

                disabled={
                  order.status === "READY" ||
                  updatingId !== null ||
                  Boolean(error)
                }

                onClick={() =>
                  void updateOrder(order)
                }
              >

                {updatingId === order.id
                  ? "Updating..."
                  : buttonLabels[order.status]}

              </button>

            </article>

          ))}

        </section>

      </main>

      <footer className="kitchen-footer">

        DineFlow · Kitchen Management System

      </footer>

    </div>

  );
}

export default KitchenDashboard;
