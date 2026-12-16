/**
 * sielmi v1.3.0 · App 根组件 (Gate 0)
 *
 * 阶段：M0 Gate 0 (最小可启动骨架) + TanStack Router 6 路由占位
 * 下一步 (M2)：
 *   - 拆分 LayoutShell (TopBar / Sidebar / StatusBar)
 *   - 接入 QueryClientProvider 全局数据层
 *   - 接入 ThemeProvider + i18n Provider
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { useEffect } from "react";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { appIpc, isTauri, listen } from "@sielmi/ipc";
import { useUiStore } from "@sielmi/core";
import { routeTree } from "./routes/-tree.gen";

// ── TanStack Query 客户端（本地 Tauri IPC 不应盲目自动重试）───────────
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: false,
    },
  },
});

// ── TanStack Router 实例 ────────────────────────────────────────────
const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

export default function App() {
  useEffect(() => {
    if (!isTauri()) return;
    const rafId = requestAnimationFrame(() => {
      void appIpc.ready().catch(() => {
        // 浏览器预览或测试环境忽略
      });
    });

    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<string>("menu://action", (event) => {
      const payload = event.payload;
      if (payload.startsWith("nav:")) {
        const to = payload.slice(4) as "/" | "/prod" | "/assets" | "/settings" | "/help";
        void router.navigate({ to });
      } else if (payload === "cmd:palette") {
        useUiStore.getState().openCommandPalette();
      } else if (payload === "cmd:new_project") {
        void router.navigate({ to: "/" });
      } else if (payload === "cmd:save") {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true }),
        );
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      unlisten?.();
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
