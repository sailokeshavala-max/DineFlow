
import { useEffect, useState } from "react";

import {
  ChefHat,
  LayoutGrid,
  ClipboardList,
  ClipboardCheck,
  CircleCheck,
  Volume2,
  VolumeX,
  Bell,
  LogOut,
  RefreshCw,
  Clock3,
  Utensils,
  StickyNote,
  X,
} from "lucide-react";

import useKitchenRealtime from "../hooks/useKitchenRealtime";
import "./KitchenDashboard.css";

const API = "http://localhost:5000/api";

type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "READY";

type OrderFilter = OrderStatus | "ALL";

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

// ORDER CONFIGURATION

const stages = [
  {
    status: "PLACED",
    label: "New Orders",
    shortLabel: "New",
    icon: ClipboardList,
  },
  {
    status: "ACCEPTED",
    label: "Accepted",
    shortLabel: "Accepted",
    icon: ClipboardCheck,
  },
  {
    status: "PREPARING",
    label: "Preparing",
    shortLabel: "Preparing",
    icon: ChefHat,
  },
  {
    status: "READY",
    label: "Ready to Serve",
    shortLabel: "Ready",
    icon: CircleCheck,
  },
] as const;

const navigation = [
  {
    status: "ALL",
    label: "All Orders",
    shortLabel: "All",
    icon: LayoutGrid,
  },
  ...stages,
] as const;

const nextStatus: Record<
  OrderStatus,
  OrderStatus | null
> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "READY",
  READY: null,
};

const buttonLabels: Record<OrderStatus, string> = {
  PLACED: "Accept Order",
  ACCEPTED: "Start Preparing",
  PREPARING: "Mark as Ready",
  READY: "Ready for Waiter",
};

