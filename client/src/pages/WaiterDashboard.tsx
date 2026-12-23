
import BillingPanel from "./BillingPanel (1)";
import { WaiterServiceRequests } from "./ServiceRequests";
import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import "./WaiterDashboard.css";

const SERVER = "http://localhost:5000";
const API = `${SERVER}/api`;

// ==========================================
// TYPES AND INTERFACES
// ==========================================

type OrderStatus = "READY" | "SERVED";

type TableStatus =
  | "AVAILABLE"
  | "OCCUPIED"
  | "CLEANING";

type ConnectionStatus =
  | "CONNECTING"
  | "CONNECTED"
  | "DISCONNECTED";

interface OrderItem {
  id: number;
  name: string;
  quantity: number;
  variant: string | null;

  addOns: {
    id: number;
    name: string;
    price: string;
  }[];

  instructions: string | null;
}

interface WaiterOrder {
  id: number;
  tableNumber: number;
  status: OrderStatus;
  total: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];

  statusHistory: {
    status: string;
    createdAt: string;
  }[];
}

interface RestaurantTable {
  id: number;
  number: number;
  capacity: number;
  status: TableStatus;
  isActive: boolean;
  token?: string;

  sessions?: {
    id: number;
  }[];
}

interface SessionReceipt {
  sessionId: number;
  sessionToken: string;
}

interface OpenSessionResponse {
  session: {
    id: number;
    tableNumber: number;
    openedAt: string;
  };

  sessionToken: string;
}

interface Props {
  token: string;
  onLogout: () => void;
}

type Filter = "ALL" | OrderStatus;

// ==========================================
// API ERROR HANDLING
// ==========================================

class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  token: string,
  signal?: AbortSignal,
  method = "GET"
): Promise<T> {

  const response = await fetch(
    `${API}${path}`,
    {
      method,

      headers: {
        Authorization: `Bearer ${token}`,
      },

      signal,
      cache: "no-store",
    }
  );

  if (
    !response.headers
      .get("content-type")
      ?.includes("application/json")
  ) {
    throw new ApiError(
      `Waiter API returned HTTP ${response.status} instead of JSON. Check the backend route.`,
      response.status
    );
  }

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new ApiError(
      data.message ||
        `Request failed (${response.status}).`,
      response.status
    );
  }

  return data as T;
}

// ==========================================
// FORMATTING FUNCTIONS
// ==========================================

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

function formatPrice(value: string) {
  return Number(value).toLocaleString(
    "en-IN",
    {
      style: "currency",
      currency: "INR",
    }
  );
}

// ==========================================
// WAITER DASHBOARD
// ==========================================

