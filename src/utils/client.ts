/**
 * sielmi · 全局 TanStack QueryClient 单例
 *
 * 本地 Tauri IPC 不应盲目自动重试，统一在此导出供路由与全局快捷键共享。
 */

import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: false,
    },
  },
});
