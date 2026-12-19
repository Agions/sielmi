import { useCallback, useState } from "react";
import { toast } from "sonner";
import {
  assetsIpc,
  exportIpc,
  type DedupOptions,
  type FissionProgressPayload,
  type ProjectRecord,
  type RenderProgressPayload,
} from "@sielmi/ipc";
import type { SubtitleStyleKind } from "@sielmi/core";
import { formatBytes } from "@sielmi/utils";
import { showActionableError } from "../../utils/toast";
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
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderPhase, setRenderPhase] = useState("");
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [renderedVideoPath, setRenderedVideoPath] = useState<string | null>(
    null,
  );

  const [isFissioning, setIsFissioning] = useState(false);
  const [fissionCount, setFissionCount] = useState(3);
  const [fissionProgress, setFissionProgress] = useState(0);
  const [fissionMessage, setFissionMessage] = useState("");

  const handleRenderVideo = useCallback(
    async (presetName: string) => {
      const mediaFile = currentProject?.project?.media_files?.[0]?.path;
      if (!mediaFile) {
        toast.error("未检测到主摄视频素材，请先导入素材");
        return;
      }

      setIsRendering(true);
      setActivePreset(presetName);
      setRenderProgress(0);
      setRenderPhase("启动 FFmpeg 硬件加速压制引擎...");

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
          },
          (progress: RenderProgressPayload) => {
            setRenderProgress(Math.round(progress.percent));
            setRenderPhase(
              progress.phase === "completed"
                ? "压制合成已完成"
                : `正在渲染 (${progress.timeSeconds.toFixed(1)}s)`,
            );
          },
        );
        void assetsIpc.authorizePath(res.outputPath).catch(() => {});

        setRenderedVideoPath(res.outputPath);
        toast.success(`${presetName} 格式压制渲染成功！`, {
          description: `成片已保存至: ${res.outputPath} (文件大小: ${formatBytes(res.sizeBytes)})`,
        });
      } catch (e: unknown) {
        showActionableError("视频压制渲染失败", e, {
          fallbackDescription: "请检查 FFmpeg 与素材参数",
        });
      } finally {
        setIsRendering(false);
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

  const handleBatchFission = useCallback(async () => {
    const mediaFile = currentProject?.project?.media_files?.[0]?.path;
    if (!mediaFile) {
      toast.error("未检测到主摄视频素材，请先导入素材");
      return;
    }

    setIsFissioning(true);
    setFissionProgress(0);
    setFissionMessage(`启动 ${fissionCount} 份多版本母带导出流水线...`);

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
        },
        (progress: FissionProgressPayload) => {
          setFissionProgress(Math.round(progress.percent));
          setFissionMessage(progress.message);
        },
      );

      toast.success(`成功批量导出 ${res.variants.length} 份定制母带！`, {
        description: "各版本参数差异化适配，可直接分发各平台渠道",
      });
    } catch (e: unknown) {
      showActionableError("批量导出失败", e, {
        fallbackDescription: "请检查 FFmpeg 与素材参数",
      });
    } finally {
      setIsFissioning(false);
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
    handleBatchFission,
  };
}
