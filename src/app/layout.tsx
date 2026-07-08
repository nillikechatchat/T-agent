import type { Metadata } from "next";
import "./globals.css";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { ChunkErrorHandler } from "@/components/chunk-error-handler";
import Script from "next/script";

// 系统字体回退 - 避免构建时 Google Fonts 网络请求
const geistSans = {
  variable: "--font-geist-sans",
};

const geistMono = {
  variable: "--font-geist-mono",
};

export const metadata: Metadata = {
  title: "T-agent · 智能体管理平台 v3.5.0",
  description: "一站式 AI 智能体管理平台：多运行时支持、记忆+做梦模块、工作流编排、Markdown 渲染、实时追踪 AI 前沿动态与论文。",
  keywords: ["AI Agent", "智能体平台", "LLM", "多智能体", "Agent Management", "Hermes", "OpenClaw", "记忆模块", "做梦模块"],
  authors: [{ name: "T-agent" }],
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <Script
          id="chunk-error-polyfill"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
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
            `,
          }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <ChunkErrorHandler />
        <ThemeProvider>
          {children}
        </ThemeProvider>
        <SonnerToaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}
