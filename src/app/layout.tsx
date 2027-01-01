import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { ChunkErrorHandler } from "@/components/chunk-error-handler";
import { PwaRegistration } from "@/components/pwa-registration";
import { getSiteUrl } from "@/lib/site-url";

// 系统字体回退 - 避免构建时 Google Fonts 网络请求
const geistSans = {
  variable: "--font-geist-sans",
};

const geistMono = {
  variable: "--font-geist-mono",
};

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: "T-agent · 企业级智能体平台",
  description: "一站式 AI 智能体管理平台：多运行时支持、记忆+做梦模块、工作流编排、Markdown 渲染、实时追踪 AI 前沿动态与论文。",
  keywords: ["AI Agent", "智能体平台", "LLM", "多智能体", "Agent Management", "Hermes", "OpenClaw", "记忆模块", "做梦模块"],
  authors: [{ name: "T-agent" }],
  icons: {
    icon: [
      { url: "/icon-192.svg", sizes: "192x192", type: "image/svg+xml" },
      { url: "/icon-512.svg", sizes: "512x512", type: "image/svg+xml" },
    ],
    apple: "/icon-192.svg",
  },
  applicationName: "T-agent",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "T-agent",
  },
};

export const viewport: Viewport = {
  themeColor: "#059669",
  width: "device-width",
  initialScale: 1,
};

const CHUNK_ERROR_POLYFILL = `
(function() {
  var patterns = ['Failed to load chunk','Loading chunk','Loading CSS chunk','Failed to fetch dynamically imported module'];
  function isChunkError(msg) { return typeof msg === 'string' && patterns.some(function(p){ return msg.indexOf(p) !== -1 }); }
  var reloaded = false;
  function reload() {
    if (reloaded) return;
    reloaded = true;
    try { sessionStorage.setItem('__chunk_error_reload', Date.now().toString()); } catch(e){}
    var url = new URL(location.href);
    url.searchParams.set('__r', Date.now().toString());
    location.replace(url.toString());
  }
  window.addEventListener('error', function(e) {
    if (isChunkError(e.message) || isChunkError(e.error && e.error.message)) reload();
  });
  window.addEventListener('unhandledrejection', function(e) {
    var reason = e.reason;
    var msg = typeof reason === 'string' ? reason : (reason && reason.message ? reason.message : String(reason));
    if (isChunkError(msg)) reload();
  });
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script
          id="chunk-error-polyfill"
          dangerouslySetInnerHTML={{ __html: CHUNK_ERROR_POLYFILL }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <ChunkErrorHandler />
        <PwaRegistration />
        <ThemeProvider>
          {children}
        </ThemeProvider>
        <SonnerToaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}
