import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppShell } from '@/components/AppShell';

const base = process.env.NEXT_PUBLIC_BASE_PATH || '';

export const metadata: Metadata = {
  title: '期末刷题 · 复习题库',
  description: '上传截图、Word、PDF，自动生成可刷的期末复习题库；手机、平板、电脑登录即同步。',
  manifest: `${base}/manifest.webmanifest`,
  appleWebApp: {
    capable: true,
    title: '期末刷题',
    statusBarStyle: 'default',
  },
  icons: {
    icon: `${base}/icons/icon.svg`,
    apple: `${base}/icons/icon.svg`,
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#2563eb',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
