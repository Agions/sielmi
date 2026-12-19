import { useCallback, useState } from "react";
import { toast } from "sonner";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  exportIpc,
  type CapcutDraftResult,
  type DedupIntensity,
  type DedupOptions,
  type FcpxmlOptions,
  type ProjectRecord,
  type SielmiPack,
} from "@sielmi/ipc";
import type { SubtitleStyleKind } from "@sielmi/core";
import { getErrorMessage } from "@sielmi/utils";
import {
  extractCutPoints,
  mapSubtitlesForExport,
  type MasteringConfig,
} from "./types";

interface UseDraftAndPackActionsArgs {
  currentProject: ProjectRecord | null;
  antiDupZoom: number;
  onAntiDupZoomChange: (val: number) => void;
  enableAmbientBlur: boolean;
  voiceAudioPath?: string | null;
  voiceDuration: number;
  subtitles: { id: string; text: string; start: number; duration: number }[];
  sceneCuts: { id: number; time: string; tag: string; emotion: string }[];
  ambientPath: string | null;
  ambientVolume: number;
  bgmPath: string | null;
  bgmVolume: number;
  enableAudioDucking: boolean;
  bgmDuckingLevel: number;
  subtitleStyle: SubtitleStyleKind;
  setSubtitleStyle: (style: SubtitleStyleKind) => void;
  setDedupIntensity: (intensity: DedupIntensity) => void;
  setSubtitleMaskMode: (mode: DedupOptions["subtitleMaskMode"]) => void;
  patchMastering: (patch: Partial<MasteringConfig>) => void;
  buildDedupOptions: (forPreflight?: boolean) => DedupOptions;
}

