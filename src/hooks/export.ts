/**
 * sielmi v1.4.0 · useExportController · 导出工坊状态与事件编排 Hook
 *
 * 按策略拆分为模块化子 Hook：
 * - `useRenderActions`：MP4 硬件压制与批量母带裂变
 * - `useDraftAndPackActions`：剪映草稿、FCPXML 与 `.sielmi-pack` 模板包导入导出
 */

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  assetsIpc,
  exportIpc,
  type DedupIntensity,
  type DedupOptions,
  type PreFlightDedupReport,
} from "@sielmi/ipc";
import { useWorkshopStore } from "@sielmi/core";
import { basename } from "@sielmi/utils";
import { showActionableError } from "../utils/toast";
import {
  DEFAULT_MASTERING_CONFIG,
  MASTERING_PRESETS,
  type MasteringConfig,
  type UseExportControllerArgs,
} from "./export/types";
import { useRenderActions } from "./export/useRenderActions";
import { useDraftAndPackActions } from "./export/useDraftAndPackActions";

export { DEFAULT_MASTERING_CONFIG, type MasteringConfig, type UseExportControllerArgs };

export function useExportController({
  currentProject,
  antiDupZoom,
  onAntiDupZoomChange,
  enableAmbientBlur,
  voiceAudioPath,
  voiceDuration = 0,
  subtitles = [],
  sceneCuts = [],
}: UseExportControllerArgs) {
  const subtitleStyle = useWorkshopStore((s) => s.subtitleStyle);
  const setSubtitleStyle = useWorkshopStore((s) => s.setSubtitleStyle);
  const enableAudioDucking = useWorkshopStore((s) => s.enableAudioDucking);
  const setEnableAudioDucking = useWorkshopStore((s) => s.setEnableAudioDucking);
  const ambientPath = useWorkshopStore((s) => s.ambientPath);
  const setAmbientPath = useWorkshopStore((s) => s.setAmbientPath);
  const ambientVolume = useWorkshopStore((s) => s.ambientVolume);
  const setAmbientVolume = useWorkshopStore((s) => s.setAmbientVolume);
  const bgmPath = useWorkshopStore((s) => s.bgmPath);
  const setBgmPath = useWorkshopStore((s) => s.setBgmPath);
  const bgmVolume = useWorkshopStore((s) => s.bgmVolume);
  const setBgmVolume = useWorkshopStore((s) => s.setBgmVolume);
  const bgmDuckingLevel = useWorkshopStore((s) => s.bgmDuckingLevel);
  const setBgmDuckingLevel = useWorkshopStore((s) => s.setBgmDuckingLevel);
  const dedupIntensity = useWorkshopStore((s) => s.dedupIntensity);
  const setDedupIntensity = useWorkshopStore((s) => s.setDedupIntensity);
  const subtitleMaskMode = useWorkshopStore((s) => s.subtitleMaskMode);
  const setSubtitleMaskMode = useWorkshopStore((s) => s.setSubtitleMaskMode);

  const [mastering, setMastering] = useState<MasteringConfig>(
    DEFAULT_MASTERING_CONFIG,
  );
  const patchMastering = useCallback((patch: Partial<MasteringConfig>) => {
    setMastering((prev) => ({ ...prev, ...patch }));
  }, []);
  const [showAdvancedDedup, setShowAdvancedDedup] = useState(false);
  const [preflightReport, setPreflightReport] =
    useState<PreFlightDedupReport | null>(null);
  const [isEvaluatingPreflight, setIsEvaluatingPreflight] = useState(false);

  const ambientLabel = ambientPath ? basename(ambientPath) || "未挂载" : "未挂载";
  const bgmLabel = bgmPath ? basename(bgmPath) || "未挂载" : "未挂载";

  const buildDedupOptions = useCallback(
    (forPreflight = false): DedupOptions => ({
      intensity: dedupIntensity,
      enableZoom: forPreflight
        ? antiDupZoom > 1.0
        : antiDupZoom - 1.0 > 0.001,
      zoomRate: antiDupZoom,
      enableSpeed: mastering.enableSpeed,
      speedRate: mastering.speedRate,
      enableMirror: mastering.enableMirror,
      enableNoise: mastering.enableNoise,
      noiseStrength: mastering.noiseStrength,
      enableFpsDrift: mastering.enableFpsDrift,
      fpsDriftVal: forPreflight ? 0.002 : 30.05,
      enablePitchShift: mastering.enablePitchShift,
      pitchShiftRate: mastering.pitchShiftRate,
      enableBgmReverb: mastering.enableBgmReverb,
      reverbDecay: forPreflight ? 0.15 : 0.3,
      enableMetadataScrub: mastering.enableMetadataScrub,
      subtitleMaskMode,
      enableDynamicKenBurns: forPreflight
        ? mastering.enableDynamicKenBurns
        : false,
      aiComplianceBadge: forPreflight ? mastering.aiComplianceBadge : true,
    }),
    [dedupIntensity, antiDupZoom, mastering, subtitleMaskMode],
  );

  const handleRunPreflight = useCallback(async () => {
    setIsEvaluatingPreflight(true);
    try {
      const report = await exportIpc.evaluatePreflight(
        buildDedupOptions(true),
        false,
        false,
      );
      setPreflightReport(report);
      toast.info(`原创度评估完成: ${Math.round(report.originalityScore)} 分`);
    } catch (e: unknown) {
      showActionableError("体检失败", e);
    } finally {
      setIsEvaluatingPreflight(false);
    }
  }, [buildDedupOptions]);

  const handleApplyPreset = useCallback(
    (preset: DedupIntensity) => {
      setDedupIntensity(preset);
      const spec = MASTERING_PRESETS[preset] ?? MASTERING_PRESETS.aggressive;
      if (!spec) return;
      onAntiDupZoomChange(spec.zoom);
      patchMastering(spec.patch);
      toast.info(spec.msg);
    },
    [onAntiDupZoomChange, setDedupIntensity, patchMastering],
  );

  const handleSelectAudioTrack = useCallback(
    async (kind: "ambient" | "bgm") => {
      try {
        const selected = await openDialog({
          multiple: false,
          filters: [
            {
              name: kind === "ambient" ? "环境音效 (Audio)" : "背景配乐 (BGM)",
              extensions: ["wav", "mp3", "flac", "m4a"],
            },
          ],
        });
        if (!selected) return;
        const path = Array.isArray(selected) ? selected[0] : selected;
        if (!path) return;
        await assetsIpc.authorizePath(path).catch(() => {});
        if (kind === "ambient") {
          setAmbientPath(path);
          toast.success(
            `已载入 A2 环境音效轨: ${basename(path) || "自定义音效"}`,
          );
        } else {
          setBgmPath(path);
          toast.success(
            `已载入 A3 背景配乐轨: ${basename(path) || "自定义配乐"}`,
          );
        }
      } catch (err) {
        showActionableError(
          kind === "ambient" ? "选择环境音效失败" : "选择背景配乐失败",
          err,
        );
      }
    },
    [setAmbientPath, setBgmPath],
  );

  const renderActions = useRenderActions({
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
  });

  const draftAndPackActions = useDraftAndPackActions({
    currentProject,
    antiDupZoom,
    onAntiDupZoomChange,
    enableAmbientBlur,
    voiceAudioPath,
    voiceDuration,
    subtitles,
    sceneCuts,
    ambientPath,
    ambientVolume,
    bgmPath,
    bgmVolume,
    enableAudioDucking,
    bgmDuckingLevel,
    subtitleStyle,
    setSubtitleStyle,
    setDedupIntensity,
    setSubtitleMaskMode,
    patchMastering,
    buildDedupOptions,
  });

  const openFolderSafe = useCallback(
    async (path: string | null, okMsg: string, errPrefix: string) => {
      if (!path) return;
      try {
        await exportIpc.openFolder(path);
        toast.success(okMsg);
      } catch (e: unknown) {
        showActionableError(errPrefix, e);
      }
    },
    [],
  );

  const handleOpenDraftFolder = useCallback(
    () =>
      openFolderSafe(
        draftAndPackActions.exportedDraft?.draftFolder ?? null,
        "已在文件资源管理器中定位草稿文件夹",
        "打开草稿目录失败",
      ),
    [draftAndPackActions.exportedDraft, openFolderSafe],
  );

  const handleOpenVideoFolder = useCallback(
    () =>
      openFolderSafe(
        renderActions.renderedVideoPath,
        "已在文件资源管理器中定位成片文件",
        "定位成片文件失败",
      ),
    [renderActions.renderedVideoPath, openFolderSafe],
  );

  const handleSelectAmbientAudio = useCallback(
    () => handleSelectAudioTrack("ambient"),
    [handleSelectAudioTrack],
  );
  const handleSelectBgmAudio = useCallback(
    () => handleSelectAudioTrack("bgm"),
    [handleSelectAudioTrack],
  );

  return {
    subtitleStyle,
    setSubtitleStyle,
    enableAudioDucking,
    setEnableAudioDucking,
    ambientLabel,
    ambientPath,
    ambientVolume,
    setAmbientVolume,
    bgmLabel,
    bgmPath,
    bgmVolume,
    setBgmVolume,
    bgmDuckingLevel,
    setBgmDuckingLevel,
    dedupIntensity,
    subtitleMaskMode,
    setSubtitleMaskMode,
    ...draftAndPackActions,
    ...renderActions,
    mastering,
    patchMastering,
    showAdvancedDedup,
    setShowAdvancedDedup,
    preflightReport,
    isEvaluatingPreflight,
    handleRunPreflight,
    handleApplyPreset,
    handleSelectAmbientAudio,
    handleSelectBgmAudio,
    handleOpenDraftFolder,
    handleOpenVideoFolder,
  };
}
