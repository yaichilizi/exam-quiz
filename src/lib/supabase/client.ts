'use client';

import { createBrowserClient } from '@supabase/ssr';

/** 浏览器端客户端：只能做「拿到用户授权后」的普通读写，永远不放 service role key */
export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('缺少 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY 环境变量');
  }
  return createBrowserClient(url, anonKey);
}
