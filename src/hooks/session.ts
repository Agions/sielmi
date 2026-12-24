/**
 * sielmi v1.4.0 · useProductionSession
 *
 * 核心生产工作台会话领域 Hook：
 * - 工程初始化、水合与防抖落盘抽离至 `session/useProjectLifecycle.ts`
 * - 全局工作台快捷键抽离至 `session/useSessionShortcuts.ts`
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { showActionableError } from "../utils/toast";
import { isTauri, listen, scriptIpc, type ProjectRecord } from "@sielmi/ipc";
import { useAssets } from "@hooks/assets";
import { useAgentWorkflow } from "@hooks/agent";
import { useProject } from "@hooks/project";
import {
  usePlaybackStore,
  useProjectStore,
  useWorkshopStore,
  type WorkshopSceneCut,
} from "@sielmi/core";
import { useProjectLifecycle } from "./session/useProjectLifecycle";
import { useSessionShortcuts } from "./session/useSessionShortcuts";

export function useProductionSession() {
  const qc = useQueryClient();
  const setCurrentRecord = useProjectStore((s) => s.setCurrentRecord);
  const storeProject = useProjectStore((s) => s.current);
  const storePath = useProjectStore((s) => s.currentPath);
  const { importFromPaths, items: mediaItems } = useAssets();
  const {
    undo: undoProject,
    redo: redoProject,
    rename: renameProject,
    save: saveProject,
  } = useProject();

  const [showImport, setShowImport] = useState(false);

  const hydratedProjectId = useWorkshopStore((s) => s.hydratedProjectId);
  const hydrateFromProject = useWorkshopStore((s) => s.hydrateFromProject);
  const setActiveWorkshop = useWorkshopStore((s) => s.setActiveWorkshop);
  const setActiveTab = useWorkshopStore((s) => s.setActiveTab);
  const setSceneCuts = useWorkshopStore((s) => s.setSceneCuts);
  const setScriptText = useWorkshopStore((s) => s.setScriptText);
  const setVoiceAudioPath = useWorkshopStore((s) => s.setVoiceAudioPath);
  const setVoiceDuration = useWorkshopStore((s) => s.setVoiceDuration);
  const setSubtitleSegments = useWorkshopStore((s) => s.setSubtitleSegments);
  const setIsGeneratingScript = useWorkshopStore(
    (s) => s.setIsGeneratingScript,
  );
  const markDirty = useWorkshopStore((s) => s.markDirty);
  const resetAllDirty = useWorkshopStore((s) => s.resetAllDirty);
  const workflowProfile = useWorkshopStore((s) => s.workflowProfile);

  const cachedRecord = qc.getQueryData<ProjectRecord>(["current-project"]);
  const currentProject: ProjectRecord | null = useMemo(() => {
    if (storeProject && storePath) {
      return { path: storePath, project: storeProject };
    }
    return cachedRecord ?? null;
  }, [storeProject, storePath, cachedRecord]);

  useProjectLifecycle({
    qc,
    currentProject,
    hydratedProjectId,
    setCurrentRecord,
    hydrateFromProject,
  });

  useSessionShortcuts({
    saveProject,
    undoProject,
    redoProject,
  });

  const mediaPath = useMemo(() => {
    if (
      currentProject?.project?.media_files &&
      currentProject.project.media_files.length > 0
    ) {
      return currentProject.project.media_files[0]?.path ?? null;
    }
    if (mediaItems && mediaItems.length > 0) {
      return mediaItems[0]?.path ?? null;
    }
    return null;
  }, [currentProject?.project?.media_files, mediaItems]);

  const hasUploadedVideo = Boolean(mediaPath);

  const mediaDuration = useMemo(() => {
    const dur =
      currentProject?.project?.media_files?.[0]?.duration_seconds ??
      mediaItems?.[0]?.duration_seconds;
    return typeof dur === "number" && dur > 0 ? dur : 0;
  }, [currentProject?.project?.media_files, mediaItems]);

  useEffect(() => {
    if (mediaDuration > 0) {
      usePlaybackStore.getState().setDuration(mediaDuration);
    }
  }, [mediaDuration]);

  const {
    isAgentRunning,
    agentAutoMode,
    setAgentAutoMode,
    currentStepIndex,
    dagSnapshot,
    agentMessages,
    breakpoint,
    blackboard,
    startWorkflow,
    approveBreakpoint,
  } = useAgentWorkflow({
    onWorkflowComplete: () => {
      setActiveWorkshop("export");
      setActiveTab("export");
      resetAllDirty();
      toast.success("Multi-Agent 全流程生产完成，已直通矩阵交付工坊！");
    },
    onSceneCutsGenerated: (cuts) => {
      const workshopCuts: WorkshopSceneCut[] = cuts.map((c) => ({
        id: c.id,
        time: c.time,
        tag: c.tag,
        emotion: c.emotion,
        cutSec: c.cutSec,
      }));
      setSceneCuts(workshopCuts);
      markDirty("scenesDirty", false);
      markDirty("timelineDirty", true);
      markDirty("exportDirty", true);
    },
    onScriptGenerated: (script) => {
      setScriptText(script);
      markDirty("scriptDirty", false);
      markDirty("voiceDirty", true);
      markDirty("exportDirty", true);
    },
    onVoiceGenerated: (audioPath, dur) => {
      setVoiceAudioPath(audioPath);
      setVoiceDuration(dur);
      markDirty("voiceDirty", false);
      markDirty("timelineDirty", true);
      markDirty("exportDirty", true);
    },
    onSubtitlesGenerated: (subs) => {
      setSubtitleSegments(subs);
      markDirty("timelineDirty", false);
      markDirty("exportDirty", true);
    },
  });

  const handleStartMultiAgent = useCallback(
    async (auto: boolean = true) => {
      if (!currentProject?.project) return;
      setActiveWorkshop("script");
      setActiveTab("agent");
      const currentProfile = useWorkshopStore.getState().workflowProfile;
      await startWorkflow(currentProject.project, auto, currentProfile);
    },
    [currentProject, startWorkflow, setActiveWorkshop, setActiveTab],
  );

  const handleDirectImportVideo = useCallback(async () => {
    try {
      const selected = await openDialog({
        multiple: true,
        filters: [
          {
            name: "短剧/视频素材 (Video)",
            extensions: ["mp4", "mov", "mkv", "avi", "webm"],
          },
        ],
      });
      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected];
        if (paths.length > 0) {
          const added = await importFromPaths(paths);
          if (
            added &&
            added[0]?.duration_seconds &&
            added[0].duration_seconds > 0
          ) {
            usePlaybackStore.getState().setDuration(added[0].duration_seconds);
          }
          markDirty("scenesDirty", true);
          markDirty("scriptDirty", true);
          markDirty("timelineDirty", true);
          markDirty("exportDirty", true);
          toast.success(`已导入 ${paths.length} 条视频素材至工作台`);
        }
      }
    } catch (err) {
      showActionableError("选择视频素材失败", err);
    }
  }, [importFromPaths, markDirty]);

  const handleApproveBreakpoint = useCallback(
    async (approved: boolean, feedback?: string) => {
      await approveBreakpoint(approved, feedback);
    },
    [approveBreakpoint],
  );

  const handleScriptGenerate = useCallback(async () => {
    setIsGeneratingScript(true);
    let unlisten: (() => void) | undefined;
    let streamedBuffer = "";
    try {
      if (isTauri()) {
        unlisten = await listen<string>("script:token", (ev) => {
          const chunk = ev.payload;
          if (!chunk || chunk.startsWith("[AI 智能体初始化")) return;
          streamedBuffer += chunk;
          setScriptText(streamedBuffer);
        }).catch(() => undefined);
      }

      const activeMedia = currentProject?.project?.media_files?.[0];
      const videoDuration = activeMedia?.duration_seconds || 30.0;
      const targetWords = Math.max(40, Math.round(videoDuration * 4.3));

      const { userPrompt, scriptStyle, llmProvider } =
        useWorkshopStore.getState();
      const resp = await scriptIpc.generate({
        prompt: userPrompt || "短剧第一人称独白反转",
        style: scriptStyle,
        provider: llmProvider,
        apiKey: null,
        baseUrl: null,
        model: null,
        emotionDensity: null,
        wordCountTarget: targetWords,
        videoDurationSec: videoDuration,
        videoPath: mediaPath,
        hookStyle: "conflict",
        includeHook: true,
        imagesBase64: null,
      });
      setScriptText(resp.text);
      markDirty("voiceDirty", true);
      markDirty("exportDirty", true);
      toast.success(
        `ScreenwriterAgent: AI 独白脚本生成完成（精准适配 ${videoDuration.toFixed(1)}s 画面，约 ${resp.wordCount} 字）！`,
      );
    } catch (err) {
      showActionableError("剧本文案生成失败", err, {
        fallbackDescription: "请在设置中心检查大模型 API 密钥或网络连通性",
      });
    } finally {
      unlisten?.();
      setIsGeneratingScript(false);
    }
  }, [
    currentProject?.project?.media_files,
    mediaPath,
    setIsGeneratingScript,
    setScriptText,
    markDirty,
  ]);

  return {
    currentProject,
    hasUploadedVideo,
    mediaPath,
    mediaDuration,
    showImport,
    setShowImport,
    isAgentRunning,
    agentAutoMode,
    setAgentAutoMode,
    currentStepIndex,
    dagSnapshot,
    workflowProfile,
    agentMessages,
    breakpoint,
    blackboard,
    undoProject,
    redoProject,
    renameProject,
    handleStartMultiAgent,
    handleDirectImportVideo,
    handleApproveBreakpoint,
    handleScriptGenerate,
  };
}