export default function WaiterDashboard({
  token,
  onLogout,
}: Props) {

  const [orders, setOrders] =
    useState<WaiterOrder[]>([]);

  const [tables, setTables] =
    useState<RestaurantTable[]>([]);

  const [filter, setFilter] =
    useState<Filter>("ALL");

  const [selectedTable, setSelectedTable] =
    useState<number | null>(null);

  const [connection, setConnection] =
    useState<ConnectionStatus>("CONNECTING");

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [actionError, setActionError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  const [lastUpdated, setLastUpdated] =
    useState("");

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  const [
    serviceRefreshVersion,
    setServiceRefreshVersion,
  ] = useState(0);

  const [busyId, setBusyId] =
    useState<number | null>(null);

  const [sessionBusy, setSessionBusy] =
    useState<number | null>(null);

  const [receipts, setReceipts] =
    useState<Record<number, SessionReceipt>>({});

  const busyRef = useRef(false);

  const actionRef =
    useRef<AbortController | null>(null);

  // ==========================================
  // SOCKET.IO REAL-TIME CONNECTION
  // ==========================================

  useEffect(() => {

    const socket = io(SERVER, {
      auth: {
        type: "staff",
        token,
      },

      autoConnect: false,
      forceNew: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    });

    function refresh() {
      setRefreshVersion(
        (value) => value + 1
      );
    }

    function refreshServices() {
      setServiceRefreshVersion(
        (value) => value + 1
      );
    }

    socket.on("realtime:connected", () => {
      setConnection("CONNECTED");

      refresh();
      refreshServices();
    });

    socket.on(
      "service-requests:changed",
      refreshServices
    );

    socket.on(
      "orders:changed",
      refresh
    );

    socket.on("disconnect", () => {
      setConnection("DISCONNECTED");
    });

    socket.on("connect_error", () => {
      setConnection("DISCONNECTED");
    });

    socket.io.on("reconnect_attempt", () => {
      setConnection("CONNECTING");
    });

    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
    };

  }, [token]);

  // ==========================================
  // FETCH ORDERS AND RESTAURANT TABLES
  // ==========================================

  useEffect(() => {

    if (
      busyId !== null ||
      sessionBusy !== null
    ) {
      return;
    }

    let active = true;

    let timer: number | undefined;

    const controller =
      new AbortController();

    async function load() {

      let retry = true;

      const timeout = window.setTimeout(
        () => controller.abort(),
        15000
      );

      try {

        const [orderData, tableData] =
          await Promise.all([

            request<{
              orders: WaiterOrder[];
            }>(
              "/waiter/orders",
              token,
              controller.signal
            ),

            request<{
              tables: RestaurantTable[];
            }>(
              "/waiter/tables",
              token,
              controller.signal
            ),

          ]);

        if (!active) return;

        setOrders(orderData.orders);

        setTables(tableData.tables);

        setError("");

        setLastUpdated(
          formatTime(
            new Date().toISOString()
          )
        );

      } catch (err) {

        if (!active) return;

        if (
          err instanceof ApiError &&
          [401, 403].includes(err.status)
        ) {
          retry = false;
        }

        setError(
          controller.signal.aborted
            ? "Request timed out. Refresh to retry."
            : err instanceof Error
              ? err.message
              : "Unable to load dashboard."
        );

      } finally {

        window.clearTimeout(timeout);

        if (active) {

          setLoading(false);

          if (retry) {
            timer = window.setTimeout(
              () =>
                setRefreshVersion(
                  (value) => value + 1
                ),
              5000
            );
          }
        }
      }
    }

    void load();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };

  }, [
    token,
    busyId,
    sessionBusy,
    refreshVersion,
  ]);

  useEffect(
    () => () => actionRef.current?.abort(),
    []
  );

  // ==========================================
  // MARK FOOD AS SERVED
  // ==========================================

  async function serveOrder(
    order: WaiterOrder
  ) {

    if (
      order.status !== "READY" ||
      busyRef.current
    ) {
      return;
    }

    busyRef.current = true;

    setBusyId(order.id);

    setActionError("");

    setNotice("");

    const controller =
      new AbortController();

    actionRef.current = controller;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    try {

      const data = await request<{
        order: WaiterOrder;
      }>(
        `/waiter/orders/${order.id}/serve`,
        token,
        controller.signal,
        "PATCH"
      );

      setOrders((previous) =>
        previous.map((entry) =>
          entry.id === order.id
            ? data.order
            : entry
        )
      );

      setNotice(
        `Order #${order.id} marked as served successfully.`
      );

    } catch (err) {

      setActionError(
        controller.signal.aborted
          ? "Serving confirmation timed out. Check the refreshed order status before retrying."
          : err instanceof Error
            ? err.message
            : "Unable to mark order as served."
      );

    } finally {

      window.clearTimeout(timeout);

      actionRef.current = null;

      busyRef.current = false;

      setBusyId(null);
    }
  }

  // ==========================================
  // OPEN, CLOSE AND COMPLETE DINING SESSIONS
  // ==========================================

  async function changeSession(
    table: RestaurantTable,

    operation:
      | "open"
      | "close"
      | "finish"
  ) {

    if (
      busyRef.current ||
      error ||
      !table.token ||
      !Array.isArray(table.sessions)
    ) {
      return;
    }

    if (
      operation === "open" &&
      (
        table.status !== "AVAILABLE" ||
        table.sessions.length !== 0
      )
    ) {
      return;
    }

    if (
      operation !== "open" &&
      (
        table.status !== "OCCUPIED" ||
        table.sessions.length !== 1
      )
    ) {
      return;
    }

    if (
      operation === "close" &&
      !window.confirm(
        `Close the empty dining session for Table ${table.number}? Customers will no longer be able to order using that session.`
      )
    ) {
      return;
    }

    if (
      operation === "finish" &&
      !window.confirm(
        `Finish the dining session for Table ${table.number}? Confirm guests have left, the table is ready, receipts are downloaded and all orders and requests are completed.`
      )
    ) {
      return;
    }

    busyRef.current = true;

    setSessionBusy(table.number);

    setActionError("");

    setNotice("");

    const controller =
      new AbortController();

    actionRef.current = controller;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    try {

      // ======================================
      // OPEN NEW DINING SESSION
      // ======================================

      if (operation === "open") {

        const data =
          await request<OpenSessionResponse>(
            `/sessions/open/${table.number}`,
            token,
            controller.signal,
            "POST"
          );

        if (
          !Number.isInteger(
            data.session?.id
          ) ||

          data.session.tableNumber !==
            table.number ||

          !/^[A-Za-z0-9_-]{43}$/.test(
            data.sessionToken
          )
        ) {
          throw new Error(
            "Session response was incomplete. Check the table status before retrying."
          );
        }

        setReceipts((previous) => ({
          ...previous,

          [table.number]: {
            sessionId: data.session.id,
            sessionToken: data.sessionToken,
          },
        }));

        setTables((previous) =>
          previous.map((entry) =>

            entry.id === table.id
              ? {
                  ...entry,

                  status: "OCCUPIED",

                  sessions: [
                    {
                      id: data.session.id,
                    },
                  ],
                }
              : entry

          )
        );

        setNotice(
          `Table ${table.number} session opened. Keep its dining credential private.`
        );

      } else {

        // ====================================
        // CLOSE OR FINISH DINING SESSION
        // ====================================

        const path =
          operation === "finish"
            ? `/session-completion/${table.number}/${table.sessions[0].id}/close`
            : `/sessions/close/${table.number}`;

        await request<unknown>(
          path,
          token,
          controller.signal,
          "POST"
        );

        // Remove expired dining credentials

        setReceipts((previous) => {

          const next = {
            ...previous,
          };

          delete next[table.number];

          return next;

        });

        // Change table status to AVAILABLE

        setTables((previous) =>
          previous.map((entry) =>

            entry.id === table.id
              ? {
                  ...entry,
                  status: "AVAILABLE",
                  sessions: [],
                }
              : entry

          )
        );

        setNotice(
          `Table ${table.number} session closed. The table is now available.`
        );
      }

    } catch (err) {

      setActionError(
        controller.signal.aborted
          ? "Session request timed out. Check the refreshed table status before retrying; the server may have saved the change."
          : err instanceof Error
            ? err.message
            : "Unable to change dining session."
      );

    } finally {

      window.clearTimeout(timeout);

      actionRef.current = null;

      busyRef.current = false;

      setSessionBusy(null);

      setRefreshVersion(
        (value) => value + 1
      );

    }
  }

  // ==========================================
  // COPY DINING SESSION CREDENTIAL
  // ==========================================

  async function copyCredential(
    value: string
  ) {

    try {

      await navigator.clipboard.writeText(
        value
      );

      setNotice(
        "Dining credential copied. Share it only with the guests at this table."
      );

    } catch {

      setActionError(
        "Clipboard unavailable. Select the credential field and copy it manually."
      );

    }
  }

  // ==========================================
  // TABLE AND SESSION CALCULATIONS
  // ==========================================

  const selected = tables.find(
    (table) =>
      table.number === selectedTable
  );

  const sessionFieldsReady = Boolean(
    selected?.token &&
    Array.isArray(selected.sessions)
  );

  const activeSession =
    selected?.status === "OCCUPIED" &&
    selected.sessions?.length === 1
      ? selected.sessions[0]
      : null;

  const receipt = selected
    ? receipts[selected.number]
    : undefined;

  const credential =
    activeSession &&
    receipt?.sessionId === activeSession.id
      ? receipt.sessionToken
      : null;

  const menuLink =
    selected?.token && activeSession
      ? `${window.location.origin}/menu?table=${encodeURIComponent(selected.token)}`
      : null;

  const controlsBusy =
    busyId !== null ||
    sessionBusy !== null ||
    Boolean(error);

  // ==========================================
  // DASHBOARD STATISTICS
  // ==========================================

  const ready = orders.filter(
    (order) =>
      order.status === "READY"
  ).length;

  const served = orders.filter(
    (order) =>
      order.status === "SERVED"
  ).length;

  const available = tables.filter(
    (table) =>
      table.status === "AVAILABLE"
  ).length;

  const occupied = tables.filter(
    (table) =>
      table.status === "OCCUPIED"
  ).length;

  const cleaning = tables.filter(
    (table) =>
      table.status === "CLEANING"
  ).length;

  const visibleOrders = orders.filter(
    (order) =>
      (
        filter === "ALL" ||
        order.status === filter
      ) &&

      (
        selectedTable === null ||
        order.tableNumber === selectedTable
      )
  );

  // ==========================================
  // WAITER DASHBOARD INTERFACE
  // ==========================================

  return (

    <div className="waiter-page">

      {/* HEADER */}

      <header className="waiter-header">

        <div>

          <h1>🍽️ DineFlow Waiter</h1>

          <p>
            Restaurant Service Management
          </p>

        </div>

        <div className="waiter-actions">

          <span
            className={
              error
                ? "waiter-offline"
                : "waiter-online"
            }
          >

            {error
              ? "● API connection issue"
              : loading
                ? "● Loading"
                : connection === "CONNECTED"
                  ? "● Live updates active"
                  : connection === "CONNECTING"
                    ? "● Connecting to live server"
                    : "● Polling mode active"}

          </span>

          <button
            className="waiter-logout"
            type="button"
            onClick={onLogout}
          >
            Logout
          </button>

        </div>

      </header>

      <main className="waiter-main">

        {/* WELCOME SECTION */}

        <section className="waiter-hero">

          <p className="waiter-eyebrow">
            RESTAURANT OPERATIONS
          </p>

          <h2>
            Service Dashboard
          </h2>

          <p>
            Deliver ready meals, monitor
            your tables and keep guests updated.
          </p>

        </section>

        {/* CUSTOMER SERVICE REQUESTS */}

        <WaiterServiceRequests
          token={token}
          refreshVersion={serviceRefreshVersion}
        />

        {/* STATISTICS */}

        <section
          className="waiter-stats"
          aria-label="Restaurant statistics"
        >

          <button

            type="button"

            className="waiter-stat"

            aria-pressed={
              filter === "READY"
            }

            onClick={() =>
              setFilter(
                filter === "READY"
                  ? "ALL"
                  : "READY"
              )
            }
          >

            <span>
              🍽️ Ready to Serve
            </span>

            <strong className="waiter-amber">
              {ready}
            </strong>

          </button>

          <button

            type="button"

            className="waiter-stat"

            aria-pressed={
              filter === "SERVED"
            }

            onClick={() =>
              setFilter(
                filter === "SERVED"
                  ? "ALL"
                  : "SERVED"
              )
            }
          >

            <span>
              ✅ Served Orders
            </span>

            <strong className="waiter-green">
              {served}
            </strong>

          </button>

          <div className="waiter-stat">

            <span>
              🪑 Available Tables
            </span>

            <strong className="waiter-green">
              {available}
            </strong>

          </div>

          <div className="waiter-stat">

            <span>
              👥 Occupied Tables
            </span>

            <strong className="waiter-blue">
              {occupied}
            </strong>

          </div>

        </section>

        {/* ERROR AND SUCCESS MESSAGES */}

        {error && (

          <div
            className="waiter-error"
            role="alert"
          >

            {error}

            <p>
              Check the backend or log in again
              if your staff session has expired.
            </p>

          </div>

        )}

        {actionError && (

          <div
            className="waiter-error"
            role="alert"
          >
            {actionError}
          </div>

        )}

        {notice && (

          <div
            className="waiter-notice"
            role="status"
          >

            {notice}

            <button
              type="button"
              onClick={() => setNotice("")}
            >
              Dismiss
            </button>

          </div>

        )}

        {/* ==================================
            RESTAURANT TABLE MANAGEMENT
            ================================== */}

        <section className="waiter-section">

          <div className="waiter-toolbar">

            <div>

              <h2>
                Restaurant Tables
              </h2>

              <p>
                {tables.length} active tables
                {" · "}
                {cleaning} cleaning
                {" · "}
                Select a table to filter orders.
              </p>

            </div>

            <button
              type="button"
              onClick={() =>
                setSelectedTable(null)
              }
            >
              All Tables
            </button>

          </div>

          <div className="waiter-legend">

            <span className="waiter-green">
              ● Available
            </span>

            <span className="waiter-amber">
              ● Occupied
            </span>

            <span className="waiter-blue">
              ● Cleaning
            </span>

          </div>

          <div className="waiter-table-grid">

            {tables.map((table) => (

              <button

                type="button"

                key={table.id}

                className={
                  `waiter-table ${table.status.toLowerCase()}`
                }

                aria-pressed={
                  selectedTable === table.number
                }

                onClick={() =>
                  setSelectedTable(
                    selectedTable === table.number
                      ? null
                      : table.number
                  )
                }

              >

                <span
                  className="waiter-table-icon"
                  aria-hidden="true"
                >
                  🪑
                </span>

                <strong>
                  Table {table.number}
                </strong>

                <span>
                  {table.capacity} seats
                </span>

                <span className="waiter-table-status">
                  {table.status}
                </span>

              </button>

            ))}

          </div>

          {!loading &&
            !error &&
            tables.length === 0 && (

              <p>
                No active tables found.
              </p>

          )}

          {/* ==================================
              DINING SESSION MANAGEMENT
              ================================== */}

          {selected && (

            <div className="waiter-session-panel">

              <div className="waiter-toolbar">

                <div>

                  <h2>
                    Table {selected.number}
                    {" · "}
                    Dining Session
                  </h2>

                  <p>
                    {selected.capacity} seats
                    {" · "}
                    {selected.status}
                  </p>

                </div>

              </div>

              {!sessionFieldsReady ? (

                <p className="waiter-session-help">

                  Session information is missing.
                  Update the waiter tables API
                  and refresh the dashboard.

                </p>

              ) : selected.status === "AVAILABLE" &&
                selected.sessions?.length === 0 ? (

                <>

                  <p className="waiter-session-help">

                    Open a dining session to
                    allow these guests to place orders.

                  </p>

                  <button

                    type="button"

                    className="waiter-serve"

                    disabled={controlsBusy}

                    onClick={() =>
                      void changeSession(
                        selected,
                        "open"
                      )
                    }

                  >

                    {sessionBusy === selected.number
                      ? "Opening..."
                      : "Open Dining Session"}

                  </button>

                </>

              ) : activeSession ? (

                <>

                  <p className="waiter-session-help">

                    An active dining session is available.
                    Open the customer menu in a new tab
                    without losing this waiter dashboard.

                  </p>

                  {menuLink && (

                    <a

                      className="waiter-menu-link"

                      href={menuLink}

                      target="_blank"

                      rel="noopener noreferrer"

                      referrerPolicy="no-referrer"

                    >

                      Open Customer Menu ↗

                    </a>

                  )}

                  {/* SESSION CREDENTIAL */}

                  {credential && !error ? (

                    <div className="waiter-credential">

                      <label
                        htmlFor="waiter-session-credential"
                      >
                        Dining session credential
                      </label>

                      <input

                        id="waiter-session-credential"

                        readOnly

                        value={credential}

                        autoComplete="off"

                        spellCheck={false}

                        onFocus={(event) =>
                          event.currentTarget.select()
                        }

                      />

                      <button

                        type="button"

                        onClick={() =>
                          void copyCredential(
                            credential
                          )
                        }

                      >

                        Copy Credential

                      </button>

                      <p>

                        Give this only to the guests
                        at this table.

                        Keep it until the session ends;
                        it cannot be recovered after
                        reloading this page.

                      </p>

                    </div>

                  ) : (

                    <p className="waiter-session-help">

                      This session's credential is not
                      available in this tab.

                      Use the credential issued when
                      it was opened.

                      The database stores only its hash.

                    </p>

                  )}

                  {/* CLOSE UNUSED SESSION */}

                  <button

                    type="button"

                    className="waiter-close-session"

                    disabled={controlsBusy}

                    onClick={() =>
                      void changeSession(
                        selected,
                        "close"
                      )
                    }

                  >

                    {sessionBusy === selected.number
                      ? "Closing..."
                      : "Close Empty Session"}

                  </button>

                  <p className="waiter-session-help">

                    Use Close Empty Session only
                    for an unused session.

                  </p>

                  {/* FINISH PAID SESSION */}

                  <button

                    type="button"

                    className="waiter-serve"

                    disabled={controlsBusy}

                    onClick={() =>
                      void changeSession(
                        selected,
                        "finish"
                      )
                    }

                  >

                    {sessionBusy === selected.number
                      ? "Updating..."
                      : "Finish Session & Release Table"}

                  </button>

                  <p className="waiter-session-help">

                    All orders must be fully paid
                    and all service requests resolved.

                    Download receipts before finishing.

                    Release only after guests leave
                    and the table is ready.

                  </p>

                </>

              ) : (

                <p className="waiter-session-help">

                  This table is unavailable for
                  session changes.

                  Refresh its status or ask an
                  administrator to check it.

                </p>

              )}

            </div>

          )}

        </section>

        {/* ==================================
            SERVICE ORDERS
            ================================== */}

        <section className="waiter-section">

          <div className="waiter-toolbar">

            <div>

              <h2>

                {selectedTable === null
                  ? "Service Orders"
                  : `Table ${selectedTable} Orders`}

              </h2>

              <p>

                {visibleOrders.length}
                {" "}
                orders displayed

                {lastUpdated &&
                  ` · Last checked ${lastUpdated}`}

              </p>

            </div>

            <div className="waiter-actions">

              {(
                ["ALL", "READY", "SERVED"] as Filter[]
              ).map((value) => (

                <button

                  type="button"

                  key={value}

                  aria-pressed={
                    filter === value
                  }

                  onClick={() =>
                    setFilter(value)
                  }

                >

                  {value === "ALL"
                    ? "All Orders"
                    : value === "READY"
                      ? "Ready"
                      : "Served"}

                </button>

              ))}

              <button

                type="button"

                disabled={
                  busyId !== null ||
                  sessionBusy !== null
                }

                onClick={() =>
                  setRefreshVersion(
                    (value) => value + 1
                  )
                }

              >

                ↻ Refresh

              </button>

            </div>

          </div>

          {/* LOADING STATE */}

          {loading && (

            <p
              role="status"
              className="waiter-empty"
            >

              Loading orders and tables...

            </p>

          )}

          {/* EMPTY STATE */}

          {!loading &&
            !error &&
            visibleOrders.length === 0 && (

              <div className="waiter-empty">

                <h3>
                  No matching service orders
                </h3>

                <p>
                  Ready orders from the kitchen
                  will appear here.
                </p>

              </div>

          )}

          {/* ORDER CARDS */}

          <div className="waiter-order-grid">

            {visibleOrders.map((order) => {

              const readyAt =
                order.statusHistory?.find(
                  (entry) =>
                    entry.status === "READY"
                )?.createdAt;

              const servedAt =
                order.statusHistory?.find(
                  (entry) =>
                    entry.status === "SERVED"
                )?.createdAt;

              return (

                <article

                  className="waiter-order"

                  key={order.id}

                >

                  <div className="waiter-order-heading">

                    <div>

                      <h3>
                        Order #{order.id}
                      </h3>

                      <strong>
                        Table {order.tableNumber}
                      </strong>

                    </div>

                    <span
                      className={
                        `waiter-status ${order.status.toLowerCase()}`
                      }
                    >

                      {order.status}

                    </span>

                  </div>

                  <p className="waiter-time">

                    Ordered {formatTime(order.createdAt)}

                    {readyAt &&
                      ` · Ready ${formatTime(readyAt)}`}

                    {servedAt &&
                      ` · Served ${formatTime(servedAt)}`}

                  </p>

                  <div className="waiter-items">

                    {order.items.map((item) => (

                      <div
                        className="waiter-item"
                        key={item.id}
                      >

                        <div>

                          <strong>
                            {item.name}
                          </strong>

                          <b>
                            × {item.quantity}
                          </b>

                        </div>

                        {item.variant && (

                          <p>
                            Portion: {item.variant}
                          </p>

                        )}

                        {Array.isArray(item.addOns) &&
                          item.addOns.length > 0 && (

                            <p>

                              Extras:{" "}

                              {item.addOns
                                .map(
                                  (extra) => extra.name
                                )
                                .join(", ")}

                            </p>

                        )}

                        {item.instructions && (

                          <p className="waiter-amber">

                            Instructions:{" "}

                            {item.instructions}

                          </p>

                        )}

                      </div>

                    ))}

                  </div>

                  {order.note && (

                    <p className="waiter-note">

                      Note: {order.note}

                    </p>

                  )}

                  <div className="waiter-total">

                    <span>
                      Order total
                    </span>

                    <strong>

                      {formatPrice(order.total)}

                    </strong>

                  </div>

                  <button

                    type="button"

                    className="waiter-serve"

                    disabled={
                      order.status === "SERVED" ||
                      controlsBusy
                    }

                    onClick={() =>
                      void serveOrder(order)
                    }

                  >

                    {busyId === order.id
                      ? "Updating..."
                      : order.status === "SERVED"
                        ? "✓ Food Served"
                        : "Mark as Served"}

                  </button>

                </article>

              );

            })}

          </div>

        </section>

        {/* ==================================
            BILLING AND PDF RECEIPTS
            ================================== */}

        <BillingPanel

          token={token}

          refreshVersion={refreshVersion}

          selectedTable={selectedTable}

          onPaymentRecorded={() =>
            setRefreshVersion(
              (value) => value + 1
            )
          }

        />

      </main>

      <footer className="waiter-footer">

        DineFlow · Restaurant Service Management

      </footer>

    </div>

  );
}
