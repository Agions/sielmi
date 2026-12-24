/**
 * sielmi · 全局快捷键与统一动作调度
 *
 * - macOS + Tauri 下，菜单加速器已绑定的组合键由 `menu://action` 事件触发，
 *   DOM keydown 不再重复响应，避免诸如 ⌘K 打开后立即被关闭的双重触发。
 * - Windows / Linux / 浏览器预览模式下，由单一 DOM keydown 监听统一分发。
 */

import { useEffect } from "react";
import {
  useProjectStore,
  useSaveRegistry,
  useUiStore,
  useWorkshopStore,
} from "@sielmi/core";
import { isTauri, projectIpc } from "@sielmi/ipc";
import { queryClient } from "../utils/client";
import { showActionableError } from "../utils/toast";

export type AppRoute = "/" | "/prod" | "/assets" | "/settings" | "/help";

export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" &&
  /mac/i.test(navigator.platform || navigator.userAgent);

let creatingBlankProject = false;

export interface ShortcutActions {
  togglePalette: () => void;
  newProject: (
    navigate: (opts: { to: AppRoute }) => void | Promise<void>,
  ) => Promise<void>;
  importMedia: (
    navigate: (opts: { to: AppRoute }) => void | Promise<void>,
  ) => void;
  save: () => Promise<boolean>;
  openSettings: (
    navigate: (opts: { to: AppRoute }) => void | Promise<void>,
  ) => void;
  nav: (
    to: AppRoute,
    navigate: (opts: { to: AppRoute }) => void | Promise<void>,
  ) => void;
}

export const shortcutActions: ShortcutActions = {
  togglePalette: () => {
    const st = useUiStore.getState();
    if (st.commandPaletteOpen) {
      st.closeCommandPalette();
    } else {
      st.openCommandPalette();
    }
  },

  newProject: async (navigate) => {
    if (creatingBlankProject) return;
    creatingBlankProject = true;
    try {
      const rec = await projectIpc.createBlank();
      useProjectStore.getState().setCurrentRecord(rec.path, rec.project);
      useWorkshopStore.getState()?.hydrateFromProject?.(rec.project);
      queryClient.setQueryData(["current-project"], rec);
      void queryClient.invalidateQueries({ queryKey: ["recent-projects"] });
      await navigate({ to: "/prod" });
    } catch (err) {
      showActionableError("新建工程失败", err);
    } finally {
      creatingBlankProject = false;
    }
  },

  importMedia: (navigate) => {
    void navigate({ to: "/assets" });
  },

  save: async () => {
    return useSaveRegistry.getState().triggerSave();
  },

  openSettings: (navigate) => {
    void navigate({ to: "/settings" });
  },

  nav: (to, navigate) => {
    void navigate({ to });
  },
};

const MAC_MENU_HANDLED_KEYS = new Set(["k", "n", "o", "s", ",", "1", "2", "3"]);

export function useGlobalShortcuts(
  navigate: (opts: { to: AppRoute }) => void | Promise<void>,
) {
  useEffect(() => {
    const macTauri = isTauri() && isMacPlatform();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;

      const key = e.key.toLowerCase();
      if (macTauri && MAC_MENU_HANDLED_KEYS.has(key)) {
        return;
      }

      if (key === "k") {
        e.preventDefault();
        shortcutActions.togglePalette();
        return;
      }

      if (key === "n") {
        e.preventDefault();
        void shortcutActions.newProject(navigate);
        return;
      }

      if (key === "o") {
        e.preventDefault();
        shortcutActions.importMedia(navigate);
        return;
      }

      if (key === "s") {
        e.preventDefault();
        void shortcutActions.save();
        return;
      }

      if (key === ",") {
        e.preventDefault();
        shortcutActions.openSettings(navigate);
        return;
      }

      if (key === "1") {
        e.preventDefault();
        shortcutActions.nav("/", navigate);
      } else if (key === "2") {
        e.preventDefault();
        shortcutActions.nav("/prod", navigate);
      } else if (key === "3") {
        e.preventDefault();
        shortcutActions.nav("/assets", navigate);
      } else if (key === "4") {
        e.preventDefault();
        shortcutActions.nav("/settings", navigate);
      } else if (key === "5") {
        e.preventDefault();
        shortcutActions.nav("/help", navigate);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);
}
