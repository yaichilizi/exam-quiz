/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // 这三个包在服务端需要真实 Node 环境（原生二进制 / 需要 fs）
    serverComponentsExternalPackages: [
      'pdfjs-dist',
      '@napi-rs/canvas',
      'mammoth',
      'exceljs',
    ],
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
