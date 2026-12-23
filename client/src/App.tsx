import WaiterDashboard from "./pages/WaiterDashboard";
import KitchenDashboard from "./pages/KitchenDashboard";
import CustomerMenu from "./pages/CustomerMenu";
import AdminDashboard from "./pages/AdminDashboard";
import { useState } from "react";
import type { FormEvent } from "react";
import "./App.css";

const API = "http://localhost:5000/api";

type Role = "ADMIN" | "KITCHEN" | "WAITER";

interface Staff {
  id: number;
  name: string;
  email: string;
  role: Role;
}

const dashboards = {
  ADMIN: [
    "Menu Management",
    "Staff Management",
    "Restaurant Analytics",
    "Table Management",
    "Billing",
  ],
  KITCHEN: [
    "Incoming Orders",
    "Preparing Orders",
    "Ready Orders",
  ],
  WAITER: [
    "Restaurant Tables",
    "Service Requests",
    "Serve Orders",
    "Billing",
  ],
};

function StaffApp() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [user, setUser] = useState<Staff | null>(null);
  const [token, setToken] = useState("");
  const [testMessage, setTestMessage] = useState("");

  // Staff authentication

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setLoading(true);

    try {
      const response = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email,
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Login failed");
      }

      // Verify the authenticated staff profile

      const profileResponse = await fetch(`${API}/auth/me`, {
        headers: {
          Authorization: `Bearer ${data.token}`,
        },
      });

      const profile = await profileResponse.json();

      if (!profileResponse.ok || !profile.success) {
        throw new Error("Unable to verify your account.");
      }

      setUser(profile.user);
      setToken(data.token);
      setPassword("");
      setTestMessage("");

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to server."
      );
    } finally {
      setLoading(false);
    }
  }

  // Protected endpoint testing

  async function testAccess(role: string) {
    try {
      const response = await fetch(
        `${API}/auth/${role}/check`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json();

      if (response.status === 401) {
        handleLogout();
        setError("Session expired. Please sign in again.");
        return;
      }

      setTestMessage(`${response.status}: ${data.message}`);

    } catch {
      setTestMessage("Unable to connect to backend.");
    }
  }

  // Staff logout

  function handleLogout() {
    setUser(null);
    setToken("");
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setTestMessage("");
    setError("");
  }
if (user?.role === "KITCHEN" && token) {
  return (
    <KitchenDashboard
      token={token}
      onLogout={() => {
        setToken("");
        setUser(null);
      }}
    />
  );
}
  // Staff dashboard

 if (user?.role === "ADMIN" && token) {
  return (
    <AdminDashboard
      token={token}
      onLogout={() => {
        setToken("");
        setUser(null);
      }}
    />
  );
}
  if (user?.role === "WAITER" && token) {
  return (
    <WaiterDashboard
      token={token}
      onLogout={() => {
        setToken("");
        setUser(null);
      }}
    />
  );
}
  if (user) {
    return (
      <div className="dashboard">

        <header className="dashboard-header">
          <h2>DineFlow</h2>

          <span className="role-badge">
            {user.role}
          </span>

          <button onClick={handleLogout}>
            Logout
          </button>
        </header>

        <main className="dashboard-content">

          <p className="eyebrow">STAFF WORKSPACE</p>

          <h1>Welcome, {user.name}</h1>

          <p>
            You are logged in as {user.role.toLowerCase()}.
          </p>

          <div className="dashboard-grid">
            {dashboards[user.role].map((item) => (
              <div className="feature-card" key={item}>
                <h3>{item}</h3>
                <p>Coming soon</p>
              </div>
            ))}
          </div>

          <section className="api-test">

            <h3>Role Permission Testing</h3>

            <button onClick={() => testAccess("admin")}>
              Test Admin Access
            </button>

            <button onClick={() => testAccess("kitchen")}>
              Test Kitchen Access
            </button>

            <button onClick={() => testAccess("waiter")}>
              Test Waiter Access
            </button>

            <p aria-live="polite">{testMessage}</p>

          </section>

        </main>
      </div>
    );
  }

  // Staff login page

  return (
    <div className="login-page">

      <div className="glow glow-one"></div>
      <div className="glow glow-two"></div>

      <section className="brand-section">

        <div className="brand-logo">
          🍴 DineFlow
        </div>

        <p className="eyebrow">
          RESTAURANT MANAGEMENT PLATFORM
        </p>

        <h1>
          Great food.
          <br />
          <span>Smooth operations.</span>
        </h1>

        <p className="brand-description">
          One connected workspace for managing orders,
          restaurant tables, kitchen operations,
          billing and your entire restaurant team.
        </p>

        <div className="brand-features">
          <p>✓ Real-time order management</p>
          <p>✓ Smart table management</p>
          <p>✓ Secure staff access</p>
          <p>✓ Restaurant analytics</p>
        </div>

      </section>

      <section className="login-card">

        <p className="eyebrow">STAFF PORTAL</p>

        <h2>Welcome back</h2>

        <p className="subtitle">
          Sign in to your restaurant workspace.
        </p>

        <form onSubmit={handleLogin}>

          <label htmlFor="email">
            Email address
          </label>

          <input
            id="email"
            type="email"
            placeholder="Enter your staff email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            required
          />

          <label htmlFor="password">
            Password
          </label>

          <div className="password-field">

            <input
              id="password"
              type={showPassword ? "text" : "password"}
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />

            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? "Hide" : "Show"}
            </button>

          </div>

          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="login-button"
            disabled={loading}
          >
            {loading && <span className="spinner"></span>}
            {loading ? "Signing in..." : "Sign in →"}
          </button>

        </form>

        <p className="login-footer">
          Authorized restaurant staff only
        </p>

      </section>

    </div>
  );
}

function App() {
  if (
    window.location.pathname === "/menu" ||
    window.location.pathname === "/menu/"
  ) {
    return <CustomerMenu />;
  }

  return <StaffApp />;
}

export default App;
