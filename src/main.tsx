import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";
import { SharedLibrary } from "./components/shared-library";
import { initializeTheme } from "./design-system/theme";
import { initializeInputModality } from "./design-system/interaction";
initializeTheme();
initializeInputModality();

// /s/<token> is a shared selection, open to anyone with the link.
const shared = location.pathname.match(/^\/s\/([A-Za-z0-9_-]{22})\/?$/);

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {shared ? <SharedLibrary token={shared[1]} /> : <App />}
  </React.StrictMode>,
);
