"use client";
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const FacilitySectionTarget = createContext<{ host: HTMLDivElement | null; mobile: boolean; closeMenu: () => void } | null>(null);

export default function FacilitySectionSlot({ children }: { children: ReactNode }) {
  const target = useContext(FacilitySectionTarget);
  if (!target || (!target.host && !target.mobile)) return children;
  if (!target.host) return null;
  return createPortal(<div className="fcp-section-controls" onClick={event => {
    const element = event.target;
    if (target.mobile && element instanceof Element && element.closest("button:not(:disabled)")) target.closeMenu();
  }}>{children}</div>, target.host);
}
