import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@styles/globals.css";
import { showActionableError } from "./utils/toast";

let lastGlobalErrorMsg = "";
let lastGlobalErrorAt = 0;

function reportGlobalError(title: string, err: unknown) {
  console.error(`[sielmi global] ${title}:`, err);
  const now = Date.now();
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (msg === lastGlobalErrorMsg && now - lastGlobalErrorAt < 3000) {
    return;
  }
  lastGlobalErrorMsg = msg;
  lastGlobalErrorAt = now;
  showActionableError(title, err);
}

if (typeof window !== "undefined") {
  window.addEventListener("unhandledrejection", (event) => {
    reportGlobalError("异步操作发生未捕获异常", event.reason);
  });
  window.addEventListener("error", (event) => {
    if (!event.error && !event.message) return;
    reportGlobalError("界面运行时发生异常", event.error ?? event.message);
  });
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
