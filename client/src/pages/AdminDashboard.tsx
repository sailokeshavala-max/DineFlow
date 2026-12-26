import AdvancedMenu from "./AdvancedMenu";
import AdminWorkspace from "./AdminWorkspace";
import StaffManagement from "./StaffManagement";
import RestaurantSettings from "./RestaurantSettings";
import { useEffect, useState } from "react";
import "./AdminDashboard.css";
import RevenueAnalytics from "./RevenueAnalytics";
import MenuManagement from "./MenuManagement";
import TableManagement from "./TableManagement";
import OrderHistory from "./OrderHistory";

const API = "http://localhost:5000/api";

interface Props {
  token: string;
  onLogout: () => void;
}

interface Statistics {
  totalTables: number;
  availableTables: number;
  occupiedTables: number;
  cleaningTables: number;
  totalOrders: number;
  activeStaff: number;
  menuItems: number;
  availableMenuItems: number;
  totalPayments: string;
  simulatedPayments: string;
}

interface RecentOrder {
  id: number;
  tableNumber: number;
  status: string;
  total: string;
  createdAt: string;
}

interface DashboardData {
  statistics: Statistics;
  recentOrders: RecentOrder[];
}

function currency(value: string | number) {
  return Number(value).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
  });
}

export default function AdminDashboard({
  token,
  onLogout,
}: Props) {

  const [data, setData] =
    useState<DashboardData | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [refresh, setRefresh] =
    useState(0);

  useEffect(() => {

    const controller = new AbortController();

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    let active = true;

    async function loadDashboard() {

      try {

        const response = await fetch(
          `${API}/admin/overview`,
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
            "Unable to load dashboard."
          );
        }

        if (active) {
          setData(result);
          setError("");
        }

      } catch (err) {

        if (active) {

          setError(
            controller.signal.aborted
              ? "Request timed out. Please refresh."
              : err instanceof Error
                ? err.message
                : "Dashboard connection failed."
          );

        }

      } finally {

        window.clearTimeout(timeout);

        if (active) {
          setLoading(false);
        }

      }
    }

    void loadDashboard();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };

  }, [token, refresh]);

  const stats = data?.statistics;

  const cards = stats
    ? [
        {
          name: "Total Tables",
          value: stats.totalTables,
          icon: "🪑",
        },
        {
          name: "Available Tables",
          value: stats.availableTables,
          icon: "✅",
        },
        {
          name: "Occupied Tables",
          value: stats.occupiedTables,
          icon: "👥",
        },
        {
          name: "Cleaning Tables",
          value: stats.cleaningTables,
          icon: "🧹",
        },
        {
          name: "Total Orders",
          value: stats.totalOrders,
          icon: "📋",
        },
        {
          name: "Active Staff",
          value: stats.activeStaff,
          icon: "👨‍🍳",
        },
        {
          name: "Menu Items",
          value: stats.menuItems,
          icon: "🍽️",
        },
        {
          name: "Available Menu Items",
          value: stats.availableMenuItems,
          icon: "🥗",
        },
        {
          name: "Recorded Payments",
          value: currency(stats.totalPayments),
          icon: "💰",
        },
        {
          name: "Simulated UPI Payments",
          value: currency(stats.simulatedPayments),
          icon: "📱",
        },
      ]
    : [];

  return (

    <div className="admin-page">

      <header className="admin-header">

        <div>
          <h1>DineFlow Admin</h1>
          <p>Restaurant Management System</p>
        </div>

        <div className="admin-actions">

          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setRefresh((value) => value + 1);
            }}
          >
            {loading ? "Loading..." : "↻ Refresh"}
          </button>

          <button
            type="button"
            onClick={onLogout}
          >
            Logout
          </button>

        </div>

      </header>

      <main className="admin-main"><AdminWorkspace>

        <section className="admin-hero">

          <span>ADMINISTRATION PORTAL</span>

          <h2>Restaurant Overview</h2>

          <p>
            Monitor restaurant operations,
            staff, orders and recorded payments.
          </p>

        </section>

        {loading && (
          <p role="status">
            Loading restaurant information...
          </p>
        )}

        {error && (
          <div
            className="admin-error"
            role="alert"
          >
            {error}
          </div>
        )}

        {data && (

          <>

            <section className="admin-grid">

              {cards.map((card) => (

                <article
                  className="admin-stat"
                  key={card.name}
                >

                  <span className="admin-icon">
                    {card.icon}
                  </span>

                  <p>{card.name}</p>

                  <strong>{card.value}</strong>

                </article>

              ))}

            </section>

            <p className="admin-muted">
              Payment figures are all-time recorded
              amounts and include simulated payments.
              They do not represent verified revenue.
            </p>

            <section className="admin-section">

              <h2>Recent Orders</h2>

              <p>Latest 10 restaurant orders</p>

              <div className="admin-table-wrapper">

                <table className="admin-table">

                  <thead>
                    <tr>
                      <th>Order ID</th>
                      <th>Table</th>
                      <th>Status</th>
                      <th>Amount</th>
                      <th>Ordered At</th>
                    </tr>
                  </thead>

                  <tbody>

                    {data.recentOrders.map((order) => (

                      <tr key={order.id}>

                        <td>#{order.id}</td>

                        <td>Table {order.tableNumber}</td>

                        <td>
                          <span
                            className={
                              `admin-status ${order.status.toLowerCase()}`
                            }
                          >
                            {order.status}
                          </span>
                        </td>

                        <td>
                          {currency(order.total)}
                        </td>

                        <td>
                          {new Date(
                            order.createdAt
                          ).toLocaleString("en-IN")}
                        </td>

                      </tr>

                    ))}

                    {data.recentOrders.length === 0 && (

                      <tr>
                        <td colSpan={5}>
                          No orders found.
                        </td>
                      </tr>

                    )}

                  </tbody>

                </table>

              </div>

            </section>

          </>

        )}
<MenuManagement
  token={token}
  onChanged={() => {
    setRefresh((value) => value + 1);
  }}
/><StaffManagement
  token={token}
  onChanged={() => {
    setRefresh((value) => value + 1);
  }}
/><TableManagement
  token={token}
  onChanged={() => {
    setRefresh((value) => value + 1);
  }}
/><OrderHistory token={token} />
<RestaurantSettings token={token} />
<RevenueAnalytics token={token} />
      <AdvancedMenu token={token} />
</AdminWorkspace></main>

      <footer className="admin-footer">
        DineFlow · Administration Portal
      </footer>

    </div>
  );
}
