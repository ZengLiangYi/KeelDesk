import React from "react";
import ReactDOM from "react-dom/client";
import { isTauriRuntime } from "@keeldesk/react";
import { WorklineApp } from "./App";
import { createBrowserHostAdapter } from "./lib/runtime-bridge";
import { createTauriHostAdapter } from "./lib/tauri-host-adapter";
import "./index.css";

const hostAdapter = isTauriRuntime()
  ? createTauriHostAdapter()
  : createBrowserHostAdapter();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <WorklineApp hostAdapter={hostAdapter} />
  </React.StrictMode>,
);
