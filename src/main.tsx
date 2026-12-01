import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";
import { initializeTheme } from "./design-system/theme";
import { initializeInputModality } from "./design-system/interaction";
initializeTheme();
initializeInputModality();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
