import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./rediseno.css";
import "./nuevo.css";
import App from "./App";

// 30-12: siempre claro (nuevo.css)
document.documentElement.dataset.theme = "light";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
