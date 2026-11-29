import { useEffect, useState } from "react";
import "./App.css";

interface ServerResponse {
  project: string;
  status: string;
  version: string;
  timestamp: string;
}

function App() {
  const [data, setData] = useState<ServerResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("http://localhost:5000/api/health")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Unable to connect to backend");
        }

        return response.json();
      })
      .then((result) => setData(result))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div>
      <h1>DineFlow</h1>

      <h2>Smart Restaurant Management System</h2>

      <p>Frontend is running successfully</p>

      {error ? (
        <p style={{ color: "red" }}>
          Backend connection failed: {error}
        </p>
      ) : data ? (
        <div>
          <h3 style={{ color: "#22c55e" }}>
            Backend Connected Successfully
          </h3>

          <p>Project: {data.project}</p>
          <p>Server Status: {data.status}</p>
          <p>Version: {data.version}</p>
          <p>Timestamp: {data.timestamp}</p>
        </div>
      ) : (
        <p>Connecting to backend...</p>
      )}
    </div>
  );
}

export default App;