export default function KitchenDashboard({
  token,
  onLogout,
}: KitchenDashboardProps) {

  const [orders, setOrders] =
    useState<KitchenOrder[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  const [updatingId, setUpdatingId] =
    useState<number | null>(null);

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  const [selectedFilter, setSelectedFilter] =
    useState<OrderFilter>("ALL");

  // EXISTING REALTIME CONNECTION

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

  // AUTOMATIC ORDER REFRESH

  useEffect(() => {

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
            cache: "no-store",
          }
        );

        if (
          response.status === 401 ||
          response.status === 403
        ) {
          retry = false;
        }

        const data = await response.json();

        if (!response.ok || !data.success) {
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

        if (active && !controller.signal.aborted) {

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

  }, [token, updatingId, refreshVersion]);

  // UPDATE ORDER STATUS

  async function updateOrder(order: KitchenOrder) {

    const status = nextStatus[order.status];

    if (!status || updatingId !== null || error) {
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

          body: JSON.stringify({ status }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
          "Unable to update order status."
        );
      }

      setOrders(previous =>
        previous.map(entry =>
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

  // DASHBOARD CALCULATIONS

  const counts: Record<OrderFilter, number> = {
    ALL: orders.length,

    PLACED: orders.filter(
      order => order.status === "PLACED"
    ).length,

    ACCEPTED: orders.filter(
      order => order.status === "ACCEPTED"
    ).length,

    PREPARING: orders.filter(
      order => order.status === "PREPARING"
    ).length,

    READY: orders.filter(
      order => order.status === "READY"
    ).length,
  };

  const visibleOrders =
    selectedFilter === "ALL"
      ? orders
      : orders.filter(
          order => order.status === selectedFilter
        );

  const selectedTab = navigation.find(
    tab => tab.status === selectedFilter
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

  function navigate(filter: OrderFilter) {

    setSelectedFilter(filter);

    window.scrollTo({
      top: 0,
      behavior: "auto",
    });
  }

  const connectionLabel = error
    ? "Connection issue"
    : loading
      ? "Connecting"
      : connectionStatus === "CONNECTED"
        ? "Live updates active"
        : connectionStatus === "CONNECTING"
          ? "Connecting to live server"
          : "Polling mode active";

  return (

    <div className="kitchen-page">

      {/* TOP HEADER */}

      <header className="kitchen-header">

        <div className="kitchen-brand">

          <div className="kitchen-logo">
            <ChefHat size={25} strokeWidth={1.8} />
          </div>

          <div>
            <h1>DINEFLOW</h1>
            <p>KITCHEN WORKSPACE</p>
          </div>

        </div>

        <div className="kitchen-header-actions">

          <span
            className={
              error
                ? "kitchen-offline"
                : loading ||
                  connectionStatus !== "CONNECTED"
                    ? "kitchen-connecting"
                    : "kitchen-online"
            }
          >
            <span className="kitchen-status-dot" />
            {connectionLabel}
          </span>

          <button
            type="button"
            className="kitchen-sound-button"
            aria-pressed={soundEnabled}
            onClick={() => void toggleSound()}
          >

            {soundEnabled
              ? <Volume2 size={18} />
              : <VolumeX size={18} />}

            <span>
              {soundEnabled
                ? "Sound on"
                : "Enable sound"}
            </span>

          </button>

          <button
            type="button"
            className="kitchen-notification-count"
            aria-label={
              `${newOrderCount} new order notifications`
            }
            title="View new orders"
            onClick={() => navigate("PLACED")}
          >
            <Bell size={18} />
            <span>{newOrderCount}</span>
          </button>

          <button
            type="button"
            className="kitchen-logout"
            onClick={onLogout}
          >
            <LogOut size={17} />
            <span>Sign out</span>
          </button>

        </div>

      </header>

      <main className="kitchen-main">

        {/* NOTIFICATIONS */}

        {newOrderCount > 0 && (

          <div
            className="kitchen-new-order-alert"
            role="status"
          >

            <Bell
              size={25}
              className="kitchen-alert-bell"
            />

            <div>
              <h3>New customer orders</h3>

              <p>
                {newOrderCount} new order
                notification(s) received.
              </p>
            </div>

            <button
              type="button"
              className="kitchen-alert-view"
              onClick={() => navigate("PLACED")}
            >
              View orders
            </button>

            <button
              type="button"
              onClick={clearNotifications}
              aria-label="Dismiss notifications"
            >
              <X size={19} />
            </button>

          </div>

        )}

        {soundError && (
          <div className="kitchen-error" role="alert">
            {soundError}
          </div>
        )}

        {/* PAGE INTRODUCTION */}

        <section className="kitchen-welcome">

          <p className="kitchen-eyebrow">
            RESTAURANT OPERATIONS
          </p>

          <h2>
            Kitchen <span>Workspace.</span>
          </h2>

          <p>
            Manage incoming orders, prepare dishes
            and keep restaurant operations moving.
          </p>

        </section>

        {/* ORDER STATISTICS */}

        <section
          className="kitchen-statistics"
          aria-label="Order statistics"
        >

          {stages.map(stage => {

            const Icon = stage.icon;

            return (

              <button
                type="button"
                key={stage.status}
                aria-pressed={
                  selectedFilter === stage.status
                }
                className={
                  `kitchen-stat-card
                   ${stage.status.toLowerCase()}
                   ${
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

                <div className="kitchen-stat-top">

                  <span>{stage.label}</span>

                  <Icon
                    size={21}
                    strokeWidth={1.7}
                    className="kitchen-stat-icon"
                  />

                </div>

                <strong>{counts[stage.status]}</strong>

              </button>

            );
          })}

        </section>

        {/* ORDERS TOOLBAR */}

        <section className="kitchen-toolbar">

          <div>

            <h2>
              {selectedFilter === "ALL"
                ? "All Active Orders"
                : selectedTab?.label}
            </h2>

            <p>
              {visibleOrders.length} orders displayed
            </p>

          </div>

          <button
            type="button"
            className="kitchen-refresh"
            disabled={updatingId !== null}
            onClick={() =>
              setRefreshVersion(
                version => version + 1
              )
            }
          >
            <RefreshCw size={16} />
            Refresh
          </button>

        </section>

        {lastUpdated && (

          <p className="kitchen-last-updated">
            <Clock3 size={14} />

            Last updated: {lastUpdated}

            {" · "}

            Auto-refresh every 5 seconds
          </p>

        )}

        {/* LOADING STATE */}

        {loading && (

          <div className="kitchen-empty" role="status">

            <div className="kitchen-spinner" />

            <h3>Loading orders...</h3>

          </div>

        )}

        {/* ERROR STATES */}

        {error && (

          <div className="kitchen-error" role="alert">

            {error}

            <p>
              Check your backend connection.
              If your login expired, sign in again.
            </p>

          </div>

        )}

        {actionError && (

          <div className="kitchen-error" role="alert">
            {actionError}
          </div>

        )}

        {/* EMPTY STATE */}

        {!loading &&
          !error &&
          visibleOrders.length === 0 && (

            <div className="kitchen-empty">

              <Utensils
                size={42}
                strokeWidth={1.3}
              />

              <h3>No orders available</h3>

              <p>
                Orders in this section will appear
                automatically.
              </p>

            </div>

        )}

        {/* ORDER TICKETS */}

        <section className="kitchen-order-grid">

          {visibleOrders.map(order => (

            <article
              key={order.id}
              className={
                `kitchen-order-card
                 kitchen-ticket-${order.status.toLowerCase()}`
              }
            >

              <div className="kitchen-order-heading">

                <div>

                  <p className="kitchen-ticket-label">
                    ORDER TICKET
                  </p>

                  <h2>
                    #{order.id}
                  </h2>

                </div>

                <div className="kitchen-ticket-meta">

                  <span className="kitchen-table-label">
                    TABLE {order.tableNumber}
                  </span>

                  <span
                    className={
                      `kitchen-status ${order.status.toLowerCase()}`
                    }
                  >
                    {order.status}
                  </span>

                </div>

              </div>

              <div className="kitchen-order-time">
                <Clock3 size={15} />

                Ordered at: {formatTime(order.createdAt)}
              </div>

              {/* FOOD ITEMS */}

              <div className="kitchen-order-items">

                {order.items.map(item => (

                  <div
                    className="kitchen-food-item"
                    key={item.id}
                  >

                    <div className="kitchen-food-heading">

                      <h3>{item.name}</h3>

                      <span>× {item.quantity}</span>

                    </div>

                    {item.variant && (
                      <p>Portion: {item.variant}</p>
                    )}

                    {Array.isArray(item.addOns) &&
                      item.addOns.length > 0 && (

                        <p className="kitchen-extras">
                          Extras:{" "}
                          {item.addOns
                            .map(extra => extra.name)
                            .join(", ")}
                        </p>

                    )}

                    {item.instructions && (

                      <p className="kitchen-instructions">
                        Instructions: {item.instructions}
                      </p>

                    )}

                  </div>

                ))}

              </div>

              {order.note && (

                <div className="kitchen-note">

                  <StickyNote size={17} />

                  <span>{order.note}</span>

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

              {/* UPDATE STATUS */}

              <button
                type="button"
                className={
                  `kitchen-action-button
                   ${order.status.toLowerCase()}`
                }
                disabled={
                  order.status === "READY" ||
                  updatingId !== null ||
                  Boolean(error)
                }
                onClick={() => void updateOrder(order)}
              >

                {order.status === "READY" && (
                  <CircleCheck size={18} />
                )}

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

      {/* FLOATING BOTTOM NAVIGATION */}

      <nav
        className="kitchen-floating-nav"
        aria-label="Kitchen order navigation"
      >

        {navigation.map(tab => {

          const Icon = tab.icon;
          const isActive = selectedFilter === tab.status;

          return (

            <button
              type="button"
              key={tab.status}
              className={
                `kitchen-nav-item
                 ${isActive ? "kitchen-nav-active" : ""}`
              }
              aria-pressed={isActive}
              aria-label={
                `${tab.label}, ${counts[tab.status]} orders`
              }
              onClick={() => navigate(tab.status)}
            >

              <div className="kitchen-nav-icon">

                <Icon
                  size={23}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />

                {counts[tab.status] > 0 && (

                  <span className="kitchen-nav-count">
                    {counts[tab.status] > 99
                      ? "99+"
                      : counts[tab.status]}
                  </span>

                )}

              </div>

              <span className="kitchen-nav-label">
                {tab.shortLabel}
              </span>

              <span className="kitchen-nav-indicator" />

            </button>

          );
        })}

      </nav>

    </div>
  );
}
