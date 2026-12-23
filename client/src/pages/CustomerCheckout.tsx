
import { CustomerServiceRequests } from "./ServiceRequests";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { io } from "socket.io-client";
import "./CustomerCheckout.css";
import "./CustomerTracking.css";

const SERVER_URL = "http://localhost:5000";
const API = `${SERVER_URL}/api`;

// ==========================================
// TYPES AND INTERFACES
// ==========================================

interface CheckoutItem {
  menuItemId: number;
  quantity: number;
  variantId: number | null;
  addOnIds: number[];
}

interface CheckoutProps {
  tableToken: string | null;
  tableNumber: number | null;
  items: CheckoutItem[];
  subtotalPaise: number;
  gstBasisPoints: number | null;
  taxPaise: number | null;
  totalPaise: number | null;
  onPlaced: () => void;
}

interface StatusHistory {
  id: number;
  status: string;
  createdAt: string;
}

interface OrderConfirmation {
  id: number;
  status: string;
  total: string;
  createdAt: string;
  updatedAt?: string;
  statusHistory?: StatusHistory[];
}

interface PendingRequest {
  body: string;
  trackingToken: string;
}

interface CheckoutQuote {
  subtotalPaise: number;
  gstBasisPoints: number;
  taxPaise: number;
  totalPaise: number;
}

// ==========================================
// ORDER TRACKING STEPS
// ==========================================

const ORDER_STEPS = [
  {
    status: "PLACED",
    label: "Order Placed",
    description: "Your order has been received.",
    icon: "📋",
  },
  {
    status: "ACCEPTED",
    label: "Order Accepted",
    description: "The kitchen accepted your order.",
    icon: "✅",
  },
  {
    status: "PREPARING",
    label: "Preparing Food",
    description: "Your food is being prepared.",
    icon: "👨‍🍳",
  },
  {
    status: "READY",
    label: "Food Ready",
    description: "Your food is ready to serve.",
    icon: "🍽️",
  },
  {
    status: "SERVED",
    label: "Food Served",
    description: "Your food has arrived.",
    icon: "🥘",
  },
  {
    status: "PAID",
    label: "Payment Completed",
    description: "Thank you for dining with us.",
    icon: "🧾",
  },
];

function formatPrice(amount: number) {
  return amount.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
  });
}

function generateRequestToken() {
  const bytes = crypto.getRandomValues(
    new Uint8Array(32)
  );

  return Array.from(bytes)
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");
}

// ==========================================
// CUSTOMER CHECKOUT COMPONENT
// ==========================================

