import { useEffect } from "react";
import { toast } from "sonner";
import { usePlaybackStore } from "@sielmi/core";
import { showActionableError } from "../../utils/toast";

interface UseSessionShortcutsArgs {
  saveProject: () => Promise<unknown>;
  undoProject: () => Promise<unknown>;
  redoProject: () => Promise<unknown>;
}

export function useSessionShortcuts({
  saveProject,
  undoProject,
  redoProject,
}: UseSessionShortcutsArgs) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement ||
        activeEl?.getAttribute("contenteditable") === "true";

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveProject()
          .then(() => toast.success("工程已保存至本地"))
          .catch((err) => showActionableError("保存工程失败", err));
        return;
      }

      if (
        e.code === "Space" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !isInput &&
        !(activeEl instanceof HTMLButtonElement) &&
        !(activeEl instanceof HTMLAnchorElement)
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
  }, [undoProject, redoProject, saveProject]);
}
