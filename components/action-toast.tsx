"use client";

import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { ACTION_TOAST_EVENT, clearActionToastDedup, type ActionToast } from "@/lib/action-feedback";
import { t } from "@/lib/i18n";
import { installErrorDialogs } from "@/lib/error-dialogs";

function SuccessNotice({ toast, dismiss }: { toast: ActionToast; dismiss: () => void }) {
  const previousFocus = useRef<HTMLElement | null>(null);
  function close() {
    clearActionToastDedup();
    dismiss();
    const target = previousFocus.current;
    if (target?.isConnected && !target.closest('[inert]')) target.focus({preventScroll:true});
  }
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  useEffect(() => {
    if (hovered || focused || hidden) return;
    const timer = window.setTimeout(dismiss, 4500);
    return () => window.clearTimeout(timer);
  }, [hovered, focused, hidden, dismiss, toast.id]);
  return <div className="action-toast success"
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={event => {
      if (event.relatedTarget instanceof HTMLElement) previousFocus.current = event.relatedTarget;
      setFocused(true);
    }} onBlur={() => setFocused(false)}
    onKeyDown={event => { if (event.key === "Escape") {event.stopPropagation(); close();} }}>
    <Check className="action-toast-icon" size={20} aria-hidden="true"/>
    <span>{toast.message}</span>
    <button type="button" onClick={close} aria-label={t("关闭")}>
      <X size={18} aria-hidden="true"/>
    </button>
  </div>;
}

export function ActionToastHost() {
  const [toast, setToast] = useState<ActionToast | null>(null);
  useEffect(() => installErrorDialogs(), []);
  useEffect(() => {
    const receive = (event: Event) => {
      const next = (event as CustomEvent<ActionToast>).detail;
      if (next.kind === "success") setToast(next);
    };
    window.addEventListener(ACTION_TOAST_EVENT, receive);
    return () => window.removeEventListener(ACTION_TOAST_EVENT, receive);
  }, []);
  return <div role="status" aria-atomic="true" className="action-notices">
    {toast && <SuccessNotice toast={toast} dismiss={() => setToast(current => current?.id === toast.id ? null : current)}/>}
  </div>;
}
