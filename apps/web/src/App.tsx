import { useEffect, useState } from "react";
import { APPLICATION_STATUSES } from "@dogear/shared";

type ApiState = "checking" | "ok" | "unreachable";

// Temporary skeleton page. It proves two things: the web app can import
// from packages/shared, and it can reach the API through the Vite proxy.
export function App() {
  const [api, setApi] = useState<ApiState>("checking");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => setApi(res.ok ? "ok" : "unreachable"))
      .catch(() => setApi("unreachable"));
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 32 }}>
      <h1>Dogear</h1>
      <p>API: {api}</p>
      <h2>Tracker columns</h2>
      <ul>
        {APPLICATION_STATUSES.map((status) => (
          <li key={status}>{status}</li>
        ))}
      </ul>
    </main>
  );
}
