
import { useEffect, useState, useRef } from "react";
import type { FormEvent } from "react";
import "./RestaurantSettings.css";

const API =
  "http://localhost:5000/api/admin-settings";

interface Props {
  token: string;
}

interface Settings {
  id: number;
  name: string;
  gstPercent: string;
  openingHours: string | null;
  currency: string;
  updatedAt: string;
}

interface SettingsResponse {
  success: boolean;
  message?: string;
  settings: Settings;
}

// ==========================================
// API REQUEST FUNCTION
// ==========================================

async function settingsRequest(
  token: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal
): Promise<SettingsResponse> {

  const response = await fetch(API, {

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
  });

  if (
    !response.headers
      .get("content-type")
      ?.includes("application/json")
  ) {
    throw new Error(
      `Settings API returned HTTP ${response.status}.`
    );
  }

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.message || "Settings request failed."
    );
  }

  return result as SettingsResponse;
}

// ==========================================
// RESTAURANT SETTINGS COMPONENT
// ==========================================

export default function RestaurantSettings({
  token,
}: Props) {

  const [settings, setSettings] =
    useState<Settings | null>(null);

  const [name, setName] =
    useState("");

  const [openingHours, setOpeningHours] =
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

  const savingRef = useRef(false);

  const saveController =
    useRef<AbortController | null>(null);

  // ========================================
  // LOAD EXISTING SETTINGS
  // ========================================

  useEffect(() => {

    const controller =
      new AbortController();

    let active = true;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    async function loadSettings() {

      try {

        const result = await settingsRequest(
          token,
          "GET",
          undefined,
          controller.signal
        );

        if (!active) return;

        setSettings(result.settings);

        setName(result.settings.name);

        setOpeningHours(
          result.settings.openingHours ?? ""
        );

        setError("");

      } catch (err) {

        if (!active) return;

        setError(
          controller.signal.aborted
            ? "Settings request timed out."
            : err instanceof Error
              ? err.message
              : "Unable to load settings."
        );

      } finally {

        window.clearTimeout(timeout);

        if (active) {
          setLoading(false);
        }

      }
    }

    void loadSettings();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };

  }, [token, refresh]);

  useEffect(() => {

    return () => {
      saveController.current?.abort();
    };

  }, []);

  // ========================================
  // SAVE RESTAURANT SETTINGS
  // ========================================

  async function saveSettings(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (savingRef.current || loading) return;

    savingRef.current = true;

    setSaving(true);
    setError("");
    setNotice("");

    const controller =
      new AbortController();

    saveController.current = controller;

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    try {

      const result = await settingsRequest(
        token,
        "PUT",

        {
          name: name.trim(),
          openingHours: openingHours.trim(),
        },

        controller.signal
      );

      setSettings(result.settings);

      setName(result.settings.name);

      setOpeningHours(
        result.settings.openingHours ?? ""
      );

      setNotice(
        result.message ||
        "Settings saved successfully."
      );

    } catch (err) {

      setError(
        controller.signal.aborted
          ? "Save request timed out. Refresh before retrying."
          : err instanceof Error
            ? err.message
            : "Unable to save settings."
      );

    } finally {

      window.clearTimeout(timeout);

      saveController.current = null;

      savingRef.current = false;

      setSaving(false);

    }
  }

  // ========================================
  // RESET UNSAVED CHANGES
  // ========================================

  function resetSettings() {

    if (!settings) return;

    setName(settings.name);

    setOpeningHours(
      settings.openingHours ?? ""
    );

    setError("");
    setNotice("Unsaved changes discarded.");
  }

  const hasChanges = settings
    ? (
        name.trim() !== settings.name ||
        openingHours.trim() !==
          (settings.openingHours ?? "")
      )
    : true;

  const busy = loading || saving;

  function reloadSettings() {

    if (
      hasChanges &&
      settings &&
      !window.confirm(
        "Discard unsaved changes and reload settings?"
      )
    ) {
      return;
    }

    setLoading(true);
    setError("");
    setNotice("");

    setRefresh(
      (value) => value + 1
    );
  }

  // ========================================
  // RESTAURANT SETTINGS INTERFACE
  // ========================================

  return (

    <section className="rs-section">

      <div className="rs-heading">

        <div>

          <span className="rs-eyebrow">
            RESTAURANT CONFIGURATION
          </span>

          <h2>Restaurant Settings</h2>

          <p>
            Configure your restaurant information
            and view billing settings.
          </p>

        </div>

        <button
          type="button"
          className="rs-secondary"
          disabled={busy}
          onClick={reloadSettings}
        >
          Refresh Settings
        </button>

      </div>

      {error && (

        <div className="rs-error" role="alert">
          {error}
        </div>

      )}

      {notice && (

        <div className="rs-success" role="status">
          {notice}
        </div>

      )}

      {loading && (

        <p role="status">
          Loading restaurant settings...
        </p>

      )}

      {/* RESTAURANT INFORMATION */}

      <div className="rs-panel">

        <h3>General Information</h3>

        <form onSubmit={saveSettings}>

          <div className="rs-form-grid">

            <label>

              Restaurant Name

              <input
                type="text"
                value={name}
                minLength={2}
                maxLength={100}
                required
                disabled={busy}
                placeholder="Enter restaurant name"
                onChange={(event) =>
                  setName(event.target.value)
                }
              />

            </label>

            <label>

              Opening Hours

              <input
                type="text"
                value={openingHours}
                maxLength={150}
                disabled={busy}
                placeholder="10:00 AM - 10:00 PM"
                onChange={(event) =>
                  setOpeningHours(
                    event.target.value
                  )
                }
              />

            </label>

          </div>

          {/* BILLING CONFIGURATION */}

          <h3>Billing Configuration</h3>

          <div className="rs-form-grid">

            <label>

              Currency

              <input
                type="text"
                value={settings?.currency ?? ""}
                readOnly
              />

              <small>
                Indian Rupee (INR)
              </small>

            </label>

            <label>

              GST Percentage (%)

              <input
                type="text"
                value={settings?.gstPercent ?? ""}
                readOnly
              />

              <small>
                GST editing will be enabled after
                checkout tax integration.
              </small>

            </label>

          </div>

          {/* SAVE AND RESET BUTTONS */}

          <div className="rs-buttons">

            <button
              type="submit"
              disabled={
                busy || !hasChanges
              }
            >
              {saving
                ? "Saving Settings..."
                : "Save Settings"}
            </button>

            <button
              type="button"
              className="rs-secondary"
              disabled={
                busy ||
                !settings ||
                !hasChanges
              }
              onClick={resetSettings}
            >
              Reset Changes
            </button>

          </div>

          {settings && (

            <p className="rs-muted">

              Last updated:{" "}

              {new Date(
                settings.updatedAt
              ).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}

            </p>

          )}

        </form>

      </div>

      {/* SAVED RESTAURANT INFORMATION */}

      {settings && (

        <div className="rs-panel">

          <h3>Saved Restaurant Information</h3>

          <div className="rs-preview">

            <div className="rs-restaurant-icon">
              🍽️
            </div>

            <h2>{settings.name}</h2>

            <p>
              Opening Hours:{" "}
              {settings.openingHours ||
                "Not configured"}
            </p>

            <p>
              Currency: {settings.currency}
            </p>

            <p>
              GST: {settings.gstPercent}%
            </p>

            <span className="rs-saved">
              ✓ Saved Configuration
            </span>

          </div>

        </div>

      )}

    </section>

  );
}
