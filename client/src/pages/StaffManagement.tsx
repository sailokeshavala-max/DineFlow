
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./StaffManagement.css";

const API =
  "http://localhost:5000/api/admin-staff";

type StaffRole =
  | "ADMIN"
  | "KITCHEN"
  | "WAITER";

interface Props {
  token: string;
  onChanged: () => void;
}

interface StaffMember {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
  isActive: boolean;
  createdAt: string;
}

interface StaffForm {
  name: string;
  email: string;
  password: string;
  role: "KITCHEN" | "WAITER";
}

const emptyForm: StaffForm = {
  name: "",
  email: "",
  password: "",
  role: "WAITER",
};

// ==========================================
// API REQUEST FUNCTION
// ==========================================

async function staffRequest<T>(
  path: string,
  token: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal
): Promise<T> {

  const response = await fetch(
    `${API}${path}`,
    {
      method,

      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },

      body: body
        ? JSON.stringify(body)
        : undefined,

      signal,
      cache: "no-store",
    }
  );

  if (
    !response.headers
      .get("content-type")
      ?.includes("application/json")
  ) {
    throw new Error(
      `Staff API returned HTTP ${response.status}.`
    );
  }

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.message || "Staff request failed."
    );
  }

  return result as T;
}

// ==========================================
// STAFF MANAGEMENT COMPONENT
// ==========================================

