"use client";

import type { ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { t } from "@/lib/i18n";

export function FilterPanel({ children, active = false, summary, label }: { children: ReactNode; active?: boolean;summary?:string; label?:string }) {
  return <details className="filter-panel" data-filtered={active || undefined} onKeyDown={event => {
    const panel = event.currentTarget;
    if (event.key !== "Escape" || !panel.open || event.defaultPrevented ||
        event.nativeEvent.isComposing || !(event.target instanceof Element) ||
        !panel.contains(event.target) || event.target.closest('details, [role="dialog"], [role="combobox"], select') !== panel) return;
    event.preventDefault();
    event.stopPropagation();
    panel.open = false;
    panel.querySelector("summary")?.focus();
  }}>
    <summary><SlidersHorizontal size={18} aria-hidden="true"/><span>{label||t("筛选")}{active && <small>{t("已应用")}</small>}</span>{summary&&<span className="filter-panel-selection" title={summary}>{summary}</span>}<ChevronDown size={18} aria-hidden="true"/></summary>
    <div className="filter-panel-fields">{children}</div>
  </details>;
}
