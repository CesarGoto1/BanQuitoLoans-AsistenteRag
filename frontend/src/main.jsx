import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { createApi } from "./api.js";
import "./styles.css";
import "./app.css";
const api = createApi({ onUnauthorized: () => window.dispatchEvent(new Event("bq-session-expired")) });
createRoot(document.getElementById("root")).render(<App api={api} />);
