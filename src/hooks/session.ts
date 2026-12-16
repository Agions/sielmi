/**
 * sielmi v1.4.0 · useProductionSession
 *
 * 核心生产工作台会话领域 Hook:
 * - 工程生命周期自动管理 (最近打开工程 / 空白工程自初始化)
 * - Project.settings.workshop <-> useWorkshopStore 双向 SSOT 同步 (加载回填 + 800ms 防抖自动落盘)
 * - 5 轨 SSOT 标准时间轴响应式固化 (deriveStandardTimeline)
 * - Multi-Agent 编排与人机决策中断点审批驱动
 * - 全局快捷键 (⌘Z / ⇧⌘Z 撤销重做)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { showActionableError } from "../utils/toast";
import {
  isTauri,
  listen,
  projectIpc,
  scriptIpc,
  type Project,
  type ProjectRecord,
} from "@sielmi/ipc";
import { useAssets } from "@hooks/assets";
import { useAgentWorkflow } from "@hooks/agent";
import { useProject } from "@hooks/project";
import {
  useProjectStore,
  useWorkshopStore,
  usePlaybackStore,
  deriveStandardTimeline,
  type WorkshopSceneCut,
} from "@sielmi/core";

const AUTO_SAVE_DEBOUNCE_MS = 800;

// 模块级初始化互斥锁：防止 React StrictMode 双挂载或快速重渲染时重复创建空白工程
let inflightInitProject: Promise<ProjectRecord | null> | null = null;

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

  // 工坊领域 Store 状态（仅订阅 UI 渲染所需的少量字段，其余自动保存字段通过 store.subscribe 非响应式监听）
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

  // 真实工程数据同步
  const cachedRecord = qc.getQueryData<ProjectRecord>(["current-project"]);
  const currentProject: ProjectRecord | null = useMemo(() => {
    if (storeProject && storePath) {
      return { path: storePath, project: storeProject };
    }
    return cachedRecord ?? null;
  }, [storeProject, storePath, cachedRecord]);

  // 初始化最近打开工程或空白工程（带 in-flight 互斥锁与卸载守卫，防 StrictMode 重复建工程）
  useEffect(() => {
    if (currentProject) return;
    let mounted = true;

    const loadOrCreate = async (): Promise<ProjectRecord | null> => {
      const recents = await projectIpc.listRecent();
      if (recents && recents.length > 0 && recents[0]) {
        try {
          return await projectIpc.load(recents[0]);
        } catch {
          // 最近工程文件损坏或已移走时回退创建空白工程
        }
      }
      return await projectIpc.createBlank();
    };

    if (!inflightInitProject) {
      inflightInitProject = loadOrCreate().finally(() => {
        inflightInitProject = null;
      });
    }

    void inflightInitProject
      .then((rec) => {
        if (!mounted || !rec) return;
        qc.setQueryData(["current-project"], rec);
        setCurrentRecord(rec.path, rec.project);
        hydrateFromProject(rec.project);
      })
      .catch((err) => {
        if (!mounted) return;
        if (isTauri()) {
          showActionableError("初始化创作工程失败，请重试", err);
        }
      });

    return () => {
      mounted = false;
    };
  }, [currentProject, qc, setCurrentRecord, hydrateFromProject]);

  // 当切换工程 ID 时回填工坊持久化状态（hydrateFromProject 内部原子刷新 lastSavedSignature）
  useEffect(() => {
    const proj = currentProject?.project;
    if (!proj) return;
    if (hydratedProjectId !== proj.id) {
      hydrateFromProject(proj);
    }
  }, [currentProject?.project, hydratedProjectId, hydrateFromProject]);

  // 提取主视频路径与时长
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

  // Multi-Agent 智能体编排工作流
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

  // 工坊状态防抖 800ms 自动落盘至 .sielmi/project.db（使用 store.subscribe 避免每次击键/拖动触发 /prod 整树重渲染）
  const currentProjectRef = useRef(currentProject);
  currentProjectRef.current = currentProject;

  useEffect(() => {
    const rec = currentProject;
    if (!rec?.path || !rec.project || hydratedProjectId !== rec.project.id) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;

    const scheduleSaveIfDirty = () => {
      const latestRec = currentProjectRef.current;
      if (!latestRec?.path || !latestRec.project) return;
      const ws = useWorkshopStore.getState();
      if (ws.hydratedProjectId !== latestRec.project.id) return;

      const workshopPersisted = ws.toWorkshopPersistedState();
      const fullSig = `${latestRec.project.id}::${JSON.stringify(workshopPersisted)}`;
      if (ws.lastSavedSignature === fullSig) {
        return;
      }

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const activeRec = currentProjectRef.current;
        if (!activeRec?.path || !activeRec.project) return;
        const latestWs = useWorkshopStore.getState();
        if (latestWs.hydratedProjectId !== activeRec.project.id) return;
        const latestPersisted = latestWs.toWorkshopPersistedState();
        const latestSig = `${activeRec.project.id}::${JSON.stringify(latestPersisted)}`;
        if (latestWs.lastSavedSignature === latestSig) return;

        const cutsSecs = latestWs.sceneCuts
          .map((sc) => sc.cutSec)
          .filter((n): n is number => typeof n === "number");
        const activeMedia = activeRec.project.media_files?.[0];
        const vidDur = activeMedia?.duration_seconds ?? 60.0;
        const stdTimeline = deriveStandardTimeline({
          videoPath: activeMedia?.path,
          videoDuration: vidDur,
          sceneCuts: cutsSecs,
          voicePath: latestWs.voiceAudioPath,
          voiceDuration: latestWs.voiceDuration,
          subtitles: latestWs.subtitleSegments,
          bgmPath: latestWs.bgmPath,
          ambientPath: latestWs.ambientPath,
        });

        const nextProject: Project = {
          ...activeRec.project,
          timeline:
            stdTimeline.tracks.some((t) => t.clips.length > 0)
              ? stdTimeline
              : activeRec.project.timeline,
          settings: {
            ...activeRec.project.settings,
            workshop: latestPersisted,
          },
        };

        setCurrentRecord(activeRec.path, nextProject);
        qc.setQueryData(["current-project"], {
          path: activeRec.path,
          project: nextProject,
        });
        void projectIpc
          .save(activeRec.path, nextProject)
          .then(() => {
            useWorkshopStore.getState().setLastSavedSignature(latestSig);
          })
          .catch((err) => {
            toast.error("自动保存工程失败，请检查磁盘权限或手动保存", {
              description: err instanceof Error ? err.message : String(err),
            });
          });
      }, AUTO_SAVE_DEBOUNCE_MS);
    };

    scheduleSaveIfDirty();
    const unsubscribe = useWorkshopStore.subscribe(scheduleSaveIfDirty);

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [currentProject?.path, currentProject?.project?.id, hydratedProjectId, setCurrentRecord, qc]);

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

  // 导入本地视频素材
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
    } catch {
      toast.error("选择视频素材失败");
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

  // 工作台键盘快捷键: Space (播控) + ⌘S (立即保存) + ⌘Z/⇧⌘Z (撤销/重做)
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
