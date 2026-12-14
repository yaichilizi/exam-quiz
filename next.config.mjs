/** @type {import('next').NextConfig} */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

const nextConfig = {
  // 纯前端静态站：构建产物是 out/index.html 这类静态文件，可直接丢给 GitHub Pages
  output: 'export',
  basePath,
  assetPrefix: basePath || undefined,
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  experimental: {
    // 静态导出时 useSearchParams 取不到 query，允许直接渲染（运行时客户端再读）
    missingSuspenseWithCSRBailout: false,
  },
  webpack: (config) => {
    // pdfjs-dist 的构建里带 Node 才用的可选依赖，浏览器端置空即可
    config.resolve.fallback = {
      ...config.resolve.fallback,
      canvas: false,
      fs: false,
      path: false,
      crypto: false,
    };
    return config;
  },
};

export default nextConfig;
