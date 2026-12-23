
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./RevenueAnalytics.css";

const API =
  "http://localhost:5000/api/admin-analytics";

const DAY = 86400000;
const IST_OFFSET = 19800000;

interface Props {
  token: string;
}

interface DateRange {
  from: string;
  to: string;
}

interface DailySale {
  date: string;
  orders: number;
  cash: string;
  upi: string;
  total: string;
}

interface Bestseller {
  menuItemId: number;
  name: string;
  quantity: number;
  total: string;
}

interface AnalyticsData {
  range: DateRange;

  statistics: {
    recordedSales: string;
    paidOrders: number;
    averageOrderValue: string;
    cashSales: string;
    simulatedUPI: string;
  };

  daily: DailySale[];
  bestsellers: Bestseller[];
}

type Preset =
  | "TODAY"
  | "WEEK"
  | "MONTH"
  | "THIS_MONTH";

// ==========================================
// HELPER FUNCTIONS
// ==========================================

function currency(value: string | number) {
  return Number(value).toLocaleString(
    "en-IN",
    {
      style: "currency",
      currency: "INR",
    }
  );
}

function getRange(preset: Preset): DateRange {

  const today = new Date(
    Date.now() + IST_OFFSET
  ).toISOString().slice(0, 10);

  const midnight = new Date(
    `${today}T00:00:00Z`
  );

  let from = today;

  if (preset === "WEEK") {
    from = new Date(
      midnight.getTime() - 6 * DAY
    ).toISOString().slice(0, 10);
  }

  if (preset === "MONTH") {
    from = new Date(
      midnight.getTime() - 29 * DAY
    ).toISOString().slice(0, 10);
  }

  if (preset === "THIS_MONTH") {
    from = `${today.slice(0, 7)}-01`;
  }

  return {
    from,
    to: today,
  };
}

