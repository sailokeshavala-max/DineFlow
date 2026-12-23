
import { useEffect, useState } from "react";

const API =
  "http://localhost:5000/api/public-settings";

interface RestaurantSettings {
  name: string;
  openingHours: string | null;
  currency: string;
  gstPercent: string;
  gstBasisPoints: number;
}

export default function useRestaurantSettings() {

  const [settings, setSettings] =
    useState<RestaurantSettings | null>(null);

  const [error, setError] =
    useState("");

  const [refresh, setRefresh] =
    useState(0);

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

        const response = await fetch(API, {
          signal: controller.signal,
          cache: "no-store",
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(
            result.message ||
            "Unable to load restaurant settings."
          );
        }

        const config =
          result.settings as RestaurantSettings;

        if (
          !config ||
          config.currency !== "INR" ||
          !Number.isInteger(config.gstBasisPoints) ||
          config.gstBasisPoints < 0 ||
          config.gstBasisPoints > 10000
        ) {
          throw new Error(
            "Invalid restaurant configuration."
          );
        }

        if (!active) return;

        setSettings(config);
        setError("");

      } catch (err) {

        if (!active) return;

        setSettings(null);

        setError(
          controller.signal.aborted
            ? "Restaurant settings request timed out."
            : err instanceof Error
              ? err.message
              : "Unable to load restaurant settings."
        );

      } finally {

        window.clearTimeout(timeout);

      }
    }

    void loadSettings();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };

  }, [refresh]);

  function reloadSettings() {

    setSettings(null);
    setError("");

    setRefresh(
      (value) => value + 1
    );

  }

  return {
    settings,
    gstBasisPoints:
      settings?.gstBasisPoints ?? null,

    loading:
      settings === null && !error,

    error,
    reloadSettings,
  };
}
