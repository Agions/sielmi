/**
 * sielmi · 全局后台任务状态 (渲染 / 批量裂变 / Agent DAG)
 *
 * 脱离局部组件生命周期，支持跨页面导航保留进度、并发防重入、
 * TopBar 进度聚合、系统通知与 Dock/任务栏进度条同步。
 */

import { create } from "zustand";

export type TaskKind = "render" | "fission" | "agent";
export type TaskStatus = "running" | "done" | "failed" | "cancelled";

export interface AppTask {
  id: string;
  kind: TaskKind;
  projectId: string | null;
  label: string;
  percent: number;
  status: TaskStatus;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

interface TaskState {
  tasks: Record<string, AppTask>;
  start: (task: {
    id: string;
    kind: TaskKind;
    projectId?: string | null;
    label: string;
    percent?: number;
  }) => void;
  progress: (id: string, percent: number, label?: string) => void;
  finish: (id: string) => void;
  fail: (id: string, error?: string) => void;
  cancel: (id: string) => void;
  clearFinished: () => void;
}

export function selectRunningTasks(state: TaskState): AppTask[] {
  return Object.values(state.tasks).filter((t) => t.status === "running");
}

export function selectAnyRunning(state: TaskState): boolean {
  return Object.values(state.tasks).some((t) => t.status === "running");
}

export const useTaskStore = create<TaskState>()((set) => ({
  tasks: {},
  start: ({ id, kind, projectId = null, label, percent = 0 }) =>
    set((state) => ({
      tasks: {
        ...state.tasks,
        [id]: {
          id,
          kind,
          projectId,
          label,
          percent: Math.max(0, Math.min(100, percent)),
          status: "running",
          startedAt: Date.now(),
        },
      },
    })),
  progress: (id, percent, label) =>
    set((state) => {
      const existing = state.tasks[id];
      if (!existing || existing.status !== "running") return state;
      return {
        tasks: {
          ...state.tasks,
          [id]: {
            ...existing,
            percent: Math.max(0, Math.min(100, percent)),
            label: label ?? existing.label,
          },
        },
      };
    }),
  finish: (id) =>
    set((state) => {
      const existing = state.tasks[id];
      if (!existing) return state;
      return {
        tasks: {
          ...state.tasks,
          [id]: {
            ...existing,
            percent: 100,
            status: "done",
            finishedAt: Date.now(),
          },
        },
      };
    }),
  fail: (id, error) =>
    set((state) => {
      const existing = state.tasks[id];
      if (!existing) return state;
      return {
        tasks: {
          ...state.tasks,
          [id]: {
            ...existing,
            status: "failed",
            error,
            finishedAt: Date.now(),
          },
        },
      };
    }),
  cancel: (id) =>
    set((state) => {
      const existing = state.tasks[id];
      if (!existing) return state;
      return {
        tasks: {
          ...state.tasks,
          [id]: {
            ...existing,
            status: "cancelled",
            finishedAt: Date.now(),
          },
        },
      };
    }),
  clearFinished: () =>
    set((state) => {
      const next: Record<string, AppTask> = {};
      for (const [id, t] of Object.entries(state.tasks)) {
        if (t.status === "running") next[id] = t;
      }
      return { tasks: next };
    }),
}));
