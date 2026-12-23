import { useEffect, useRef, useState } from "react";
import "./ServiceRequests.css";

const API = "http://localhost:5000/api/service-requests";
const TYPES = [
  { value: "WAITER", label: "Call Waiter", icon: "🔔", description: "Ask a member of staff for assistance." },
  { value: "WATER", label: "Request Water", icon: "💧", description: "Ask for drinking water." },
  { value: "BILL", label: "Request Bill", icon: "🧾", description: "Ask staff to bring your bill." },
] as const;
type RequestType = typeof TYPES[number]["value"];
type RequestStatus = "PENDING" | "IN_PROGRESS" | "RESOLVED";
interface ServiceRequest {
  id: number;
  tableNumber: number;
  type: RequestType;
  status: RequestStatus;
  createdAt: string;
  resolvedAt: string | null;
}
class RequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
async function api<T>(path: string, options: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, { ...options, cache: "no-store" });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new RequestError(`Service API returned HTTP ${response.status} instead of JSON. Check the backend route.`, response.status);
  }
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new RequestError(data.message || `Request failed (${response.status}).`, response.status);
  }
  return data as T;
}
function label(type: RequestType) {
  return TYPES.find((entry) => entry.value === type)?.label ?? type;
}
function time(value: string) {
  return new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

interface CustomerProps { tableToken: string; tableNumber: number; knownCredential: string }
export function CustomerServiceRequests({ tableToken, tableNumber, knownCredential }: CustomerProps) {
  const [enteredCredential, setEnteredCredential] = useState<string | null>(null);
  const credential = enteredCredential ?? knownCredential;
  const [busy, setBusy] = useState<RequestType | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);

  async function send(type: RequestType) {
    if (action.current) return;
    setError(""); setNotice("");
    if (!/^[A-Za-z0-9_-]{43}$/.test(credential.trim())) {
      setError("Enter the current dining session credential provided by your waiter.");
      return;
    }
    const controller = new AbortController();
    action.current = controller;
    setBusy(type);
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const data = await api<{ request: ServiceRequest; duplicate: boolean }>("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tableToken, sessionToken: credential.trim(), type }),
        signal: controller.signal,
      });
      setNotice(data.duplicate
        ? `${label(type)}: your request is already active. Please wait for staff.`
        : `${label(type)}: request sent to the waiter for Table ${data.request.tableNumber}.`);
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) setEnteredCredential("");
      setError(controller.signal.aborted ? "Confirmation timed out. Ask staff to check the request before retrying." : err instanceof Error ? err.message : "Unable to send request.");
    } finally {
      window.clearTimeout(timeout);
      action.current = null;
      setBusy(null);
    }
  }
  return (
    <section className="df-service df-service-customer" aria-label="Customer assistance">
      <div className="df-service-heading"><div><span className="df-service-eyebrow">TABLE {tableNumber} · GUEST SERVICES</span><h2>Need Assistance?</h2><p>Contact your waiter without leaving the menu.</p></div></div>
      <label className="df-service-field">Dining session credential
        <input type="password" value={credential} autoComplete="off" spellCheck={false} disabled={busy !== null} placeholder="Enter the credential from your waiter" onChange={(event) => setEnteredCredential(event.target.value)} />
      </label>
      <p className="df-service-help">Use the same credential as checkout. It stays in this page only.</p>
      <div className="df-service-grid">
        {TYPES.map((entry) => <button className="df-service-choice" type="button" key={entry.value} disabled={busy !== null} onClick={() => void send(entry.value)}><span className="df-service-icon" aria-hidden="true">{entry.icon}</span><strong>{busy === entry.value ? "Sending..." : entry.label}</strong><span>{entry.description}</span></button>)}
      </div>
      {notice && <p className="df-service-notice" role="status">{notice}</p>}
      {error && <p className="df-service-error" role="alert">{error}</p>}
    </section>
  );
}