function CustomerCheckout({
  tableToken,
  tableNumber,
  items,
  subtotalPaise,
  gstBasisPoints,
  taxPaise,
  totalPaise,
  onPlaced,
}: CheckoutProps) {

  const dialogRef =
    useRef<HTMLDialogElement>(null);

  const pendingRequest =
    useRef<PendingRequest | null>(null);

  const busyRef = useRef(false);

  const [sessionToken, setSessionToken] =
    useState("");

  const [serviceCredential, setServiceCredential] =
    useState<{
      tableToken: string;
      token: string;
    } | null>(null);

  const [loading, setLoading] =
    useState(false);

  const [pendingQuote, setPendingQuote] =
    useState<CheckoutQuote | null>(null);

  const pending = pendingQuote !== null;

  const [error, setError] =
    useState("");

  const [confirmation, setConfirmation] =
    useState<OrderConfirmation | null>(null);

  const [trackingToken, setTrackingToken] =
    useState<string | null>(null);

  const [trackingError, setTrackingError] =
    useState("");

  const [lastUpdated, setLastUpdated] =
    useState("");

  const [trackingVersion, setTrackingVersion] =
    useState(0);

  // Preserve the original displayed amount
  // when retrying a pending request.

  const displaySubtotal =
    pendingQuote?.subtotalPaise ?? subtotalPaise;

  const displayGST =
    pendingQuote?.gstBasisPoints ?? gstBasisPoints;

  const displayTax =
    pendingQuote?.taxPaise ?? taxPaise;

  const displayTotal =
    pendingQuote?.totalPaise ?? totalPaise;

  const orderId = confirmation?.id;

  const trackingFinished =
    confirmation?.status === "PAID" ||
    confirmation?.status === "CANCELLED";

  const [liveConnection, setLiveConnection] =
    useState<{
      orderId: number;
      status: "CONNECTED" | "DISCONNECTED";
    } | null>(null);

  const liveConnected =
    liveConnection?.orderId === orderId &&
    liveConnection?.status === "CONNECTED" &&
    !trackingFinished;

  // ==========================================
  // SOCKET.IO LIVE ORDER TRACKING
  // ==========================================

  useEffect(() => {

    if (
      !orderId ||
      !trackingToken ||
      trackingFinished
    ) return;

    const socket = io(SERVER_URL, {
      auth: {
        type: "customer",
        orderId,
        trackingToken,
      },

      autoConnect: false,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
      forceNew: true,
    });

    function refreshOrder() {
      setTrackingVersion(
        (version) => version + 1
      );
    }

    function onReady() {

      if (!orderId) return;

      setLiveConnection({
        orderId,
        status: "CONNECTED",
      });

      console.log(
        "Customer Socket.IO connected"
      );

      refreshOrder();
    }

    function onStatusUpdated() {

      console.log(
        "Customer order status notification received"
      );

      refreshOrder();
    }

    function onUnavailable() {

      if (!orderId) return;

      setLiveConnection({
        orderId,
        status: "DISCONNECTED",
      });
    }

    socket.on(
      "realtime:connected",
      onReady
    );

    socket.on(
      "order:status-updated",
      onStatusUpdated
    );

    socket.on(
      "connect_error",
      onUnavailable
    );

    socket.on(
      "disconnect",
      onUnavailable
    );

    socket.connect();

    return () => {

      socket.off(
        "realtime:connected",
        onReady
      );

      socket.off(
        "order:status-updated",
        onStatusUpdated
      );

      socket.off(
        "connect_error",
        onUnavailable
      );

      socket.off(
        "disconnect",
        onUnavailable
      );

      socket.disconnect();

    };

  }, [
    orderId,
    trackingToken,
    trackingFinished,
  ]);

  // ==========================================
  // AUTOMATIC ORDER TRACKING
  // ==========================================

  useEffect(() => {

    if (!orderId || !trackingToken) return;

    let active = true;

    let timer: number | undefined;

    let requestController:
      AbortController | undefined;

    async function trackOrder() {

      let finished = false;

      const controller =
        new AbortController();

      requestController = controller;

      const timeout = window.setTimeout(
        () => controller.abort(),
        15000
      );

      try {

        const response = await fetch(
          `${API}/order-tracking`,
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json",
            },

            body: JSON.stringify({
              orderId,
              trackingToken,
            }),

            cache: "no-store",
            signal: controller.signal,
          }
        );

        const contentType =
          response.headers.get("content-type") || "";

        if (
          !contentType.toLowerCase()
            .includes("application/json")
        ) {

          if (response.status === 404) {
            finished = true;
          }

          throw new Error(
            `Tracking API returned HTTP ${response.status} instead of JSON. ` +
            "Check the POST /api/order-tracking route in server.ts."
          );
        }

        const data = await response.json();

        if (!response.ok || !data.success) {

          if (
            [400, 401, 403, 404].includes(
              response.status
            )
          ) {
            finished = true;
          }

          throw new Error(
            `Tracking API HTTP ${response.status}: ` +
            (
              typeof data.message === "string"
                ? data.message
                : "Unable to track order."
            )
          );
        }

        if (
          !data.order ||
          data.order.id !== orderId ||
          (
            !ORDER_STEPS.some(
              (step) =>
                step.status === data.order.status
            ) &&
            data.order.status !== "CANCELLED"
          )
        ) {
          throw new Error(
            "Tracking API returned invalid order details."
          );
        }

        if (!active) return;

        setConfirmation(data.order);

        setTrackingError("");

        setLastUpdated(
          new Date().toLocaleTimeString("en-IN")
        );

        finished =
          data.order.status === "PAID" ||
          data.order.status === "CANCELLED";

      } catch (err) {

        if (active) {

          setTrackingError(
            controller.signal.aborted
              ? "Tracking request timed out. Retrying automatically."
              : err instanceof Error
                ? err.message
                : "Unable to update order status."
          );

        }

      } finally {

        window.clearTimeout(timeout);

        if (active && !finished) {

          timer = window.setTimeout(
            trackOrder,
            10000
          );

        }
      }
    }

    void trackOrder();

    return () => {

      active = false;

      requestController?.abort();

      window.clearTimeout(timer);

    };

  }, [
    orderId,
    trackingToken,
    trackingVersion,
  ]);

  // ==========================================
  // CHECKOUT WINDOW
  // ==========================================

  function openCheckout() {

    if (
      totalPaise === null &&
      !pendingRequest.current
    ) {
      return;
    }

    setError("");

    dialogRef.current?.showModal();
  }

  function closeCheckout() {

    if (
      busyRef.current ||
      pendingRequest.current
    ) {
      return;
    }

    dialogRef.current?.close();
  }

  // ==========================================
  // PLACE ORDER
  // ==========================================

  async function placeOrder(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (
      !tableToken ||
      busyRef.current ||
      (
        items.length === 0 &&
        !pendingRequest.current
      )
    ) {
      return;
    }

    busyRef.current = true;

    setLoading(true);
    setError("");

    const isRetry =
      pendingRequest.current !== null;

    try {

      if (!pendingRequest.current) {

        // Verify GST settings before creating
        // a new order request.

        if (
          totalPaise === null ||
          taxPaise === null ||
          gstBasisPoints === null
        ) {
          throw new Error(
            "Restaurant tax settings are unavailable. Please retry."
          );
        }

        // Verify dining session

        const verifyResponse = await fetch(
          `${API}/sessions/verify`,
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json",
            },

            body: JSON.stringify({
              tableToken,

              sessionToken:
                sessionToken.trim(),
            }),
          }
        );

        const verified =
          await verifyResponse.json();

        if (
          !verifyResponse.ok ||
          !verified.success
        ) {

          throw new Error(
            verified.message ||
            "Invalid dining session."
          );

        }

        // Generate private tracking token

        const requestToken =
          generateRequestToken();

        // Send the GST-inclusive grand total
        // to the backend for validation.

        pendingRequest.current = {

          trackingToken: requestToken,

          body: JSON.stringify({
            tableToken,

            sessionToken:
              sessionToken.trim(),

            requestToken,

            expectedTotalPaise:
              totalPaise,

            items,
          }),

        };

        setPendingQuote({
          subtotalPaise,
          gstBasisPoints,
          taxPaise,
          totalPaise,
        });

      }

      const request =
        pendingRequest.current;

      // Submit actual order

      const response = await fetch(
        `${API}/orders`,
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: request.body,
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {

        const definiteFailure =

          !isRetry &&

          (
            response.status === 400 ||

            response.status === 401 ||

            (
              response.status === 409 &&

              data.message ===
                "Order total changed. Refresh the menu."
            )
          );

        if (definiteFailure) {

          pendingRequest.current = null;

          setPendingQuote(null);

        }

        throw new Error(
          data.message ||
          "Unable to place order."
        );

      }

      // Order successfully created

      setConfirmation(data.order);

      setServiceCredential({
        tableToken,
        token: sessionToken.trim(),
      });

      setTrackingToken(
        request.trackingToken
      );

      setTrackingError("");
      setLiveConnection(null);
      setLastUpdated("");

      pendingRequest.current = null;

      setPendingQuote(null);

      setSessionToken("");

      dialogRef.current?.close();

      // Clear cart after successful order

      onPlaced();

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to server."
      );

    } finally {

      busyRef.current = false;

      setLoading(false);

    }
  }

  // ==========================================
  // TRACKING CALCULATIONS
  // ==========================================

  const currentStep = ORDER_STEPS.findIndex(
    (step) =>
      step.status === confirmation?.status
  );

  const isCancelled =
    confirmation?.status === "CANCELLED";

  const isPaid =
    confirmation?.status === "PAID";

  // ==========================================
  // CUSTOMER INTERFACE
  // ==========================================

  return (

    <section className="checkout-section">

      {/* ORDER CONFIRMATION AND TRACKING */}

      {confirmation && (

        <div className="order-confirmation">

          <div className="confirmation-icon">
            {isCancelled ? "✕" : "✓"}
          </div>

          <h2>
            {isCancelled
              ? "Order Cancelled"
              : "Order placed successfully!"}
          </h2>

          <p>
            {isCancelled
              ? "Please contact restaurant staff."
              : "Track your order below."}
          </p>

          <div className="confirmation-details">

            <p>
              Order ID
              <strong>
                #{confirmation.id}
              </strong>
            </p>

            <p>
              Table Number
              <strong>
                {tableNumber}
              </strong>
            </p>

            <p>
              Order Status

              <strong aria-live="polite">
                {confirmation.status}
              </strong>

            </p>

            <p>
              Total Amount

              <strong>
                {formatPrice(
                  Number(confirmation.total)
                )}
              </strong>

            </p>

          </div>

          {/* ORDER PROGRESS TIMELINE */}

          {!isCancelled && (

            <div className="tracking-container">

              <h3>Track Your Order</h3>

              <p className="tracking-live">

                {isPaid

                  ? "Order completed"

                  : trackingError

                    ? "Tracking temporarily unavailable"

                    : liveConnected && lastUpdated

                      ? "● Live updates active"

                      : lastUpdated

                        ? "● Polling mode active"

                        : "Connecting to order tracking..."}

              </p>

              <div
                className="tracking-progress"
                role="progressbar"
                aria-label="Order progress"
                aria-valuemin={0}
                aria-valuemax={ORDER_STEPS.length}
                aria-valuenow={currentStep + 1}
              >

                <div
                  className="tracking-progress-fill"

                  style={{
                    width:
                      `${
                        (
                          (currentStep + 1) /
                          ORDER_STEPS.length
                        ) * 100
                      }%`,
                  }}
                />

              </div>

              <div className="tracking-timeline">

                {ORDER_STEPS.map((step, index) => {

                  const completed =
                    index <= currentStep;

                  const current =
                    index === currentStep;

                  const history =
                    confirmation.statusHistory?.find(
                      (entry) =>
                        entry.status === step.status
                    );

                  return (

                    <div

                      key={step.status}

                      className={
                        `tracking-step ${
                          completed
                            ? "tracking-completed"
                            : ""
                        } ${
                          current
                            ? "tracking-current"
                            : ""
                        }`
                      }

                    >

                      <div className="tracking-icon">
                        {step.icon}
                      </div>

                      <div className="tracking-info">

                        <h4>{step.label}</h4>

                        <p>
                          {completed
                            ? step.description
                            : "Pending"}
                        </p>

                        {history && (

                          <small>

                            {new Date(
                              history.createdAt
                            ).toLocaleTimeString("en-IN")}

                          </small>

                        )}

                      </div>

                      {completed && (

                        <span className="tracking-check">
                          ✓
                        </span>

                      )}

                    </div>

                  );

                })}

              </div>

              {!isPaid && trackingToken && (

                <button
                  type="button"
                  className="checkout-button"

                  onClick={() =>
                    setTrackingVersion(
                      (version) => version + 1
                    )
                  }
                >
                  Refresh Order Status ↻
                </button>

              )}

              {lastUpdated && (

                <p className="checkout-notice">
                  Last checked: {lastUpdated}
                </p>

              )}

            </div>

          )}

          {trackingError && (

            <div
              className="customer-error"
              role="alert"
            >
              {trackingError}
            </div>

          )}

          <button
            type="button"
            className="checkout-button"

            onClick={() =>
              window.scrollTo({
                top: 0,
                behavior: "smooth",
              })
            }
          >
            Continue Browsing
          </button>

        </div>

      )}

      {/* ======================================
          CHECKOUT CARD WITH GST
      ====================================== */}

      {(items.length > 0 || pending) && (

        <div className="checkout-card">

          <h2>Ready to order?</h2>

          <p>

            Food Subtotal:{" "}

            <strong>
              {formatPrice(
                displaySubtotal / 100
              )}
            </strong>

          </p>

          <p>

            GST
            {displayGST !== null
              ? ` (${displayGST / 100}%)`
              : ""}

            :{" "}

            <strong>

              {displayTax === null
                ? "Unavailable"
                : formatPrice(displayTax / 100)}

            </strong>

          </p>

          <p>

            Estimated Total:{" "}

            <strong
              style={{
                color: "#b7e59c",
                fontSize: "24px",
              }}
            >

              {displayTotal === null
                ? "Unavailable"
                : formatPrice(displayTotal / 100)}

            </strong>

          </p>

          <button

            type="button"

            className="checkout-button"

            disabled={
              !tableToken ||
              !tableNumber ||
              (
                totalPaise === null &&
                !pending
              )
            }

            onClick={openCheckout}

          >
            Place Order →
          </button>

          {totalPaise === null && !pending && (

            <p className="checkout-notice">

              Restaurant tax settings are
              loading or unavailable.

            </p>

          )}

          {(!tableToken || !tableNumber) && (

            <p className="checkout-notice">

              Scan a valid restaurant table
              QR code to place an order.

            </p>

          )}

        </div>

      )}

      {/* CUSTOMER SERVICE REQUESTS */}

      {tableToken && tableNumber && (

        <CustomerServiceRequests

          key={tableToken}

          tableToken={tableToken}

          tableNumber={tableNumber}

          knownCredential={
            serviceCredential?.tableToken === tableToken
              ? serviceCredential.token
              : ""
          }

        />

      )}

      {/* ======================================
          SECURE CHECKOUT DIALOG
      ====================================== */}

      <dialog

        ref={dialogRef}

        className="checkout-dialog"

        aria-labelledby="checkout-title"

        onCancel={(event) => {

          if (
            loading ||
            pendingRequest.current
          ) {
            event.preventDefault();
          }

        }}

      >

        <form onSubmit={placeOrder}>

          <div className="checkout-heading">

            <div>

              <p className="customer-eyebrow">
                SECURE CHECKOUT
              </p>

              <h2 id="checkout-title">
                Complete your order
              </h2>

              <p>Table {tableNumber}</p>

            </div>

            <button

              type="button"

              className="checkout-close"

              disabled={loading || pending}

              onClick={closeCheckout}

              aria-label="Close checkout"

            >
              ✕
            </button>

          </div>

          <label htmlFor="session-token">
            Dining session credential
          </label>

          <input

            id="session-token"

            className="checkout-input"

            type="password"

            placeholder="Enter your session credential"

            autoComplete="off"

            value={sessionToken}

            onChange={(event) =>
              setSessionToken(event.target.value)
            }

            disabled={loading || pending}

            required

          />

          <p className="checkout-notice">

            Ask your waiter for the credential
            assigned to your current table session.

          </p>

          {/* FOOD SUBTOTAL */}

          <div className="checkout-total">

            <span>Food Subtotal</span>

            <strong>

              {formatPrice(
                displaySubtotal / 100
              )}

            </strong>

          </div>

          {/* GST CALCULATION */}

          <div className="checkout-total">

            <span>

              GST

              {displayGST !== null
                ? ` (${displayGST / 100}%)`
                : ""}

            </span>

            <strong>

              {displayTax === null
                ? "Unavailable"
                : formatPrice(displayTax / 100)}

            </strong>

          </div>

          {/* GRAND TOTAL */}

          <div

            className="checkout-total"

            style={{
              borderTop: "1px solid #405246",
              paddingTop: "15px",
              marginTop: "10px",
            }}

          >

            <span>
              <strong>Grand Total</strong>
            </span>

            <strong

              style={{
                color: "#b7e59c",
                fontSize: "24px",
              }}

            >

              {displayTotal === null
                ? "Unavailable"
                : formatPrice(displayTotal / 100)}

            </strong>

          </div>

          {totalPaise === null && !pending && (

            <p className="checkout-notice">

              Restaurant tax settings are unavailable.
              Close checkout and retry loading the settings.

            </p>

          )}

          {/* ERROR MESSAGE */}

          {error && (

            <div
              className="customer-error"
              role="alert"
            >
              {error}
            </div>

          )}

          {/* RETRY PROTECTION */}

          {pending && !loading && (

            <p className="checkout-notice">

              Retry the same checkout request.

              If the issue continues, ask staff
              to verify whether your order was
              saved before refreshing the page.

            </p>

          )}

          {/* SUBMIT ORDER */}

          <button

            type="submit"

            className="checkout-button"

            disabled={
              loading ||
              (
                totalPaise === null &&
                !pending
              )
            }

          >

            {loading

              ? "Processing your order..."

              : pending

                ? "Retry Order"

                : "Confirm & Place Order →"}

          </button>

        </form>

      </dialog>

    </section>

  );

}

export default CustomerCheckout;