export default function StaffManagement({
  token,
  onChanged,
}: Props) {

  const [staff, setStaff] =
    useState<StaffMember[]>([]);

  const [form, setForm] =
    useState<StaffForm>({ ...emptyForm });

  const [search, setSearch] =
    useState("");

  const [roleFilter, setRoleFilter] =
    useState("ALL");

  const [statusFilter, setStatusFilter] =
    useState("ALL");

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [error, setError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  const [refresh, setRefresh] =
    useState(0);

  const [resetId, setResetId] =
    useState<number | null>(null);

  const [newPassword, setNewPassword] =
    useState("");

  // ========================================
  // LOAD STAFF MEMBERS
  // ========================================

  useEffect(() => {

    const controller =
      new AbortController();

    let active = true;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    async function loadStaff() {

      try {

        const result =
          await staffRequest<{
            staff: StaffMember[];
          }>(
            "",
            token,
            "GET",
            undefined,
            controller.signal
          );

        if (!active) return;

        setStaff(result.staff);
        setError("");

      } catch (err) {

        if (!active) return;

        setError(
          controller.signal.aborted
            ? "Staff request timed out."
            : err instanceof Error
              ? err.message
              : "Unable to load staff."
        );

      } finally {

        window.clearTimeout(timeout);

        if (active) {
          setLoading(false);
        }
      }
    }

    void loadStaff();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };

  }, [token, refresh]);

  function reloadStaff() {
    setLoading(true);

    setRefresh(
      (value) => value + 1
    );
  }

  function refreshAfterChange() {
    reloadStaff();
    onChanged();
  }

  // ========================================
  // CREATE STAFF ACCOUNT
  // ========================================

  async function createStaff(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (saving || loading) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {

      const result =
        await staffRequest<{
          message: string;
        }>(
          "",
          token,
          "POST",
          form
        );

      setNotice(result.message);

      setForm({ ...emptyForm });

      refreshAfterChange();

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to create staff account."
      );

    } finally {
      setSaving(false);
    }
  }

  // ========================================
  // ACTIVATE OR DEACTIVATE STAFF
  // ========================================

  async function toggleStatus(
    member: StaffMember
  ) {

    if (
      saving ||
      loading ||
      member.role === "ADMIN"
    ) {
      return;
    }

    const action = member.isActive
      ? "Deactivate"
      : "Activate";

    if (
      !window.confirm(
        `${action} ${member.name}'s account?`
      )
    ) {
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {

      const result =
        await staffRequest<{
          message: string;
        }>(
          `/${member.id}/status`,
          token,
          "PATCH",
          {
            isActive: !member.isActive,
          }
        );

      setNotice(result.message);

      refreshAfterChange();

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to change account status."
      );

    } finally {
      setSaving(false);
    }
  }

  // ========================================
  // RESET STAFF PASSWORD
  // ========================================

  async function resetPassword(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (
      saving ||
      loading ||
      resetId === null
    ) {
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {

      const result =
        await staffRequest<{
          message: string;
        }>(
          `/${resetId}/password`,
          token,
          "PATCH",
          {
            password: newPassword,
          }
        );

      setNotice(result.message);

      setResetId(null);
      setNewPassword("");

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to reset password."
      );

    } finally {
      setSaving(false);
    }
  }

  // ========================================
  // STAFF STATISTICS AND FILTERS
  // ========================================

  const activeStaff = staff.filter(
    (member) => member.isActive
  ).length;

  const kitchenStaff = staff.filter(
    (member) => member.role === "KITCHEN"
  ).length;

  const waiterStaff = staff.filter(
    (member) => member.role === "WAITER"
  ).length;

  const filteredStaff = staff.filter(
    (member) => {

      const query = search
        .trim()
        .toLowerCase();

      const matchesSearch =
        member.name.toLowerCase().includes(query) ||
        member.email.toLowerCase().includes(query);

      const matchesRole =
        roleFilter === "ALL" ||
        member.role === roleFilter;

      const matchesStatus =
        statusFilter === "ALL" ||
        (
          statusFilter === "ACTIVE" &&
          member.isActive
        ) ||
        (
          statusFilter === "INACTIVE" &&
          !member.isActive
        );

      return (
        matchesSearch &&
        matchesRole &&
        matchesStatus
      );
    }
  );

  const resetMember = staff.find(
    (member) => member.id === resetId
  );

  const busy = loading || saving;

  // ========================================
  // STAFF MANAGEMENT INTERFACE
  // ========================================

  return (

    <section className="sm-section">

      <div className="sm-heading">

        <div>

          <span className="sm-eyebrow">
            EMPLOYEE CONTROL
          </span>

          <h2>Staff Management</h2>

          <p>
            Manage restaurant employees
            and their access permissions.
          </p>

        </div>

        <button
          type="button"
          className="sm-secondary"
          disabled={busy}
          onClick={reloadStaff}
        >
          Refresh Staff
        </button>

      </div>

      {error && (
        <div className="sm-error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="sm-success" role="status">
          {notice}
        </div>
      )}

      {loading && (
        <p role="status">
          Loading staff members...
        </p>
      )}

      {/* STATISTICS */}

      <div className="sm-stats">

        <div>
          <span>Total Staff</span>
          <strong>{staff.length}</strong>
        </div>

        <div>
          <span>Active Staff</span>
          <strong>{activeStaff}</strong>
        </div>

        <div>
          <span>Kitchen Staff</span>
          <strong>{kitchenStaff}</strong>
        </div>

        <div>
          <span>Waiter Staff</span>
          <strong>{waiterStaff}</strong>
        </div>

      </div>

      {/* CREATE STAFF ACCOUNT */}

      <div className="sm-panel">

        <h3>Add New Staff Member</h3>

        <form onSubmit={createStaff}>

          <div className="sm-form-grid">

            <label>

              Full Name

              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                placeholder="Enter staff name"
                value={form.name}
                onChange={(event) =>
                  setForm({
                    ...form,
                    name: event.target.value,
                  })
                }
              />

            </label>

            <label>

              Email Address

              <input
                type="email"
                required
                maxLength={254}
                placeholder="staff@dineflow.test"
                value={form.email}
                onChange={(event) =>
                  setForm({
                    ...form,
                    email: event.target.value,
                  })
                }
              />

            </label>

            <label>

              Password

              <input
                type="password"
                required
                minLength={12}
                maxLength={72}
                autoComplete="new-password"
                placeholder="At least 12 characters"
                value={form.password}
                onChange={(event) =>
                  setForm({
                    ...form,
                    password: event.target.value,
                  })
                }
              />

            </label>

            <label>

              Staff Role

              <select
                value={form.role}
                onChange={(event) =>
                  setForm({
                    ...form,

                    role: event.target.value as
                      "KITCHEN" | "WAITER",
                  })
                }
              >

                <option value="WAITER">
                  Waiter
                </option>

                <option value="KITCHEN">
                  Kitchen Staff
                </option>

              </select>

            </label>

          </div>

          <button
            type="submit"
            disabled={busy}
          >
            {saving
              ? "Processing..."
              : "Create Staff Account"}
          </button>

        </form>

      </div>

      {/* RESET PASSWORD FORM */}

      {resetMember && (

        <div
          className="sm-panel"
          id="staff-password-reset"
        >

          <h3>
            Reset Password — {resetMember.name}
          </h3>

          <p>{resetMember.email}</p>

          <form onSubmit={resetPassword}>

            <label>

              New Password

              <input
                type="password"
                required
                minLength={12}
                maxLength={72}
                autoComplete="new-password"
                placeholder="Enter new password"
                value={newPassword}
                onChange={(event) =>
                  setNewPassword(event.target.value)
                }
              />

            </label>

            <div className="sm-buttons">

              <button
                type="submit"
                disabled={busy}
              >
                Reset Password
              </button>

              <button
                type="button"
                className="sm-secondary"
                disabled={saving}
                onClick={() => {
                  setResetId(null);
                  setNewPassword("");
                }}
              >
                Cancel
              </button>

            </div>

          </form>

        </div>

      )}

      {/* STAFF MEMBERS */}

      <div className="sm-panel">

        <h3>Restaurant Staff</h3>

        <div className="sm-filters">

          <input
            aria-label="Search staff"
            placeholder="Search name or email..."
            value={search}
            onChange={(event) =>
              setSearch(event.target.value)
            }
          />

          <select
            aria-label="Filter staff roles"
            value={roleFilter}
            onChange={(event) =>
              setRoleFilter(event.target.value)
            }
          >

            <option value="ALL">
              All Roles
            </option>

            <option value="ADMIN">
              Administrator
            </option>

            <option value="KITCHEN">
              Kitchen
            </option>

            <option value="WAITER">
              Waiter
            </option>

          </select>

          <select
            aria-label="Filter account status"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value)
            }
          >

            <option value="ALL">
              All Status
            </option>

            <option value="ACTIVE">
              Active
            </option>

            <option value="INACTIVE">
              Inactive
            </option>

          </select>

        </div>

        <p>
          {filteredStaff.length} staff members found
        </p>

        <div className="sm-staff-grid">

          {filteredStaff.map((member) => (

            <article
              className="sm-staff-card"
              key={member.id}
            >

              <div className="sm-card-top">

                <div className="sm-avatar">

                  {member.name
                    .charAt(0)
                    .toUpperCase()}

                </div>

                <span
                  className={
                    member.isActive
                      ? "sm-active"
                      : "sm-inactive"
                  }
                >
                  {member.isActive
                    ? "● Active"
                    : "● Inactive"}
                </span>

              </div>

              <h3>{member.name}</h3>

              <p>{member.email}</p>

              <span
                className={
                  `sm-role ${member.role.toLowerCase()}`
                }
              >

                {member.role}

              </span>

              <p className="sm-joined">

                Joined:{" "}

                {new Date(
                  member.createdAt
                ).toLocaleDateString("en-IN")}

              </p>

              {member.role === "ADMIN" ? (

                <p className="sm-protected">
                  Protected administrator account
                </p>

              ) : (

                <div className="sm-buttons">

                  <button
                    type="button"
                    className={
                      member.isActive
                        ? "sm-danger"
                        : "sm-primary"
                    }
                    disabled={busy}
                    onClick={() =>
                      void toggleStatus(member)
                    }
                  >

                    {member.isActive
                      ? "Deactivate"
                      : "Activate"}

                  </button>

                  <button
                    type="button"
                    className="sm-secondary"
                    disabled={busy}
                    onClick={() => {

                      setResetId(member.id);
                      setNewPassword("");

                    }}
                  >
                    Reset Password
                  </button>

                </div>

              )}

            </article>

          ))}

        </div>

        {!loading &&
          filteredStaff.length === 0 && (

            <p>No matching staff members found.</p>

        )}

      </div>

    </section>
  );
}
