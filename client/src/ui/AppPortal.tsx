import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export function AppPortal({ children }: { children: ReactNode }) {
  const root = document.querySelector(".app") ?? document.body;
  return createPortal(children, root);
}
