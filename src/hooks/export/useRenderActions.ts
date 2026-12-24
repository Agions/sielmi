import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { ask } from "@tauri-apps/plugin-dialog";
import {
  assetsIpc,
  exportIpc,
  isTauri,
  type DedupOptions,
  type FissionProgressPayload,
  type ProjectRecord,
  type RenderProgressPayload,
} from "@sielmi/ipc";
import { useTaskStore, type SubtitleStyleKind } from "@sielmi/core";
import { formatBytes } from "@sielmi/utils";
import { isCancelledError, showActionableError } from "../../utils/toast";
import { extractCutPoints, mapSubtitlesForExport } from "./types";

interface UseRenderActionsArgs {
  currentProject: ProjectRecord | null;
  antiDupZoom: number;
  enableAmbientBlur: boolean;
  voiceAudioPath?: string | null;
  subtitles: { id: string; text: string; start: number; duration: number }[];
  sceneCuts: { id: number; time: string; tag: string; emotion: string }[];
  bgmPath: string | null;
  bgmVolume: number;
  enableAudioDucking: boolean;
  subtitleStyle: SubtitleStyleKind;
  buildDedupOptions: (forPreflight?: boolean) => DedupOptions;
}

function makeJobId(prefix: string): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useRenderActions({
  currentProject,
  antiDupZoom,
  enableAmbientBlur,
  voiceAudioPath,
  subtitles,
  sceneCuts,
  bgmPath,
  bgmVolume,
  enableAudioDucking,
  subtitleStyle,
  buildDedupOptions,
}: UseRenderActionsArgs) {
  const tasks = useTaskStore((s) => s.tasks);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [renderedVideoPath, setRenderedVideoPath] = useState<string | null>(
    null,
  );
  const [lastRenderJobId, setLastRenderJobId] = useState<string | null>(null);
  const [fissionCount, setFissionCount] = useState(3);
  const [lastFissionJobId, setLastFissionJobId] = useState<string | null>(null);

  const runningRenderTask = useMemo(
    () =>
      Object.values(tasks).find(
        (t) => t.kind === "render" && t.status === "running",
      ) ?? null,
    [tasks],
  );
  const runningFissionTask = useMemo(
    () =>
      Object.values(tasks).find(
        (t) => t.kind === "fission" && t.status === "running",
      ) ?? null,
    [tasks],
  );

  const activeRenderTask =
    runningRenderTask ??
    (lastRenderJobId ? (tasks[lastRenderJobId] ?? null) : null);
  const activeFissionTask =
    runningFissionTask ??
    (lastFissionJobId ? (tasks[lastFissionJobId] ?? null) : null);

  const isRendering = Boolean(runningRenderTask);
  const renderProgress = activeRenderTask
    ? Math.round(activeRenderTask.percent)
    : 0;
  const renderPhase = activeRenderTask?.label ?? "";

  const isFissioning = Boolean(runningFissionTask);
  const fissionProgress = activeFissionTask
    ? Math.round(activeFissionTask.percent)
    : 0;
  const fissionMessage = activeFissionTask?.label ?? "";

  const handleRenderVideo = useCallback(
    async (presetName: string) => {
      const hasRunningRender = Object.values(
        useTaskStore.getState().tasks,
      ).some((t) => t.kind === "render" && t.status === "running");
      if (hasRunningRender) {
        toast.info("已有视频压制任务正在进行中");
        return;
      }

      const mediaFile = currentProject?.project?.media_files?.[0]?.path;
      if (!mediaFile) {
        showActionableError("未检测到主摄视频素材，请先导入素材");
        return;
      }

      const jobId = makeJobId("render");
      const projectId = currentProject?.project?.id ?? null;
      setLastRenderJobId(jobId);
      useTaskStore.getState().start({
        id: jobId,
        kind: "render",
        projectId,
        label: `正在压制 ${presetName}...`,
        percent: 0,
      });
      setActivePreset(presetName);

      try {
        const cutPoints = extractCutPoints(sceneCuts);
        const res = await exportIpc.renderVideo(
          {
            videoPath: mediaFile,
            voicePath: voiceAudioPath ?? null,
            subtitles: mapSubtitlesForExport(subtitles),
            platformPreset: presetName,
            antiDupZoom,
            enableAmbientBlur,
            dedup: buildDedupOptions(false),
            outputPath: null,
            sceneCuts: cutPoints,
            bgmPath: bgmPath ?? null,
            bgmVolume,
            enableAudioDucking,
            subtitleStyle,
            jobId,
          },
          (progress: RenderProgressPayload) => {
            useTaskStore
              .getState()
              .progress(
                jobId,
                progress.percent,
                progress.phase === "completed"
                  ? "压制合成已完成"
                  : `正在渲染 (${progress.timeSeconds.toFixed(1)}s)`,
              );
          },
        );
        void assetsIpc.authorizePath(res.outputPath).catch(() => {});

        useTaskStore.getState().finish(jobId);
        setRenderedVideoPath(res.outputPath);
        toast.success(`${presetName} 格式压制渲染成功！`, {
          description: `成片已保存至: ${res.outputPath} (文件大小: ${formatBytes(res.sizeBytes)})`,
        });
      } catch (e: unknown) {
        if (isCancelledError(e)) {
          useTaskStore.getState().cancel(jobId);
          toast.info("已取消");
        } else {
          const msg = e instanceof Error ? e.message : String(e);
          useTaskStore.getState().fail(jobId, msg);
          showActionableError("视频压制渲染失败", e, {
            fallbackDescription: "请检查 FFmpeg 与素材参数",
          });
        }
      } finally {
        setActivePreset(null);
      }
    },
    [
      currentProject,
      sceneCuts,
      voiceAudioPath,
      subtitles,
      antiDupZoom,
      enableAmbientBlur,
      buildDedupOptions,
      bgmPath,
      bgmVolume,
      enableAudioDucking,
      subtitleStyle,
    ],
  );

  const handleCancelRender = useCallback(async () => {
    const task = Object.values(useTaskStore.getState().tasks).find(
      (t) => t.kind === "render" && t.status === "running",
    );
    if (!task) return;
    if (isTauri()) {
      const ok = await ask(
        "确定要取消当前视频压制渲染吗？未完成的临时文件将被清理。",
        {
          title: "取消渲染",
          kind: "warning",
          okLabel: "取消渲染",
          cancelLabel: "继续渲染",
        },
      );
      if (!ok) return;
    }
    try {
      await exportIpc.cancel(task.id);
      useTaskStore.getState().cancel(task.id);
    } catch (e) {
      showActionableError("取消渲染失败", e);
    }
  }, []);

  const handleBatchFission = useCallback(async () => {
    const hasRunningFission = Object.values(useTaskStore.getState().tasks).some(
      (t) => t.kind === "fission" && t.status === "running",
    );
    if (hasRunningFission) {
      toast.info("已有批量裂变任务正在进行中");
      return;
    }

    const mediaFile = currentProject?.project?.media_files?.[0]?.path;
    if (!mediaFile) {
      showActionableError("未检测到主摄视频素材，请先导入素材");
      return;
    }

    const jobId = makeJobId("fission");
    const projectId = currentProject?.project?.id ?? null;
    setLastFissionJobId(jobId);
    useTaskStore.getState().start({
      id: jobId,
      kind: "fission",
      projectId,
      label: `启动 ${fissionCount} 份多版本母带导出流水线...`,
      percent: 0,
    });

    try {
      const cutPoints = extractCutPoints(sceneCuts);
      const res = await exportIpc.batchFission(
        {
          videoPath: mediaFile,
          voicePath: voiceAudioPath ?? null,
          subtitles: mapSubtitlesForExport(subtitles),
          platformPreset: "抖音 / TikTok (9:16)",
          baseDedup: buildDedupOptions(false),
          count: fissionCount,
          outputDir: null,
          sceneCuts: cutPoints,
          bgmPath: bgmPath ?? null,
          bgmVolume,
          enableAudioDucking,
          subtitleStyle,
          jobId,
        },
        (progress: FissionProgressPayload) => {
          useTaskStore
            .getState()
            .progress(jobId, progress.percent, progress.message);
        },
      );

      useTaskStore.getState().finish(jobId);
      toast.success(`成功批量导出 ${res.variants.length} 份定制母带！`, {
        description: "各版本参数差异化适配，可直接分发各平台渠道",
      });
    } catch (e: unknown) {
      if (isCancelledError(e)) {
        useTaskStore.getState().cancel(jobId);
        toast.info("已取消");
      } else {
        const msg = e instanceof Error ? e.message : String(e);
        useTaskStore.getState().fail(jobId, msg);
        showActionableError("批量导出失败", e, {
          fallbackDescription: "请检查 FFmpeg 与素材参数",
        });
      }
    }
  }, [
    currentProject,
    fissionCount,
    sceneCuts,
    voiceAudioPath,
    subtitles,
    buildDedupOptions,
    bgmPath,
    bgmVolume,
    enableAudioDucking,
    subtitleStyle,
  ]);

  const handleCancelFission = useCallback(async () => {
    const task = Object.values(useTaskStore.getState().tasks).find(
      (t) => t.kind === "fission" && t.status === "running",
    );
    if (!task) return;
    if (isTauri()) {
      const ok = await ask("确定要取消批量裂变任务吗？已完成的成片将保留。", {
        title: "取消批量导出",
        kind: "warning",
        okLabel: "取消导出",
        cancelLabel: "继续导出",
      });
      if (!ok) return;
    }
    try {
      await exportIpc.cancel(task.id);
      useTaskStore.getState().cancel(task.id);
    } catch (e) {
      showActionableError("取消批量导出失败", e);
    }
  }, []);

  return {
    isRendering,
    renderProgress,
    renderPhase,
    activePreset,
    renderedVideoPath,
    isFissioning,
    fissionCount,
    setFissionCount,
    fissionProgress,
    fissionMessage,
    handleRenderVideo,
    handleCancelRender,
    handleBatchFission,
    handleCancelFission,
  };
}
