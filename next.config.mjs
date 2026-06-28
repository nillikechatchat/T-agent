/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  typescript: { ignoreBuildErrors: true },
  reactStrictMode: false,
  allowedDevOrigins: ["*.space-z.ai", "*.z.ai", "*.monkeycode-ai.online"],

  // 性能优化（系统之美·模块化）：
  // optimizePackageImports 让 Next.js 只打包实际使用到的导出，
  // 避免整个图标库 / 组件库被打进首屏 bundle。
  // lucide-react 数百个图标，不优化会导致首屏体积膨胀。
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "recharts",
      "react-markdown",
      "remark-gfm",
      "react-syntax-highlighter",
      "@radix-ui/react-avatar",
      "@radix-ui/react-checkbox",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-label",
      "@radix-ui/react-popover",
      "@radix-ui/react-select",
      "@radix-ui/react-separator",
      "@radix-ui/react-slot",
      "@radix-ui/react-switch",
      "@radix-ui/react-tabs",
      "@radix-ui/react-tooltip",
    ],
  },
};

export default nextConfig;
