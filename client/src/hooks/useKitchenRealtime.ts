
import { useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { io } from "socket.io-client";

const SERVER_URL = "http://localhost:5000";

type ConnectionStatus =
  | "CONNECTING"
  | "CONNECTED"
  | "DISCONNECTED";

// Generate a notification chime

function playChime(context: AudioContext) {
  if (context.state !== "running") return;

  const start = context.currentTime;

  [660, 880, 1047].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    const time = start + index * 0.18;

    oscillator.type = "sine";
    oscillator.frequency.value = frequency;

    gain.gain.setValueAtTime(0.001, time);

    gain.gain.exponentialRampToValueAtTime(
      0.12,
      time + 0.02
    );

    gain.gain.exponentialRampToValueAtTime(
      0.001,
      time + 0.16
    );

    oscillator.connect(gain);
    gain.connect(context.destination);

    oscillator.start(time);
    oscillator.stop(time + 0.18);

    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
  });
}

export default function useKitchenRealtime(
  token: string,
  setRefreshVersion: Dispatch<SetStateAction<number>>
) {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("CONNECTING");

  const [soundEnabled, setSoundEnabled] =
    useState(false);

  const [newOrderCount, setNewOrderCount] =
    useState(0);

  const [soundError, setSoundError] =
    useState("");

  const audioRef = useRef<AudioContext | null>(null);

  const soundEnabledRef = useRef(false);

  // ======================================
  // ENABLE OR DISABLE NOTIFICATION SOUND
  // ======================================

  async function toggleSound() {
    setSoundError("");

    if (soundEnabledRef.current) {
      soundEnabledRef.current = false;
      setSoundEnabled(false);
      return;
    }

    try {
      if (
        !audioRef.current ||
        audioRef.current.state === "closed"
      ) {
        audioRef.current = new AudioContext();
      }

      const context = audioRef.current;

      await context.resume();

      if (
        audioRef.current !== context ||
        context.state !== "running"
      ) {
        return;
      }

      soundEnabledRef.current = true;
      setSoundEnabled(true);

      // Test sound when enabled

      playChime(context);

    } catch {
      setSoundError(
        "Unable to enable notification sound."
      );
    }
  }

  // ======================================
  // CLEAR NOTIFICATIONS
  // ======================================

  function clearNotifications() {
    setNewOrderCount(0);
  }

  // ======================================
  // SOCKET.IO CONNECTION
  // ======================================

  useEffect(() => {
    if (!token) return;

    const socket = io(SERVER_URL, {
      auth: {
        type: "staff",
        token,
      },

      autoConnect: false,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
      forceNew: true,
    });

    function refreshOrders() {
      setRefreshVersion(
        (version) => version + 1
      );
    }

    socket.on("realtime:connected", () => {
      setConnectionStatus("CONNECTED");

      console.log(
        "Kitchen Socket.IO connected"
      );

      refreshOrders();
    });

    // ======================================
    // NEW ORDER NOTIFICATION
    // ======================================

    socket.on("order:new", () => {
      console.log(
        "New customer order received"
      );

      setNewOrderCount(
        (count) => count + 1
      );

      refreshOrders();

      if (
        soundEnabledRef.current &&
        audioRef.current
      ) {
        try {
          playChime(audioRef.current);
        } catch {
          setSoundError(
            "Notification sound unavailable."
          );
        }
      }
    });

    socket.on("orders:changed", () => {
      refreshOrders();
    });

    socket.on("connect_error", (error) => {
      setConnectionStatus("DISCONNECTED");

      console.warn(
        "Kitchen live connection unavailable:",
        error.message
      );
    });

    socket.on("disconnect", () => {
      setConnectionStatus("DISCONNECTED");
    });

    socket.io.on("reconnect_attempt", () => {
      setConnectionStatus("CONNECTING");
    });

    socket.connect();

    // ======================================
    // CLEANUP
    // ======================================

    return () => {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
    };

  }, [token, setRefreshVersion]);

  useEffect(() => {
    return () => {
      soundEnabledRef.current = false;

      const context = audioRef.current;
      audioRef.current = null;

      if (
        context &&
        context.state !== "closed"
      ) {
        void context.close().catch(() => {});
      }
    };
  }, []);

  return {
    connectionStatus: token
      ? connectionStatus
      : "DISCONNECTED",

    soundEnabled,
    newOrderCount,
    soundError,
    toggleSound,
    clearNotifications,
  };
}
