import { useEffect } from "react";
import { toast } from "sonner";
import { usePlaybackStore, useSaveRegistry } from "@sielmi/core";
import { showActionableError } from "../../utils/toast";

interface UseSessionShortcutsArgs {
  saveProject: () => Promise<unknown>;
  undoProject: () => Promise<unknown>;
  redoProject: () => Promise<unknown>;
}

const INTERACTIVE_ROLES = new Set([
  "button",
  "slider",
  "checkbox",
  "switch",
  "tab",
  "menuitem",
]);

function isSpaceBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLButtonElement ||
    target instanceof HTMLAnchorElement
  ) {
    return true;
  }
  if (target.closest("[contenteditable='true'], [contenteditable='']")) {
    return true;
  }
  const role = target.getAttribute("role")?.toLowerCase();
  if (role && INTERACTIVE_ROLES.has(role)) {
    return true;
  }
  if (document.querySelector('[aria-modal="true"]')) {
    return true;
  }
  return false;
}

export function useSessionShortcuts({
  saveProject,
  undoProject,
  redoProject,
}: UseSessionShortcutsArgs) {
  useEffect(() => {
    return useSaveRegistry.getState().register(async () => {
      try {
        await saveProject();
        toast.success("工程已保存至本地");
      } catch (err) {
        showActionableError("保存工程失败", err);
      }
    });
  }, [saveProject]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement ||
        activeEl?.getAttribute("contenteditable") === "true";

      if (
        e.code === "Space" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !isSpaceBlockedTarget(e.target ?? activeEl)
      ) {
        e.preventDefault();
        usePlaybackStore.getState().togglePlay();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        if (!isInput) {
          e.preventDefault();
          if (e.shiftKey) {
            void redoProject()
              .then(() => toast.info("已重做 (Redo)"))
              .catch((err) => showActionableError("重做失败", err));
          } else {
            void undoProject()
              .then(() => toast.info("已撤销 (Undo)"))
              .catch((err) => showActionableError("撤销失败", err));
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undoProject, redoProject]);
}