function shortDate(value: string) {
  return new Date(
    `${value}T00:00:00Z`
  ).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

// ==========================================
// REVENUE ANALYTICS COMPONENT
// ==========================================

export default function RevenueAnalytics({
  token,
}: Props) {

  const [range, setRange] =
    useState<DateRange>(
      () => getRange("WEEK")
    );

  const [draft, setDraft] =
    useState<DateRange>(
      () => getRange("WEEK")
    );

  const [preset, setPreset] =
    useState<Preset | "CUSTOM">("WEEK");

  const [data, setData] =
    useState<AnalyticsData | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [refresh, setRefresh] =
    useState(0);

  // ========================================
  // LOAD ANALYTICS FROM BACKEND
  // ========================================

  useEffect(() => {

    const controller =
      new AbortController();

    let active = true;

    const timeout = window.setTimeout(
      () => controller.abort(),
      20000
    );

    async function loadAnalytics() {

      try {

        const params = new URLSearchParams({
          from: range.from,
          to: range.to,
        });

        const response = await fetch(
          `${API}?${params.toString()}`,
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
            "Unable to load sales analytics."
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
            ? "Analytics request timed out."
            : err instanceof Error
              ? err.message
              : "Unable to load analytics."
        );

      } finally {

        window.clearTimeout(timeout);

        if (active) {
          setLoading(false);
        }

      }
    }

    void loadAnalytics();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };

  }, [token, range, refresh]);

  // ========================================
  // DATE FILTERS
  // ========================================

  function selectPreset(value: Preset) {

    const next = getRange(value);

    setPreset(value);
    setDraft(next);
    setRange({ ...next });
    setLoading(true);
    setError("");
  }

  function applyFilters(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    const days =
      (
        Date.parse(draft.to) -
        Date.parse(draft.from)
      ) / DAY + 1;

    if (
      !Number.isFinite(days) ||
      days < 1 ||
      days > 92
    ) {
      setError(
        "Select a valid date range of up to 92 days."
      );
      return;
    }

    setPreset("CUSTOM");
    setRange({ ...draft });
    setLoading(true);
    setError("");
  }

  // ========================================
  // DOWNLOAD CSV SALES REPORT
  // ========================================

  function downloadCSV() {

    if (!data || loading) return;

    const rows = [
      [
        "Date (IST)",
        "Paid Orders",
        "Cash (INR)",
        "Simulated UPI (INR)",
        "Recorded Total (INR)",
      ].join(","),

      ...data.daily.map((row) =>
        [
          row.date,
          row.orders,
          row.cash,
          row.upi,
          row.total,
        ].join(",")
      ),

      [
        "TOTAL",
        data.statistics.paidOrders,
        data.statistics.cashSales,
        data.statistics.simulatedUPI,
        data.statistics.recordedSales,
      ].join(","),
    ];

    const blob = new Blob(
      ["\uFEFF", rows.join("\r\n")],
      {
        type: "text/csv;charset=utf-8",
      }
    );

    const url = URL.createObjectURL(blob);

    const link =
      document.createElement("a");

    link.href = url;

    link.download =
      `DineFlow-Sales-${data.range.from}-to-${data.range.to}.csv`;

    document.body.appendChild(link);

    link.click();
    link.remove();

    window.setTimeout(
      () => URL.revokeObjectURL(url),
      30000
    );
  }

  // ========================================
  // CHART CALCULATIONS
  // ========================================

  const stats = data?.statistics;

  const maxSale = Math.max(
    1,
    ...(data?.daily.map(
      (row) => Number(row.total)
    ) ?? [])
  );

  const total = Number(
    stats?.recordedSales ?? 0
  );

  const cashPercent = total > 0
    ? Number(stats?.cashSales ?? 0) /
      total * 100
    : 0;

  const upiPercent = total > 0
    ? Number(stats?.simulatedUPI ?? 0) /
      total * 100
    : 0;

  const maxQuantity = Math.max(
    1,
    ...(data?.bestsellers.map(
      (item) => item.quantity
    ) ?? [])
  );

  // ========================================
  // ANALYTICS INTERFACE
  // ========================================

  return (

    <section className="ra-section">

      <div className="ra-heading">

        <div>

          <span className="ra-eyebrow">
            RESTAURANT ANALYTICS
          </span>

          <h2>Sales & Performance</h2>

          <p>
            Monitor recorded sales, payments
            and popular food items.
          </p>

        </div>

        <div className="ra-buttons">

          <button
            type="button"
            className="ra-secondary"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setRefresh((value) => value + 1);
            }}
          >
            Refresh Analytics
          </button>

          <button
            type="button"
            disabled={!data || loading || Boolean(error)}
            onClick={downloadCSV}
          >
            Download CSV Report
          </button>

        </div>

      </div>

      {/* DATE FILTERS */}

      <div className="ra-panel">

        <h3>Report Period</h3>

        <div className="ra-presets">

          {([
            ["TODAY", "Today"],
            ["WEEK", "Last 7 Days"],
            ["MONTH", "Last 30 Days"],
            ["THIS_MONTH", "This Month"],
          ] as [Preset, string][]).map(
            ([value, label]) => (

              <button
                key={value}
                type="button"
                className={
                  preset === value
                    ? ""
                    : "ra-secondary"
                }
                aria-pressed={preset === value}
                disabled={loading}
                onClick={() =>
                  selectPreset(value)
                }
              >
                {label}
              </button>

            )
          )}

        </div>

        <form
          className="ra-date-form"
          onSubmit={applyFilters}
        >

          <label>

            From Date

            <input
              type="date"
              value={draft.from}
              required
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
              required
              onChange={(event) =>
                setDraft({
                  ...draft,
                  to: event.target.value,
                })
              }
            />

          </label>

          <button
            type="submit"
            disabled={loading}
          >
            Apply Filters
          </button>

        </form>

        <p className="ra-muted">
          Reports use payment dates in Indian
          Standard Time. Maximum range: 92 days.
        </p>

      </div>

      {error && (

        <div className="ra-error" role="alert">
          {error}
        </div>

      )}

      {loading && (

        <p role="status">
          Loading sales analytics...
        </p>

      )}

      {data && stats && !loading && !error && (

        <>

          {/* STATISTICS */}

          <div className="ra-stats">

            {[
              [
                "Recorded Sales",
                currency(stats.recordedSales),
                "💰",
              ],
              [
                "Paid Orders",
                stats.paidOrders,
                "📋",
              ],
              [
                "Average Order Value",
                currency(stats.averageOrderValue),
                "📊",
              ],
              [
                "Cash Payments",
                currency(stats.cashSales),
                "💵",
              ],
              [
                "Simulated UPI",
                currency(stats.simulatedUPI),
                "📱",
              ],
            ].map(([label, value, icon]) => (

              <article key={label}>

                <span className="ra-icon">
                  {icon}
                </span>

                <p>{label}</p>

                <strong>{value}</strong>

              </article>

            ))}

          </div>

          <p className="ra-muted">
            Recorded sales include simulated
            payments. These totals are not
            verified bank settlements or profit.
          </p>

          {/* DAILY SALES BAR CHART */}

          <div className="ra-panel">

            <div className="ra-heading">

              <div>

                <h3>Daily Recorded Sales</h3>

                <p>
                  {shortDate(data.range.from)}
                  {" — "}
                  {shortDate(data.range.to)}
                </p>

              </div>

              <strong className="ra-total">
                {currency(stats.recordedSales)}
              </strong>

            </div>

            <div className="ra-chart-scroll">

              <div className="ra-chart">

                {data.daily.map((row) => (

                  <div
                    className="ra-chart-column"
                    key={row.date}
                  >

                    <span className="ra-chart-value">
                      {currency(row.total)}
                    </span>

                    <div className="ra-bar-track">

                      <div
                        className="ra-bar"
                        title={
                          `${row.date}: ${currency(row.total)}`
                        }
                        style={{
                          height:
                            `${Number(row.total) / maxSale * 100}%`,
                        }}
                      />

                    </div>

                    <span className="ra-chart-date">
                      {shortDate(row.date)}
                    </span>

                  </div>

                ))}

              </div>

            </div>

          </div>

          {/* PAYMENT METHOD BREAKDOWN */}

          <div className="ra-panel">

            <h3>Payment Methods</h3>

            <div className="ra-payment-row">

              <div className="ra-payment-label">

                <span>Cash Payments</span>

                <strong>
                  {currency(stats.cashSales)}
                </strong>

              </div>

              <div className="ra-progress">

                <div
                  className="ra-progress-cash"
                  style={{
                    width: `${cashPercent}%`,
                  }}
                />

              </div>

              <p>{cashPercent.toFixed(1)}%</p>

            </div>

            <div className="ra-payment-row">

              <div className="ra-payment-label">

                <span>Simulated UPI Payments</span>

                <strong>
                  {currency(stats.simulatedUPI)}
                </strong>

              </div>

              <div className="ra-progress">

                <div
                  className="ra-progress-upi"
                  style={{
                    width: `${upiPercent}%`,
                  }}
                />

              </div>

              <p>{upiPercent.toFixed(1)}%</p>

            </div>

            <p className="ra-muted">
              Simulated UPI transactions do not
              transfer real money.
            </p>

          </div>

          {/* BESTSELLING FOOD ITEMS */}

          <div className="ra-panel">

            <h3>Top 10 Bestselling Food Items</h3>

            <p className="ra-muted">
              Ranked by quantity in paid orders.
            </p>

            {data.bestsellers.length === 0 && (

              <p>
                No paid food orders in this period.
              </p>

            )}

            {data.bestsellers.map((item, index) => (

              <article
                className="ra-bestseller"
                key={`${item.menuItemId}-${item.name}`}
              >

                <div className="ra-rank">
                  {index + 1}
                </div>

                <div className="ra-bestseller-info">

                  <div className="ra-payment-label">

                    <strong>{item.name}</strong>

                    <span>
                      {item.quantity} sold
                    </span>

                  </div>

                  <div className="ra-progress">

                    <div
                      className="ra-progress-cash"
                      style={{
                        width:
                          `${item.quantity / maxQuantity * 100}%`,
                      }}
                    />

                  </div>

                  <p>
                    Item sales: {currency(item.total)}
                  </p>

                </div>

              </article>

            ))}

          </div>

          {/* DAILY SALES REPORT TABLE */}

          <div className="ra-panel">

            <h3>Daily Sales Report</h3>

            <div className="ra-table-wrapper">

              <table className="ra-table">

                <thead>

                  <tr>
                    <th>Date</th>
                    <th>Paid Orders</th>
                    <th>Cash</th>
                    <th>Simulated UPI</th>
                    <th>Total</th>
                  </tr>

                </thead>

                <tbody>

                  {data.daily.map((row) => (

                    <tr key={row.date}>

                      <td>
                        {shortDate(row.date)}
                      </td>

                      <td>{row.orders}</td>

                      <td>
                        {currency(row.cash)}
                      </td>

                      <td>
                        {currency(row.upi)}
                      </td>

                      <td>
                        {currency(row.total)}
                      </td>

                    </tr>

                  ))}

                </tbody>

                <tfoot>

                  <tr>

                    <th>Total</th>

                    <th>{stats.paidOrders}</th>

                    <th>
                      {currency(stats.cashSales)}
                    </th>

                    <th>
                      {currency(stats.simulatedUPI)}
                    </th>

                    <th>
                      {currency(stats.recordedSales)}
                    </th>

                  </tr>

                </tfoot>

              </table>

            </div>

          </div>

        </>

      )}

    </section>

  );
}
