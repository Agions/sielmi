/**
 * sielmi · 任务平台集成（Dock/任务栏进度条、角标与系统通知）
 */

import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { getCurrentWindow, isTauri, ProgressBarStatus } from "@sielmi/ipc";
import { useTaskStore } from "@sielmi/core";
import { isMacPlatform } from "./shortcuts";

let permissionChecked = false;
let permissionAllowed = false;

async function ensureNotificationPermission(): Promise<boolean> {
  if (permissionChecked) return permissionAllowed;
  permissionChecked = true;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const res = await requestPermission();
      granted = res === "granted";
    }
    permissionAllowed = granted;
  } catch {
    permissionAllowed = false;
  }
  return permissionAllowed;
}

export function subscribeTaskPlatformFeedback(): () => void {
  if (!isTauri()) return () => {};

  const win = getCurrentWindow();
  const isMac = isMacPlatform();
  let unfocusedFinishedCount = 0;

  const onWindowFocus = () => {
    unfocusedFinishedCount = 0;
    if (isMac && typeof win.setBadgeCount === "function") {
      void win.setBadgeCount(undefined).catch(() => {});
    }
  };
  window.addEventListener("focus", onWindowFocus);

  const unsub = useTaskStore.subscribe((state, prevState) => {
    const allTasks = Object.values(state.tasks);
    const running = allTasks.filter((t) => t.status === "running");

    // 1. 同步 Dock / 任务栏进度条
    if (typeof win.setProgressBar === "function") {
      if (running.length > 0) {
        const avg = Math.round(
          running.reduce((sum, t) => sum + t.percent, 0) / running.length,
        );
        void win
          .setProgressBar({
            status: ProgressBarStatus.Normal,
            progress: avg,
          })
          .catch(() => {});
      } else {
        const hasRecentFailed = allTasks.some((t) => t.status === "failed");
        void win
          .setProgressBar({
            status: hasRecentFailed
              ? ProgressBarStatus.Error
              : ProgressBarStatus.None,
            progress: hasRecentFailed ? 100 : undefined,
          })
          .catch(() => {});
      }
    }

    // 2. 检测刚结束的任务，若窗口处于后台则发送系统通知与 macOS Dock 角标
    for (const task of allTasks) {
      const prev = prevState.tasks[task.id];
      if (!prev || prev.status !== "running") continue;
      if (task.status !== "done" && task.status !== "failed") continue;

      void (async () => {
        let focused = !document.hidden;
        try {
          if (typeof win.isFocused === "function") {
            focused = (await win.isFocused()) && !document.hidden;
          }
        } catch {
          // ignore
        }
        if (focused) return;

        if (isMac && typeof win.setBadgeCount === "function") {
          unfocusedFinishedCount += 1;
          void win.setBadgeCount(unfocusedFinishedCount).catch(() => {});
        }

        const ok = await ensureNotificationPermission();
        if (!ok) return;
        const title =
          task.status === "done" ? "sielmi 任务已完成" : "sielmi 任务失败";
        const body =
          task.status === "done"
            ? `${task.label} 已处理完成`
            : `${task.label}: ${task.error || "执行异常"}`;
        try {
          sendNotification({ title, body });
        } catch {
          // degrade silently
        }
      })();
    }
  });

  return () => {
    window.removeEventListener("focus", onWindowFocus);
    unsub();
  };
}
