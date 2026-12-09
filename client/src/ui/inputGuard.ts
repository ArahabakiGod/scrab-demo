
export function installUiInputGuard(root: HTMLElement): void {
  const block = (e: Event) => {
    if (!(e.target instanceof HTMLCanvasElement)) e.stopPropagation();
  };
  root.addEventListener("mousedown", block);
  for (const type of ["touchstart", "touchend", "touchcancel"]) root.addEventListener(type, block, { passive: true });
}