export function useDraftAndPackActions({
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
}: UseDraftAndPackActionsArgs) {
  const [isExportingDraft, setIsExportingDraft] = useState(false);
  const [exportedDraft, setExportedDraft] = useState<CapcutDraftResult | null>(
    null,
  );
  const [isExportingFcpxml, setIsExportingFcpxml] = useState(false);
  const [exportedFcpxmlPath, setExportedFcpxmlPath] = useState<string | null>(
    null,
  );
  const [isExportingPack, setIsExportingPack] = useState(false);
  const [isImportingPack, setIsImportingPack] = useState(false);
  const [importedPackName, setImportedPackName] = useState<string | null>(null);

  const handleExportJianying = useCallback(async () => {
    const mediaFile = currentProject?.project?.media_files?.[0]?.path;
    const mediaDuration =
      currentProject?.project?.media_files?.[0]?.duration_seconds;
    if (!mediaFile) {
      toast.error("未检测到主摄视频素材，请先导入素材");
      return;
    }

    setIsExportingDraft(true);
    try {
      const cutPoints = extractCutPoints(sceneCuts);
      const res = await exportIpc.capcutDraft({
        projectName: currentProject.project.name || "sielmi 电影工程",
        videoPath: mediaFile,
        videoDurationSeconds: mediaDuration || 60,
        voicePath: voiceAudioPath ?? null,
        voiceDurationSeconds: voiceDuration || 0,
        antiDupZoom,
        enableAmbientBlur,
        subtitles: mapSubtitlesForExport(subtitles),
        sceneCuts: cutPoints,
        ambientPath: ambientPath ?? null,
        ambientVolume,
        bgmPath: bgmPath ?? null,
        bgmVolume,
        enableAudioDucking,
        bgmDuckingLevel,
        subtitleStyle,
      });

      setExportedDraft(res);
      toast.success("剪映草稿工程已直接同步至剪映首页！", {
        description: `草稿目录: ${res.draftFolder}`,
      });
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast.error("导出剪映工程草稿失败", {
        description: err?.message ?? "请检查本地剪映安装路径与权限",
      });
    } finally {
      setIsExportingDraft(false);
    }
  }, [
    currentProject,
    sceneCuts,
    voiceAudioPath,
    voiceDuration,
    antiDupZoom,
    enableAmbientBlur,
    subtitles,
    ambientPath,
    ambientVolume,
    bgmPath,
    bgmVolume,
    enableAudioDucking,
    bgmDuckingLevel,
    subtitleStyle,
  ]);

  const handleExportFcpxml = useCallback(async () => {
    if (!currentProject) {
      toast.error("请先打开或创建一个解说工程");
      return;
    }
    try {
      const target = await saveDialog({
        title: "导出 FCPXML 1.10 专业时间线",
        defaultPath: `${currentProject.project.name || "sielmi"}.fcpxml`,
        filters: [{ name: "Final Cut Pro XML", extensions: ["fcpxml"] }],
      });
      if (!target) return;

      setIsExportingFcpxml(true);
      const options: FcpxmlOptions = {
        projectName: currentProject.project.name || "sielmi Project",
        fps: currentProject.project.settings?.fps ?? 30,
        width: 1080,
        height: 1920,
      };
      const savedPath = await exportIpc.fcpxml(
        currentProject.project.timeline,
        currentProject.project.media_files,
        options,
        target,
      );
      setExportedFcpxmlPath(savedPath);
      toast.success("FCPXML 1.10 工程导出成功！", {
        description: `可在 DaVinci Resolve / Final Cut Pro / Premiere 中导入：${savedPath}`,
      });
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast.error("导出 FCPXML 失败", {
        description: err?.message ?? String(e),
      });
    } finally {
      setIsExportingFcpxml(false);
    }
  }, [currentProject]);

  const handleExportPack = useCallback(async () => {
    try {
      const target = await saveDialog({
        title: "导出创作者资产模板包",
        defaultPath: `${currentProject?.project.name || "studio-style"}.sielmi-pack`,
        filters: [{ name: "sielmi Pack", extensions: ["sielmi-pack", "json"] }],
      });
      if (!target) return;

      setIsExportingPack(true);
      const hooks =
        currentProject?.project.scripts
          ?.filter((s) => s.is_hook)
          .map((s) => s.text) ?? [];
      const pack: SielmiPack = {
        schemaVersion: "1.0",
        name: currentProject?.project.name
          ? `${currentProject.project.name} 风格包`
          : "工作室短剧模板包",
        author: "sielmi Studio",
        version: "1.0.0",
        description: "包含当前工程的爆款 Hook 模版、花字样式与多维母带消重参数",
        tags: ["短剧", "解说", "模板包"],
        createdAt: new Date().toISOString(),
        scriptPromptTemplate: null,
        hookTemplates:
          hooks.length > 0
            ? hooks
            : ["注意看，眼前这个被退婚的男人，竟掌握着整座城市的命脉！"],
        subtitleStylePreset: subtitleStyle,
        masterOptions: buildDedupOptions(false),
      };
      const saved = await exportIpc.exportPack(pack, target);
      toast.success("模板包打包成功！", { description: saved });
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast.error("打包模板失败", { description: err?.message ?? String(e) });
    } finally {
      setIsExportingPack(false);
    }
  }, [currentProject, subtitleStyle, buildDedupOptions]);

  const handleImportPack = useCallback(async () => {
    try {
      const selected = await openDialog({
        title: "选择创作者资产模板包 (.sielmi-pack)",
        multiple: false,
        filters: [{ name: "sielmi Pack", extensions: ["sielmi-pack", "json"] }],
      });
      if (!selected || typeof selected !== "string") return;

      setIsImportingPack(true);
      const pack = await exportIpc.importPack(selected);
      if (
        pack.subtitleStylePreset &&
        ["cinema_amber", "yellow_black", "retro_red", "minimal_white"].includes(
          pack.subtitleStylePreset,
        )
      ) {
        setSubtitleStyle(pack.subtitleStylePreset as SubtitleStyleKind);
      }
      if (pack.masterOptions) {
        const m = pack.masterOptions;
        setDedupIntensity(m.intensity);
        onAntiDupZoomChange(m.zoomRate);
        setSubtitleMaskMode(m.subtitleMaskMode);
        patchMastering({
          enableSpeed: m.enableSpeed,
          speedRate: m.speedRate,
          enableMirror: m.enableMirror,
          enableNoise: m.enableNoise,
          noiseStrength: m.noiseStrength,
          enableFpsDrift: m.enableFpsDrift,
          enablePitchShift: m.enablePitchShift,
          pitchShiftRate: m.pitchShiftRate,
          enableBgmReverb: m.enableBgmReverb,
          enableMetadataScrub: m.enableMetadataScrub,
          enableDynamicKenBurns: m.enableDynamicKenBurns,
          aiComplianceBadge: m.aiComplianceBadge,
        });
      }
      setImportedPackName(`${pack.name} (v${pack.version})`);
      toast.success(`已成功导入并应用模板包「${pack.name}」`);
    } catch (e: unknown) {
      toast.error("导入模板包失败", { description: getErrorMessage(e) });
    } finally {
      setIsImportingPack(false);
    }
  }, [
    onAntiDupZoomChange,
    patchMastering,
    setDedupIntensity,
    setSubtitleMaskMode,
    setSubtitleStyle,
  ]);

  const handleLaunchJianying = useCallback(async () => {
    try {
      await exportIpc.launchJianying();
      toast.success("已尝试唤起剪映 PC 端");
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast.error(`唤起剪映失败: ${err?.message || String(e)}`);
    }
  }, []);

  return {
    isExportingDraft,
    exportedDraft,
    isExportingFcpxml,
    exportedFcpxmlPath,
    isExportingPack,
    isImportingPack,
    importedPackName,
    handleExportJianying,
    handleExportFcpxml,
    handleExportPack,
    handleImportPack,
    handleLaunchJianying,
  };
}
