import type { Metadata } from "next";
import { BRAND_NAME } from "@/lib/brand";
import "./globals.css";
import "./ui-refresh.css";
import "./mascot-experience.css";
import "./people-settings-layout.css";
import "./whatsapp-layout.css";
import "./round-one-layout.css";
import "./workspace-startup.css";
import "./form-action-bar.css";
import "./date-field-layout.css";
import "./appearance.css";
import "../components/ui/controls.css";
import "../components/feedback.css";
import "./content-tabs.css";
import "./field-indicators.css";
import "./auth-layout.css";
import "./foundation.css";
import "./representative-pages.css";
import "./task-layouts.css";
import "./mobile-workspace.css";
import "./interaction-feedback.css";
import {AppearanceProvider} from "@/components/appearance-toggle";
import { ActionToastHost } from "@/components/action-toast";
import {DiagnosticsReporter} from "@/components/diagnostics-reporter";
import {AppSelectHost} from "@/components/app-select-host";

export const metadata: Metadata = {
  title: `${BRAND_NAME} · Learning & Collaboration`,
  description: `${BRAND_NAME} brings lesson schedules, homework and teaching materials together in one workspace.`,
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: BRAND_NAME, statusBarStyle: "default" },
  icons: {
    icon: "/tickminder-logo-192.png",
    shortcut: "/tickminder-logo-192.png",
    apple: "/tickminder-logo-192.png",
  },
};

// Run before next-themes reads this origin's storage. No request-specific data
// is interpolated here; React and the browser use the same initial palette.
const initialAppearance = String.raw`(()=>{
  let theme;
  try {theme=document.cookie.match(/(?:^|;\s*)ticklearn_theme=(light|dark)(?:;|$)/)?.[1];} catch {}
  try {
    const key='tickminder.appearance', saved=localStorage.getItem(key);
    if(!theme) theme=saved==='dark'?'dark':'light';
    if(theme!==saved) localStorage.setItem(key,theme);
  } catch {}
  const root=document.documentElement;
  root.classList.add(theme||'light');
  root.style.colorScheme=theme||'light';
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{__html:initialAppearance}}/></head>
      <body className="antialiased"><AppearanceProvider>{children}<ActionToastHost/><AppSelectHost/><DiagnosticsReporter/></AppearanceProvider></body>
    </html>
  );
}
