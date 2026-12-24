/**
 * sielmi · TopBar 全局后台任务进度指示器与弹窗
 */

import { useEffect, useRef, useState } from "react";
import { agentIpc, exportIpc } from "@sielmi/ipc";
import { useTaskStore } from "@sielmi/core";
import { dispatchAppNavigate, showActionableError } from "../../utils/toast";

export function TaskProgressPill() {
  const tasks = useTaskStore((s) => s.tasks);
  const clearFinished = useTaskStore((s) => s.clearFinished);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const list = Object.values(tasks).sort((a, b) => b.startedAt - a.startedAt);
  const running = list.filter((t) => t.status === "running");

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  if (list.length === 0) return null;

  const avgPercent =
    running.length > 0
      ? Math.round(
          running.reduce((sum, t) => sum + t.percent, 0) / running.length,
        )
      : 100;

  const radius = 5.5;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - avgPercent / 100);

  const handleCancelTask = async (
    id: string,
    kind: string,
    projectId: string | null,
  ) => {
    try {
      if (kind === "agent") {
        await agentIpc.pauseWorkflow(projectId ?? undefined);
      } else {
        await exportIpc.cancel(id);
      }
      useTaskStore.getState().cancel(id);
    } catch (err) {
      showActionableError("取消任务失败", err);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="后台任务进度"
        title="查看后台任务进度"
        className="flex h-7 items-center gap-1.5 rounded-lg border border-gold/35 bg-gold-muted/70 px-2 text-[11px] font-semibold text-gold transition-colors hover:border-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
      >
        <svg
          className="h-3.5 w-3.5 -rotate-90"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.2"
            strokeWidth="2"
          />
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
          />
        </svg>
        <span className="font-mono tabular-nums">
          {running.length > 0
            ? `${running.length} · ${avgPercent}%`
            : `${list.length} 完成`}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-50 w-80 rounded-2xl border border-border-strong bg-surface/95 p-3 shadow-2xl backdrop-blur-xl animate-fade-in">
          <div className="mb-2 flex items-center justify-between border-b border-border pb-2">
            <span className="text-xs font-bold text-text-primary">
              后台任务队列 ({list.length})
            </span>
            {list.some((t) => t.status !== "running") && (
              <button
                type="button"
                onClick={() => clearFinished()}
                className="text-[11px] font-medium text-text-muted hover:text-gold transition-colors"
              >
                清除已完成
              </button>
            )}
          </div>

          <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
            {list.map((task) => (
              <div
                key={task.id}
                className="rounded-xl border border-border bg-surface-elevated/70 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] font-semibold text-text-primary">
                    {task.label}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] font-bold text-gold tabular-nums">
                    {task.status === "running"
                      ? `${Math.round(task.percent)}%`
                      : task.status === "done"
                        ? "✓ 完成"
                        : task.status === "cancelled"
                          ? "已取消"
                          : "✕ 失败"}
                  </span>
                </div>

                {task.status === "running" && (
                  <div className="h-1 w-full overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full bg-gradient-to-r from-gold to-amber transition-all duration-150"
                      style={{ width: `${Math.round(task.percent)}%` }}
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      dispatchAppNavigate("/prod");
                    }}
                    className="text-[10px] font-medium text-text-secondary hover:text-gold transition-colors"
                  >
                    前往工坊
                  </button>
                  {task.status === "running" && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCancelTask(
                          task.id,
                          task.kind,
                          task.projectId,
                        )
                      }
                      className="rounded border border-red-500/35 bg-red-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-red-400 hover:bg-red-500/20 transition-colors"
                    >
                      取消
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
