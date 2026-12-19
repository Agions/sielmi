import { useCallback } from "react";
import { toast } from "sonner";
import {
  agentIpc,
  type AgentCheckpointRecord,
  type DagSnapshot,
  type EdlOp,
} from "@sielmi/ipc";
import { getErrorMessage } from "@sielmi/utils";

interface UseCheckpointActionsArgs {
  currentProjectId?: string;
  currentBundlePath: string | null;
  syncBlackboardArtifacts: () => Promise<void>;
  setDagSnapshot: (snap: DagSnapshot | null) => void;
}

export function useCheckpointActions({
  currentProjectId,
  currentBundlePath,
  syncBlackboardArtifacts,
  setDagSnapshot,
}: UseCheckpointActionsArgs) {
  const rollbackScript = useCallback(
    async (version: number) => {
      try {
        const ok = currentProjectId
          ? await agentIpc.rollbackScript(version, currentProjectId)
          : await agentIpc.rollbackScript(version);
        if (ok) {
          await syncBlackboardArtifacts();
          toast.success(`已成功回退至剧本版本 v${version}`);
        } else {
          toast.error(`回退版本失败: 未找到版本 v${version}`);
        }
      } catch (e: unknown) {
        toast.error(`版本回退异常: ${getErrorMessage(e)}`);
      }
    },
    [currentProjectId, syncBlackboardArtifacts],
  );

  const applyEdlPatch = useCallback(
    async (ops: EdlOp[]) => {
      try {
        const applied = currentProjectId
          ? await agentIpc.applyEdlPatch(ops, currentProjectId)
          : await agentIpc.applyEdlPatch(ops);
        if (applied > 0) {
          await syncBlackboardArtifacts();
          const snap = currentProjectId
            ? await agentIpc.getDagSnapshot(currentProjectId)
            : await agentIpc.getDagSnapshot();
          if (snap) setDagSnapshot(snap);
          toast.success(
            `已应用 ${applied} 项剪辑修正，下游装配节点已标记局部重算`,
          );
        }
        return applied;
      } catch (e: unknown) {
        toast.error(`应用剪辑修正失败: ${getErrorMessage(e)}`);
        return 0;
      }
    },
    [currentProjectId, setDagSnapshot, syncBlackboardArtifacts],
  );

  const listCheckpoints = useCallback(
    async (sessionId: string): Promise<AgentCheckpointRecord[]> => {
      try {
        return await agentIpc.listCheckpoints(
          sessionId,
          currentProjectId ?? null,
          currentBundlePath ?? null,
        );
      } catch (e: unknown) {
        toast.error(`读取检查点历史失败: ${getErrorMessage(e)}`);
        return [];
      }
    },
    [currentBundlePath, currentProjectId],
  );

  const rollbackToCheckpoint = useCallback(
    async (checkpointId: string, humanPatchJson?: string | null) => {
      try {
        const forked = await agentIpc.rollbackToCheckpoint(
          checkpointId,
          humanPatchJson ?? null,
          currentProjectId ?? null,
          currentBundlePath ?? null,
        );
        if (forked) {
          await syncBlackboardArtifacts();
          toast.success(`已回退并分叉至检查点 ${checkpointId}`);
        }
        return forked;
      } catch (e: unknown) {
        toast.error(`检查点回退异常: ${getErrorMessage(e)}`);
        return null;
      }
    },
    [currentBundlePath, currentProjectId, syncBlackboardArtifacts],
  );

  return {
    rollbackScript,
    applyEdlPatch,
    listCheckpoints,
    rollbackToCheckpoint,
  };
}
