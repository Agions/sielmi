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
import { QueryClientProvider } from "@tanstack/react-query";
import { ask } from "@tauri-apps/plugin-dialog";
import { agentIpc, appIpc, exportIpc, isTauri, listen } from "@sielmi/ipc";
import {
  isRestorablePath,
  useGuardStore,
  useProjectStore,
  useSessionStore,
  useTaskStore,
} from "@sielmi/core";
import { shortcutActions, type AppRoute } from "@hooks/shortcuts";
import { subscribeTaskPlatformFeedback } from "@hooks/tasks";
import { queryClient } from "./utils/client";
import { routeTree } from "./routes/-tree.gen";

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
    const unsubRouter = router.subscribe("onResolved", (event) => {
      const path = event.toLocation.pathname;
      if (path === "/" || isRestorablePath(path)) {
        useSessionStore.getState().setLastPath(path);
      }
    });

    const unsubProject = useProjectStore.subscribe((state, prevState) => {
      if (state.currentPath !== prevState.currentPath) {
        useSessionStore.getState().setLastProjectPath(state.currentPath);
      }
    });

    return () => {
      unsubRouter();
      unsubProject();
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    const rafId = requestAnimationFrame(() => {
      void appIpc.ready().catch(() => {
        // 浏览器预览或测试环境忽略
      });
    });

    let disposed = false;
    let unlistenMenu: (() => void) | undefined;
    let unlistenQuit: (() => void) | undefined;
    let quitPromptOpen = false;

    const navigateTo = (opts: { to: AppRoute }) => router.navigate(opts);

    void listen<string>("menu://action", (event) => {
      const payload = event.payload;
      if (payload.startsWith("nav:")) {
        const to = payload.slice(4) as AppRoute;
        shortcutActions.nav(to, navigateTo);
      } else if (payload === "cmd:palette") {
        shortcutActions.togglePalette();
      } else if (payload === "cmd:new_project") {
        void shortcutActions.newProject(navigateTo);
      } else if (payload === "cmd:save") {
        void shortcutActions.save();
      } else if (payload === "edit:delete") {
        const el = document.activeElement;
        if (
          el instanceof HTMLInputElement ||
          el instanceof HTMLTextAreaElement ||
          (el instanceof HTMLElement && el.isContentEditable)
        ) {
          document.execCommand("delete");
        }
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenMenu = fn;
      }
    });

    void listen<string | null>("app://quit-requested", (event) => {
      if (quitPromptOpen) return;
      quitPromptOpen = true;
      const reason = event.payload || "当前仍有进行中的任务或未保存的更改";
      void ask(`${reason}，确定仍要退出 sielmi 吗？`, {
        title: "确认退出",
        kind: "warning",
        okLabel: "仍要退出",
        cancelLabel: "取消",
      })
        .then((confirmed) => {
          if (confirmed) {
            const running = Object.values(useTaskStore.getState().tasks).filter(
              (t) => t.status === "running",
            );
            const cancellations = running.map((t) =>
              t.kind === "agent"
                ? agentIpc.pauseWorkflow(t.projectId ?? undefined).catch(() => {})
                : exportIpc.cancel(t.id).catch(() => {}),
            );
            void Promise.allSettled(cancellations).finally(() => {
              void appIpc.quitConfirmed().catch(() => {
                // ignore
              });
            });
          }
        })
        .finally(() => {
          quitPromptOpen = false;
        });
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenQuit = fn;
      }
    });

    let busyTimer: ReturnType<typeof setTimeout> | null = null;
    const syncBusy = () => {
      if (busyTimer) clearTimeout(busyTimer);
      busyTimer = setTimeout(() => {
        const reasons = [...Object.values(useGuardStore.getState().dirtySources)];
        const running = Object.values(useTaskStore.getState().tasks).filter(
          (t) => t.status === "running",
        );
        const exportCount = running.filter(
          (t) => t.kind === "render" || t.kind === "fission",
        ).length;
        const agentCount = running.filter((t) => t.kind === "agent").length;
        if (exportCount > 0) reasons.push(`正在导出 ${exportCount} 个任务`);
        if (agentCount > 0) reasons.push("Agent 正在运行");

        const reason = reasons.length > 0 ? reasons.join("；") : null;
        void appIpc.setBusy(reason).catch(() => {
          // ignore in non-tauri
        });
      }, 150);
    };
    syncBusy();
    const unsubGuard = useGuardStore.subscribe(syncBusy);
    const unsubTasks = useTaskStore.subscribe(syncBusy);
    const unsubPlatform = subscribeTaskPlatformFeedback();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (busyTimer) clearTimeout(busyTimer);
      unsubGuard();
      unsubTasks();
      unsubPlatform();
      unlistenMenu?.();
      unlistenQuit?.();
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
