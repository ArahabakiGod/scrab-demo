import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import HomeLab from "./HomeLab";
import "@fontsource/caveat/700.css";
import "./standalone.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode><HomeLab standalone /></StrictMode>,
);
