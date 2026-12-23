
import { useEffect, useState, useRef } from "react";
import type { FormEvent } from "react";
import "./TableManagement.css";

const API = "http://localhost:5000/api";

type TableStatus =
  | "AVAILABLE"
  | "OCCUPIED"
  | "CLEANING";

interface Props {
  token: string;
  onChanged: () => void;
}

interface RestaurantTable {
  id: number;
  number: number;
  capacity: number;
  status: TableStatus;
  isActive: boolean;
  token: string;
  createdAt: string;

  sessions: {
    id: number;
  }[];
}

interface TableChanges {
  capacity?: number;
  isActive?: boolean;
  status?: "AVAILABLE" | "CLEANING";
}

interface QRPreview {
  number: number;
  url: string;
}

// ==========================================
// API REQUEST FUNCTION
// ==========================================

async function tableRequest<T>(
  path: string,
  token: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal
): Promise<T> {

  const response = await fetch(
    `${API}/admin-tables${path}`,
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

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.message || "Table request failed."
    );
  }

  return result as T;
}

// ==========================================
// TABLE MANAGEMENT COMPONENT
// ==========================================

export default function TableManagement({
  token,
  onChanged,
}: Props) {

  const [tables, setTables] =
    useState<RestaurantTable[]>([]);

  const [number, setNumber] =
    useState("");

  const [capacity, setCapacity] =
    useState("4");

  const [editingId, setEditingId] =
    useState<number | null>(null);

  const [editCapacity, setEditCapacity] =
    useState("");

  const [filter, setFilter] =
    useState("ALL");

  const [search, setSearch] =
    useState("");

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [refresh, setRefresh] =
    useState(0);

  const [error, setError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  const [qrPreview, setQrPreview] =
    useState<QRPreview | null>(null);

  const [qrLoading, setQrLoading] =
    useState<number | null>(null);

  const qrRequestRef =
    useRef<AbortController | null>(null);

  // ========================================
  // LOAD RESTAURANT TABLES
  // ========================================

  useEffect(() => {

    const controller = new AbortController();

    let active = true;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    async function loadTables() {

      try {

        const result = await tableRequest<{
          tables: RestaurantTable[];
        }>(
          "",
          token,
          "GET",
          undefined,
          controller.signal
        );

        if (!active) return;

        setTables(result.tables);
        setError("");

      } catch (err) {

        if (!active) return;

        setError(
          controller.signal.aborted
            ? "Table request timed out."
            : err instanceof Error
              ? err.message
              : "Unable to load tables."
        );

      } finally {

        window.clearTimeout(timeout);

        if (active) {
          setLoading(false);
        }
      }
    }

    void loadTables();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };

  }, [token, refresh]);

  // Release old QR image URLs

  useEffect(() => {

    return () => {
      if (qrPreview) {
        URL.revokeObjectURL(qrPreview.url);
      }
    };

  }, [qrPreview]);

  useEffect(() => {

    return () => {
      qrRequestRef.current?.abort();
    };

  }, []);

  function reloadTables() {
    setLoading(true);
    setRefresh((value) => value + 1);
  }

  function refreshAfterChange() {
    reloadTables();
    onChanged();
  }

  // ========================================
  // CREATE NEW TABLE
  // ========================================

  async function createTable(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (loading || saving) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {

      const result = await tableRequest<{
        message: string;
      }>(
        "",
        token,
        "POST",
        {
          number: Number(number),
          capacity: Number(capacity),
        }
      );

      setNotice(result.message);
      setNumber("");
      setCapacity("4");

      refreshAfterChange();

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to create table."
      );

    } finally {

      setSaving(false);

    }
  }

  // ========================================
  // UPDATE EXISTING TABLE
  // ========================================

  async function updateTable(
    table: RestaurantTable,
    changes: TableChanges
  ) {

    if (loading || saving) return;

    setSaving(true);
    setError("");
    setNotice("");

    try {

      const result = await tableRequest<{
        message: string;
      }>(
        `/${table.id}`,
        token,
        "PATCH",
        changes
      );

      setNotice(result.message);
      setEditingId(null);

      if (changes.isActive === false) {
        setQrPreview(null);
      }

      refreshAfterChange();

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : "Unable to update table."
      );

    } finally {

      setSaving(false);

    }
  }

  // ========================================
  // GENERATE QR PREVIEW
  // ========================================

  async function previewQR(
    table: RestaurantTable
  ) {

    if (!table.isActive || qrLoading !== null) {
      return;
    }

    setQrLoading(table.number);
    setError("");

    const controller = new AbortController();

    qrRequestRef.current = controller;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    try {

      const response = await fetch(
        `${API}/tables/${table.number}/qr`,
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
          ?.includes("image/png")
      ) {
        throw new Error(
          `QR generation failed (HTTP ${response.status}).`
        );
      }

      const blob = await response.blob();

      if (controller.signal.aborted) return;

      const url = URL.createObjectURL(blob);

      setQrPreview({
        number: table.number,
        url,
      });

    } catch (err) {

      setError(
        controller.signal.aborted
          ? "QR request timed out or was cancelled."
          : err instanceof Error
            ? err.message
            : "Unable to generate QR code."
      );

    } finally {

      window.clearTimeout(timeout);
      qrRequestRef.current = null;
      setQrLoading(null);

    }
  }

  // ========================================
  // DOWNLOAD QR CODE
  // ========================================

  function downloadQR() {

    if (!qrPreview) return;

    const link = document.createElement("a");

    link.href = qrPreview.url;

    link.download =
      `DineFlow-Table-${qrPreview.number}-QR.png`;

    document.body.appendChild(link);

    link.click();
    link.remove();
  }

  // ========================================
  // STATISTICS
  // ========================================

  const activeTables = tables.filter(
    (table) => table.isActive
  );

  const available = activeTables.filter(
    (table) => table.status === "AVAILABLE"
  ).length;

  const occupied = activeTables.filter(
    (table) => table.status === "OCCUPIED"
  ).length;

  const cleaning = activeTables.filter(
    (table) => table.status === "CLEANING"
  ).length;

  const totalCapacity = activeTables.reduce(
    (total, table) =>
      total + table.capacity,
    0
  );

  const filteredTables = tables.filter(
    (table) => {

      const matchesSearch =
        String(table.number).includes(
          search.trim()
        );

      const matchesFilter =
        filter === "ALL" ||
        (
          filter === "INACTIVE" &&
          !table.isActive
        ) ||
        (
          table.isActive &&
          table.status === filter
        );

      return matchesSearch && matchesFilter;
    }
  );

  const busy =
    loading || saving || qrLoading !== null;

  // ========================================
  // TABLE MANAGEMENT INTERFACE
  // ========================================

  return (

    <section className="tm-section">

      <div className="tm-heading">

        <div>

          <span className="tm-eyebrow">
            RESTAURANT FLOOR CONTROL
          </span>

          <h2>Table & QR Management</h2>

          <p>
            Manage seating, table availability
            and customer QR codes.
          </p>

        </div>

        <button
          type="button"
          className="tm-secondary"
          disabled={busy}
          onClick={reloadTables}
        >
          Refresh Tables
        </button>

      </div>

      {error && (
        <div className="tm-error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="tm-success" role="status">
          {notice}
        </div>
      )}

      {loading && (
        <p role="status">Loading tables...</p>
      )}

      {/* STATISTICS */}

      <div className="tm-stats">

        {[
          ["Total Tables", tables.length],
          ["Available", available],
          ["Occupied", occupied],
          ["Cleaning", cleaning],
          ["Total Seats", totalCapacity],
          ["Inactive", tables.length - activeTables.length],
        ].map(([label, value]) => (

          <div key={label}>

            <span>{label}</span>

            <strong>{value}</strong>

          </div>

        ))}

      </div>

      {/* ADD NEW TABLE */}

      <div className="tm-panel">

        <h3>Add New Table</h3>

        <form
          className="tm-form"
          onSubmit={createTable}
        >

          <label>

            Table Number

            <input
              type="number"
              min={1}
              max={9999}
              step={1}
              required
              placeholder="Example: 16"
              value={number}
              onChange={(event) =>
                setNumber(event.target.value)
              }
            />

          </label>

          <label>

            Seating Capacity

            <input
              type="number"
              min={1}
              max={100}
              step={1}
              required
              value={capacity}
              onChange={(event) =>
                setCapacity(event.target.value)
              }
            />

          </label>

          <button
            type="submit"
            disabled={busy}
          >
            {saving
              ? "Processing..."
              : "Add Table"}
          </button>

        </form>

      </div>

      {/* QR CODE PREVIEW */}

      {qrPreview && (

        <div className="tm-panel tm-qr-panel">

          <h3>
            Table {qrPreview.number} — QR Code
          </h3>

          <div className="tm-qr-image">

            <img
              src={qrPreview.url}
              alt={`Customer menu QR code for Table ${qrPreview.number}`}
            />

          </div>

          <p>
            Scan this QR code to open
            the customer menu.
          </p>

          <div className="tm-buttons">

            <button
              type="button"
              onClick={downloadQR}
            >
              Download QR Code
            </button>

            <button
              type="button"
              className="tm-secondary"
              onClick={() =>
                setQrPreview(null)
              }
            >
              Close Preview
            </button>

          </div>

        </div>

      )}

      {/* ALL RESTAURANT TABLES */}

      <div className="tm-panel">

        <h3>Restaurant Tables</h3>

        <div className="tm-filters">

          <input
            aria-label="Search table number"
            placeholder="Search table number..."
            value={search}
            onChange={(event) =>
              setSearch(event.target.value)
            }
          />

          <select
            aria-label="Filter table status"
            value={filter}
            onChange={(event) =>
              setFilter(event.target.value)
            }
          >

            <option value="ALL">
              All Tables
            </option>

            <option value="AVAILABLE">
              Available
            </option>

            <option value="OCCUPIED">
              Occupied
            </option>

            <option value="CLEANING">
              Cleaning
            </option>

            <option value="INACTIVE">
              Inactive
            </option>

          </select>

        </div>

        <p>
          {filteredTables.length} tables displayed
        </p>

        <div className="tm-table-grid">

          {filteredTables.map((table) => {

            const locked =
              table.status === "OCCUPIED" ||
              table.sessions.length > 0;

            const displayStatus =
              table.isActive
                ? table.status
                : "INACTIVE";

            return (

              <article
                className={`tm-table-card ${displayStatus.toLowerCase()}`}
                key={table.id}
              >

                <div className="tm-card-top">

                  <span className="tm-table-icon">
                    🪑
                  </span>

                  <span className={`tm-status ${displayStatus.toLowerCase()}`}>
                    {displayStatus}
                  </span>

                </div>

                <h3>Table {table.number}</h3>

                <p>
                  Capacity: {table.capacity} seats
                </p>

                {locked && (
                  <p className="tm-locked">
                    Active session — changes restricted
                  </p>
                )}

                {/* EDIT CAPACITY */}

                {editingId === table.id && (

                  <form
                    className="tm-edit-form"
                    onSubmit={(event) => {

                      event.preventDefault();

                      void updateTable(table, {
                        capacity: Number(editCapacity),
                      });

                    }}
                  >

                    <label>

                      New Seating Capacity

                      <input
                        type="number"
                        min={1}
                        max={100}
                        step={1}
                        required
                        value={editCapacity}
                        onChange={(event) =>
                          setEditCapacity(
                            event.target.value
                          )
                        }
                      />

                    </label>

                    <div className="tm-buttons">

                      <button
                        type="submit"
                        disabled={busy || locked}
                      >
                        Save
                      </button>

                      <button
                        type="button"
                        className="tm-secondary"
                        onClick={() =>
                          setEditingId(null)
                        }
                      >
                        Cancel
                      </button>

                    </div>

                  </form>

                )}

                {/* TABLE ACTIONS */}

                <div className="tm-buttons">

                  <button
                    type="button"
                    className="tm-secondary"
                    disabled={busy || locked}
                    onClick={() => {

                      setEditingId(table.id);

                      setEditCapacity(
                        String(table.capacity)
                      );

                    }}
                  >
                    Edit Capacity
                  </button>

                  {table.isActive && !locked && (

                    <button
                      type="button"
                      className="tm-secondary"
                      disabled={busy}
                      onClick={() =>
                        void updateTable(table, {
                          status:
                            table.status === "CLEANING"
                              ? "AVAILABLE"
                              : "CLEANING",
                        })
                      }
                    >

                      {table.status === "CLEANING"
                        ? "Mark Available"
                        : "Mark Cleaning"}

                    </button>

                  )}

                  <button
                    type="button"
                    className={
                      table.isActive
                        ? "tm-danger"
                        : "tm-primary"
                    }

                    disabled={
                      busy ||
                      locked ||
                      (
                        table.isActive &&
                        table.status !== "AVAILABLE"
                      )
                    }

                    onClick={() => {

                      const action = table.isActive
                        ? "Deactivate"
                        : "Activate";

                      if (
                        window.confirm(
                          `${action} Table ${table.number}?`
                        )
                      ) {

                        void updateTable(table, {
                          isActive: !table.isActive,
                        });

                      }

                    }}
                  >

                    {table.isActive
                      ? "Deactivate"
                      : "Activate"}

                  </button>

                </div>

                {/* QR CODE ACTIONS */}

                {table.isActive && (

                  <div className="tm-qr-actions">

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void previewQR(table)
                      }
                    >

                      {qrLoading === table.number
                        ? "Generating..."
                        : "View QR Code"}

                    </button>

                    <a
                      href={`/menu?table=${encodeURIComponent(table.token)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open Customer Menu ↗
                    </a>

                  </div>

                )}

              </article>

            );
          })}

        </div>

        {!loading &&
          filteredTables.length === 0 && (

            <p>No matching tables found.</p>

        )}

      </div>

    </section>

  );
}
