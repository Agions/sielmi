/**
 * sielmi v1.1.0 · useAgentWorkflow
 *
 * 6-Agent 多智能体协同流水线核心调度 Hook：
 * - 事件流与黑板产物分发抽离至 `agent/blackboard.ts`
 * - 检查点回退与 EDL 局部重算抽离至 `agent/useCheckpointActions.ts`
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  agentIpc,
  type AgentMessage,
  type Blackboard,
  type BreakpointRequest,
  type DagSnapshot,
  type Project,
  type QualityReport,
  type WorkflowProfile,
} from "@sielmi/ipc";
import { useProjectStore, useTaskStore } from "@sielmi/core";
import { useTauriEvent } from "./event";
import { toast } from "sonner";
import { logIgnored, showActionableError } from "../utils/toast";
import {
  dispatchBlackboardArtifacts,
  type AgentStreamEvent,
  type UseAgentWorkflowOptions,
} from "./agent/blackboard";
import { useCheckpointActions } from "./agent/useCheckpointActions";

export type { UseAgentWorkflowOptions };

export function useAgentWorkflow(options?: UseAgentWorkflowOptions) {
  const [isAgentRunning, setIsAgentRunning] = useState(false);
  const [agentAutoMode, setAgentAutoMode] = useState(true);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(-1);
  const [agentMessages, setAgentMessages] = useState<AgentMessage[]>([]);
  const [breakpoint, setBreakpoint] = useState<BreakpointRequest | null>(null);
  const [qualityReport, setQualityReport] = useState<QualityReport | null>(
    null,
  );
  const [dagSnapshot, setDagSnapshot] = useState<DagSnapshot | null>(null);
  const [blackboard, setBlackboard] = useState<Blackboard | null>(null);

  const currentProjectId = useProjectStore((s) => s.current?.id);
  const currentBundlePath = useProjectStore((s) => s.currentPath);
  const isMountedRef = useRef(true);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const applyBlackboard = useCallback((bb: Blackboard) => {
    setBlackboard(bb);
    dispatchBlackboardArtifacts(bb, optionsRef, setQualityReport);
  }, []);

  const syncBlackboardArtifacts = useCallback(async () => {
    try {
      const bb = currentProjectId
        ? await agentIpc.getBlackboard(currentProjectId)
        : await agentIpc.getBlackboard();
      if (!bb) return;
      applyBlackboard(bb);
    } catch (e) {
      console.error("同步黑板总线产物失败", e);
    }
  }, [applyBlackboard, currentProjectId]);

  const syncContextAndBlackboard = useCallback(async () => {
    try {
      const ctx = currentProjectId
        ? await agentIpc.getContext(currentProjectId)
        : await agentIpc.getContext();
      if (!isMountedRef.current || !ctx) return;
      if (ctx.messages) setAgentMessages(ctx.messages);
      if (ctx.blackboard) applyBlackboard(ctx.blackboard);
    } catch {
      await syncBlackboardArtifacts();
    }
  }, [applyBlackboard, currentProjectId, syncBlackboardArtifacts]);

  useEffect(() => {
    if (!currentProjectId || typeof agentIpc.sessionStatus !== "function") {
      return;
    }
    let cancelled = false;
    void agentIpc
      .sessionStatus(currentProjectId)
      .then((status) => {
        if (cancelled || !isMountedRef.current) return;
        const taskId = `agent:${currentProjectId}`;
        if (status === "running") {
          setIsAgentRunning(true);
          if (useTaskStore.getState().tasks[taskId]?.status !== "running") {
            useTaskStore.getState().start({
              id: taskId,
              kind: "agent",
              projectId: currentProjectId,
              label: "6-Agent 协同创作中...",
              percent: 15,
            });
          }
          void syncContextAndBlackboard();
        } else if (status === "paused") {
          setIsAgentRunning(false);
          void syncContextAndBlackboard();
        }
      })
      .catch((err) => {
        logIgnored("agent:sessionStatus", err);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId, syncContextAndBlackboard]);

  useTauriEvent<AgentStreamEvent & { project_id?: string }>(
    "agent://event",
    (e) => {
      if (!isMountedRef.current) return;
      const payload = e.payload;
      if (!payload) return;
      if (
        payload.project_id &&
        currentProjectId &&
        payload.project_id !== currentProjectId
      ) {
        return;
      }
      const taskId = `agent:${payload.project_id || currentProjectId || "default"}`;

      if (payload.type === "step_started") {
        const idx = payload.data?.step_idx ?? 0;
        setCurrentStepIndex(idx);
        optionsRef.current?.onStepChange?.(idx);
        useTaskStore
          .getState()
          .progress(
            taskId,
            Math.min(95, (idx + 1) * 15),
            "6-Agent 协同创作中...",
          );
        void syncContextAndBlackboard();
      } else if (payload.type === "breakpoint_required") {
        setBreakpoint(payload.data ?? null);
        setIsAgentRunning(false);
        useTaskStore.getState().finish(taskId);
        void syncContextAndBlackboard();
      } else if (payload.type === "dag_progress") {
        if (payload.data?.snapshot) {
          setDagSnapshot(payload.data.snapshot);
          const nodes = payload.data.snapshot.nodes ?? [];
          if (nodes.length > 0) {
            const doneCount = nodes.filter(
              (n) => n.status === "completed",
            ).length;
            useTaskStore
              .getState()
              .progress(taskId, Math.round((doneCount / nodes.length) * 100));
          }
        }
      } else if (payload.type === "critique_loop_triggered") {
        const data = payload.data;
        toast.info(
          `智能体反思回路 (第 ${data?.round}/${data?.max_rounds} 轮): 当前评分 ${data?.current_score} 分未达标，正进行针对性剧本优化...`,
        );
        void syncBlackboardArtifacts();
      } else if (payload.type === "quality_gate_evaluated") {
        if (payload.data) {
          const report = payload.data as QualityReport;
          setQualityReport(report);
          optionsRef.current?.onQualityEvaluated?.(report);
        }
        void syncBlackboardArtifacts();
      } else if (payload.type === "workflow_completed") {
        setIsAgentRunning(false);
        setCurrentStepIndex(6);
        useTaskStore.getState().finish(taskId);
        void syncContextAndBlackboard();
        if (optionsRef.current?.onWorkflowComplete) {
          optionsRef.current.onWorkflowComplete();
        } else {
          toast.success(
            "Multi-Agent 6-Agent 工作流全线交付完成！已自动切换至【草稿导出】视窗。",
          );
        }
      } else if (payload.type === "error") {
        setIsAgentRunning(false);
        const errMsg = payload.data?.message ?? "未知错误";
        useTaskStore.getState().fail(taskId, errMsg);
        showActionableError("Agent 协同异常", errMsg);
      }
    },
  );

  const startWorkflow = useCallback(
    async (
      project: Project,
      auto: boolean = true,
      workflowProfile?: WorkflowProfile,
    ) => {
      const pid = project.id || currentProjectId;
      const taskId = `agent:${pid || "default"}`;
      if (useTaskStore.getState().tasks[taskId]?.status === "running") {
        toast.info("当前工程的智能体工作流正在运行中");
        return;
      }

      useTaskStore.getState().start({
        id: taskId,
        kind: "agent",
        projectId: pid ?? null,
        label: "6-Agent 协同创作中...",
        percent: 5,
      });
      setIsAgentRunning(true);
      setBreakpoint(null);
      setCurrentStepIndex(0);
      setAgentMessages([]);
      setQualityReport(null);

      toast.info("DirectorAgent: 全局自适应多智能体协作流水线已启动！");

      try {
        if (currentBundlePath) {
          await agentIpc.start(
            project,
            auto,
            workflowProfile,
            currentBundlePath,
          );
        } else if (workflowProfile !== undefined) {
          await agentIpc.start(project, auto, workflowProfile);
        } else {
          await agentIpc.start(project, auto);
        }
        const req = pid ? await agentIpc.runDag(pid) : await agentIpc.runDag();
        if (req) {
          setBreakpoint(req);
          setIsAgentRunning(false);
          useTaskStore.getState().finish(taskId);
        } else {
          useTaskStore.getState().finish(taskId);
        }
        await syncBlackboardArtifacts();
        const ctx = pid
          ? await agentIpc.getContext(pid).catch(() => null)
          : await agentIpc.getContext().catch(() => null);
        if (ctx?.messages) setAgentMessages(ctx.messages);
      } catch (e: unknown) {
        useTaskStore
          .getState()
          .fail(taskId, e instanceof Error ? e.message : String(e));
        if (isMountedRef.current) {
          setIsAgentRunning(false);
          showActionableError("启动 Multi-Agent 异常", e);
        }
      }
    },
    [currentBundlePath, currentProjectId, syncBlackboardArtifacts],
  );

  const approveBreakpoint = useCallback(
    async (approved: boolean, feedback?: string) => {
      setBreakpoint(null);
      setIsAgentRunning(true);
      if (approved) {
        toast.success("已批准当前智能体产物，工作流继续执行 ➔");
      } else {
        toast.info(
          feedback
            ? `已携带靶向精修指令打回: ${feedback}`
            : "已打回重拟，智能体将重新生成方案",
        );
      }
      try {
        const nextReq = currentProjectId
          ? await agentIpc.resumeBreakpoint(
              approved ? "批准定稿并进入配音" : "重新微调剧本",
              feedback ?? null,
              currentProjectId,
            )
          : await agentIpc.resumeBreakpoint(
              approved ? "批准定稿并进入配音" : "重新微调剧本",
              feedback ?? null,
            );
        if (nextReq) {
          setBreakpoint(nextReq);
          setIsAgentRunning(false);
        }
        await syncBlackboardArtifacts();
        const ctx = currentProjectId
          ? await agentIpc.getContext(currentProjectId).catch(() => null)
          : await agentIpc.getContext().catch(() => null);
        if (ctx?.messages) setAgentMessages(ctx.messages);
      } catch (e: unknown) {
        if (isMountedRef.current) {
          setIsAgentRunning(false);
          showActionableError("恢复执行异常", e);
        }
      }
    },
    [currentProjectId, syncBlackboardArtifacts],
  );

  const resumeDagBreakpoint = useCallback(
    async (action: string, feedback?: string) => {
      const approved =
        !action.includes("打回") &&
        !action.includes("驳回") &&
        !action.includes("重拟");
      return approveBreakpoint(approved, feedback);
    },
    [approveBreakpoint],
  );

  const pauseWorkflow = useCallback(async () => {
    try {
      const ok = currentProjectId
        ? await agentIpc.pauseWorkflow(currentProjectId)
        : await agentIpc.pauseWorkflow();
      if (ok) {
        setIsAgentRunning(false);
        useTaskStore
          .getState()
          .cancel(`agent:${currentProjectId || "default"}`);
        toast.info("已发送安全中断信号，已完成节点产物已保留");
      }
      return ok;
    } catch (e: unknown) {
      showActionableError("中断工作流失败", e);
      return false;
    }
  }, [currentProjectId]);

  const setHitlGate = useCallback(
    async (nodeId: string, enabled: boolean) => {
      try {
        return currentProjectId
          ? await agentIpc.setHitlGate(nodeId, enabled, currentProjectId)
          : await agentIpc.setHitlGate(nodeId, enabled);
      } catch (e: unknown) {
        showActionableError("配置审核门禁失败", e);
        return false;
      }
    },
    [currentProjectId],
  );

  const checkpointActions = useCheckpointActions({
    currentProjectId,
    currentBundlePath,
    syncBlackboardArtifacts,
    setDagSnapshot,
  });

  const resetWorkflow = useCallback(() => {
    setIsAgentRunning(false);
    setCurrentStepIndex(-1);
    setBreakpoint(null);
    setAgentMessages([]);
    setQualityReport(null);
    setDagSnapshot(null);
    setBlackboard(null);
  }, []);

  return {
    isAgentRunning,
    agentAutoMode,
    setAgentAutoMode,
    currentStepIndex,
    agentMessages,
    breakpoint,
    qualityReport,
    dagSnapshot,
    blackboard,
    startWorkflow,
    runDagWorkflow: startWorkflow,
    approveBreakpoint,
    resumeDagBreakpoint,
    pauseWorkflow,
    setHitlGate,
    ...checkpointActions,
    resetWorkflow,
  };
}
