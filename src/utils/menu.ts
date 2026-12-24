/**
 * sielmi · 原生右键上下文菜单工具
 *
 * 在 Tauri 桌面端调用系统原生 Popup Menu；浏览器预览模式下自动降级为无操作。
 */

import {
  exportIpc,
  isTauri,
  Menu,
  MenuItem,
  PredefinedMenuItem,
} from "@sielmi/ipc";

export type NativeMenuEntry =
  | {
      type?: "item";
      id: string;
      text: string;
      enabled?: boolean;
      action: () => void | Promise<void>;
    }
  | {
      type: "separator";
    };

export async function showNativeContextMenu(
  entries: NativeMenuEntry[],
): Promise<void> {
  if (!isTauri() || entries.length === 0) return;
  try {
    const items = await Promise.all(
      entries.map((entry) => {
        if (entry.type === "separator") {
          return PredefinedMenuItem.new({ item: "Separator" });
        }
        return MenuItem.new({
          id: entry.id,
          text: entry.text,
          enabled: entry.enabled ?? true,
          action: () => {
            void entry.action();
          },
        });
      }),
    );
    const menu = await Menu.new({ items });
    await menu.popup();
  } catch (err) {
    console.warn("[sielmi context-menu] popup failed:", err);
  }
}

export async function revealInFileManager(path: string): Promise<void> {
  if (!isTauri() || !path) return;
  try {
    await exportIpc.openFolder(path);
  } catch (err) {
    console.warn("[sielmi revealInFileManager] failed:", err);
  }
}
