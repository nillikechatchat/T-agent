/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  typescript: { ignoreBuildErrors: false },
  reactStrictMode: true,
  allowedDevOrigins: [
    "*.space-z.ai",
    "*.z.ai",
    "*.monkeycode-ai.online",
    "36.151.150.131",
    "localhost",
    "127.0.0.1",
  ],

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

  // 防止旧版本 HTML 被浏览器/CDN 缓存，避免新版本部署后引用已删除的 chunk
  async headers() {
    return [
      {
        source: '/:path*',
        has: [
          {
            type: 'header',
            key: 'accept',
            value: '(.*text/html.*)',
          },
        ],
        headers: [
          {
            key: 'cache-control',
            value: 'public, max-age=0, must-revalidate',
          },
        ],
      },
    ]
  },

  // 旧版独立路由已合并进主工作台（单页视图 + 设置标签页）。
  // 保留重定向，避免历史书签 / 外链 404。
  async redirects() {
    return [
      { source: '/settings', destination: '/?view=settings', permanent: false },
      { source: '/settings/:path*', destination: '/?view=settings', permanent: false },
      { source: '/platform', destination: '/?view=settings', permanent: false },
      { source: '/platform/:path*', destination: '/?view=settings', permanent: false },
      { source: '/workflows', destination: '/?view=workflows', permanent: false },
      { source: '/workflows/:path*', destination: '/?view=workflows', permanent: false },
    ]
  },
};

export default nextConfig;
