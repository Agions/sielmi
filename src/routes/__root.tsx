/**
 * sielmi v1.3.0 · 根路由 (M3.2 · 接 AppShell)
 *
 * 整个应用统一布局:AppShell 已经包含 TopBar + Sidebar + 自带 Outlet。
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import {
  HeadContent,
  Link,
  createRootRouteWithContext,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AppShell } from "@components/layout/shell";
import { ErrorBoundary } from "@sielmi/ui";
import { getEffectiveTheme, useThemeStore } from "@sielmi/core";

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: () => (
    <div className="flex min-h-screen items-center justify-center bg-bg text-text-primary">
      <div className="space-y-3 text-center">
        <h1 className="bg-gradient-to-br from-gold to-amber bg-clip-text text-5xl font-black text-transparent">
          404
        </h1>
        <p className="text-text-secondary">页面不存在 · Page not found</p>
        <Link to="/" className="text-gold hover:underline">
          返回首页
        </Link>
      </div>
    </div>
  ),
});

function RootLayout() {
  const theme = useThemeStore((s) => s.theme);
  const effectiveTheme = getEffectiveTheme(theme);

  return (
    <>
      <HeadContent />
      <ErrorBoundary>
        <AppShell />
      </ErrorBoundary>
      <Toaster
        theme={effectiveTheme}
        position="bottom-center"
        closeButton
        visibleToasts={3}
        toastOptions={{
          duration: 4500,
          classNames: {
            toast:
              "!bg-surface/95 !text-text-primary !border !border-border-strong !rounded-xl !px-4 !py-3 !max-w-md !w-auto !mx-auto !items-center !shadow-xl !backdrop-blur-xl !text-xs !font-medium !mb-3",
            title: "!text-xs !font-bold !text-text-primary !line-clamp-2",
            description:
              "!text-[11px] !text-text-secondary !mt-0.5 !line-clamp-2",
            closeButton:
              "!bg-surface-elevated !text-text-secondary !border !border-border hover:!text-gold !transition-colors",
          },
        }}
      />
    </>
  );
}