interface WaiterProps { token: string; refreshVersion: number }
export function WaiterServiceRequests({ token, refreshVersion }: WaiterProps) {
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [manualVersion, setManualVersion] = useState(0);
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);

  useEffect(() => {
    if (busy !== null) return;
    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    async function load() {
      controller = new AbortController();
      const current = controller;
      const timeout = window.setTimeout(() => current.abort(), 15000);
      let retry = true;
      try {
        const data = await api<{ requests: ServiceRequest[] }>("", { headers: { Authorization: `Bearer ${token}` }, signal: current.signal });
        if (!active) return;
        if (!Array.isArray(data.requests)) throw new Error("Service API response is incomplete.");
        setRequests(data.requests);
        setError("");
      } catch (err) {
        if (!active) return;
        if (err instanceof RequestError && [401, 403].includes(err.status)) retry = false;
        setError(current.signal.aborted ? "Service request check timed out." : err instanceof Error ? err.message : "Unable to retrieve requests.");
      } finally {
        window.clearTimeout(timeout);
        if (active) {
          setLoading(false);
          if (retry) timer = window.setTimeout(() => void load(), 5000);
        }
      }
    }
    void load();
    return () => { active = false; controller?.abort(); window.clearTimeout(timer); };
  }, [token, refreshVersion, manualVersion, busy]);

  async function update(request: ServiceRequest) {
    if (action.current || error || request.status === "RESOLVED") return;
    const status = request.status === "PENDING" ? "IN_PROGRESS" : "RESOLVED";
    const controller = new AbortController();
    action.current = controller;
    setBusy(request.id); setActionError(""); setNotice("");
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const data = await api<{ request: ServiceRequest }>(`/${request.id}/status`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status }), signal: controller.signal,
      });
      setRequests((previous) => data.request.status === "RESOLVED" ? previous.filter((entry) => entry.id !== request.id) : previous.map((entry) => entry.id === request.id ? data.request : entry));
      setNotice(`Table ${request.tableNumber}: ${label(request.type)} ${status === "RESOLVED" ? "resolved" : "accepted"}.`);
    } catch (err) {
      setActionError(controller.signal.aborted ? "Update timed out. Check the refreshed status before retrying." : err instanceof Error ? err.message : "Unable to update the request.");
    } finally {
      window.clearTimeout(timeout); action.current = null; setBusy(null);
    }
  }
  return (
    <section className="df-service df-service-waiter" aria-label="Customer service requests">
      <div className="df-service-heading"><div><span className="df-service-eyebrow">GUEST SERVICES</span><h2>Customer Requests <span className="df-service-count">{requests.length}</span></h2><p>{requests.filter((request) => request.status === "PENDING").length} pending · {requests.filter((request) => request.status === "IN_PROGRESS").length} in progress · All tables</p></div><button className="df-service-secondary" type="button" disabled={busy !== null} onClick={() => setManualVersion((value) => value + 1)}>↻ Refresh</button></div>
      {loading && <p role="status">Loading requests...</p>}
      {error && <p className="df-service-error" role="alert">{error} If your login expired, log in again.</p>}
      {actionError && <p className="df-service-error" role="alert">{actionError}</p>}
      {notice && <p className="df-service-notice" role="status">{notice}</p>}
      {!loading && !error && requests.length === 0 && <p className="df-service-help">No active customer requests. New requests will appear here.</p>}
      <div className="df-service-grid">
        {requests.map((request) => <article className="df-service-request" key={request.id}><div className="df-service-request-top"><strong>Table {request.tableNumber}</strong><span className={`df-service-status ${request.status.toLowerCase()}`}>{request.status === "PENDING" ? "Pending" : "In progress"}</span></div><h3>{TYPES.find((entry) => entry.value === request.type)?.icon} {label(request.type)}</h3><p>Request #{request.id} · {time(request.createdAt)}</p><button className="df-service-action" type="button" disabled={busy !== null || Boolean(error)} onClick={() => void update(request)}>{busy === request.id ? "Updating..." : request.status === "PENDING" ? "Accept Request" : "Mark as Resolved"}</button></article>)}
      </div>
    </section>
  );
}
