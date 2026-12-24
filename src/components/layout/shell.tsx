/**
 * sielmi v1.3.0 · AppShell
 * - TopBar + Sidebar + 内容区
 * - 主题初始化 (data-theme 同步到根节点)
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { lazy, Suspense, useEffect } from "react";
import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { ErrorBoundary } from "@sielmi/ui";
import { toast } from "sonner";
import { Sidebar } from "./side";
import { TopBar } from "./top";
import { NAVIGATE_EVENT, logIgnored } from "../../utils/toast";
import { useGlobalShortcuts } from "@hooks/shortcuts";
import {
  getEffectiveTheme,
  isRestorablePath,
  useThemeStore,
  useSettingsStore,
  useSessionStore,
  useProjectStore,
  useWorkshopStore,
  useUiStore,
  useUpdateStore,
} from "@sielmi/core";
import { projectIpc, settingsIpc, updateIpc } from "@sielmi/ipc";

const CommandPalette = lazy(() =>
  import("./cmd").then((m) => ({ default: m.CommandPalette })),
);
const FirstRunWizard = lazy(() =>
  import("./wizard").then((m) => ({ default: m.FirstRunWizard })),
);

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useThemeStore((s) => s.theme);
  const commandPaletteOpen = useUiStore((s) => s.commandPaletteOpen);
  const firstRunWizardOpen = useUiStore((s) => s.firstRunWizardOpen);

  // 禁用非文本编辑区的 WebView 默认右键菜单，保留输入框与 .selectable 区域的系统菜单
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target;
      if (
        target instanceof Element &&
        target.closest(
          "input, textarea, [contenteditable='true'], [contenteditable=''], .selectable",
        )
      ) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

  // 监听全局可操作提示的路由跳转事件（如 Toast 中的「前往引擎设置」）
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const to = (e as CustomEvent<string>).detail;
      if (typeof to === "string" && to.startsWith("/")) {
        void navigate({ to });
      }
    };
    window.addEventListener(NAVIGATE_EVENT, onNavigate);
    return () => window.removeEventListener(NAVIGATE_EVENT, onNavigate);
  }, [navigate]);

  // 全局统一快捷键（Windows/Linux/浏览器全量处理，macOS 仅处理非菜单绑定键）
  useGlobalShortcuts(navigate);

  // 挂载时从桌面原生持久化配置 config.json 单向水合 settingsStore，并按需恢复上次会话路由
  useEffect(() => {
    void (async () => {
      try {
        const snap = await settingsIpc.get();
        if (snap) {
          useSettingsStore.getState().syncFromSnapshot(snap);
          if (snap.first_run) {
            useUiStore.getState().openFirstRunWizard();
            return;
          }
        }
      } catch (err) {
        logIgnored("shell:settingsHydrate", err);
      }

      if (useUiStore.getState().firstRunWizardOpen) return;
      if (typeof window !== "undefined" && window.location.pathname !== "/") {
        return;
      }

      const { lastPath, lastProjectPath, setLastPath, setLastProjectPath } =
        useSessionStore.getState();
      if (!lastPath || !isRestorablePath(lastPath)) return;

      if (lastPath === "/prod") {
        if (!lastProjectPath) {
          setLastPath(null);
          return;
        }
        try {
          const rec = await projectIpc.load(lastProjectPath);
          useProjectStore.getState().setCurrentRecord(rec.path, rec.project);
          useWorkshopStore.getState()?.hydrateFromProject?.(rec.project);
          void navigate({ to: "/prod" });
        } catch (err) {
          logIgnored("shell:restoreLastProject", err);
          setLastPath(null);
          setLastProjectPath(null);
        }
        return;
      }

      void navigate({ to: lastPath });
    })();
  }, [navigate]);

  // 挂载时后台静默巡检新版本（直接写入 updateStore，避免 AppShell 订阅下载轮询导致整树重渲染）
  useEffect(() => {
    void (async () => {
      try {
        const info = await updateIpc.check();
        useUpdateStore.getState().setAvailable(info);
      } catch (err) {
        logIgnored("shell:updateCheck", err);
      }
    })();
  }, []);

  // 同步主题到 <html data-theme="..."> 并实时监听系统外观切换
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      root.dataset.theme = getEffectiveTheme(theme);
    };
    apply();
    if (
      theme !== "system" ||
      typeof window === "undefined" ||
      !window.matchMedia
    ) {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener?.("change", apply);
    return () => mq.removeEventListener?.("change", apply);
  }, [theme]);

  return (
    <div
      className="flex h-[100dvh] flex-col overflow-hidden"
      style={{
        background: "var(--color-bg)",
        color: "var(--color-text-primary)",
        transition: "background 200ms ease, color 200ms ease",
      }}
    >
      <TopBar />
      <div className="flex flex-1 min-h-0 flex-col-reverse md:flex-row overflow-hidden">
        <Sidebar />
        <main className="flex-1 min-h-0 overflow-y-auto scroll-touch">
          <ErrorBoundary
            resetKeys={[location.pathname]}
            fallback={(error, reset) => (
              <div className="flex min-h-[320px] h-full w-full flex-col items-center justify-center p-8 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 border border-red-500/30 text-2xl text-red-400">
                  ⚠
                </div>
                <h3 className="mt-4 text-base font-extrabold text-text-primary">
                  页面运行时发生异常
                </h3>
                <p className="mt-1.5 max-w-md text-xs text-text-secondary font-mono selectable">
                  {error.message || "未知错误"}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={reset}
                    className="rounded-xl bg-gold/15 border border-gold/40 px-4 py-2 text-xs font-bold text-gold transition hover:bg-gold/25 active:scale-95"
                  >
                    ↻ 重试
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      reset();
                      void navigate({ to: "/" });
                    }}
                    className="rounded-xl bg-surface-elevated border border-border px-4 py-2 text-xs font-semibold text-text-primary transition hover:border-border-strong active:scale-95"
                  >
                    返回首页
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const details = `${error.name}: ${error.message}\n${error.stack ?? ""}`;
                      void navigator.clipboard
                        ?.writeText(details)
                        .then(() => toast.success("错误详情已复制到剪贴板"))
                        .catch(() => {});
                    }}
                    className="rounded-xl bg-surface-elevated border border-border px-4 py-2 text-xs font-semibold text-text-secondary transition hover:border-border-strong hover:text-text-primary active:scale-95"
                  >
                    复制错误详情
                  </button>
                </div>
              </div>
            )}
          >
            <div key={location.pathname} className="route-enter h-full">
              <Outlet />
            </div>
          </ErrorBoundary>
        </main>
      </div>
      {/* 全局 ⌘K 命令面板 (按需懒加载) */}
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
      {/* 首次启动环境体检与工具链引导向导 (按需懒加载) */}
      {firstRunWizardOpen && (
        <Suspense fallback={null}>
          <FirstRunWizard />
        </Suspense>
      )}
    </div>
  );
}
