import type { DedupIntensity, ProjectRecord } from "@sielmi/ipc";
import { parseCutPoint } from "@sielmi/utils";

export interface MasteringConfig {
  enableSpeed: boolean;
  speedRate: number;
  enableMirror: boolean;
  enableNoise: boolean;
  noiseStrength: number;
  enableFpsDrift: boolean;
  enablePitchShift: boolean;
  pitchShiftRate: number;
  enableBgmReverb: boolean;
  enableMetadataScrub: boolean;
  enableDynamicKenBurns: boolean;
  aiComplianceBadge: boolean;
}

export const DEFAULT_MASTERING_CONFIG: MasteringConfig = {
  enableSpeed: true,
  speedRate: 1.02,
  enableMirror: false,
  enableNoise: true,
  noiseStrength: 0.02,
  enableFpsDrift: true,
  enablePitchShift: true,
  pitchShiftRate: 1.015,
  enableBgmReverb: true,
  enableMetadataScrub: true,
  enableDynamicKenBurns: false,
  aiComplianceBadge: true,
};

export const MASTERING_PRESETS: Partial<
  Record<
    DedupIntensity,
    { zoom: number; msg: string; patch: Partial<MasteringConfig> }
  >
> = {
  mild: {
    zoom: 1.02,
    msg: "已切换至【轻度扰动】防重模式",
    patch: {
      enableSpeed: true,
      speedRate: 1.01,
      enableMirror: false,
      enableNoise: true,
      noiseStrength: 0.01,
      enableFpsDrift: false,
      enablePitchShift: false,
      pitchShiftRate: 1.0,
      enableBgmReverb: false,
      enableMetadataScrub: true,
    },
  },
  standard: {
    zoom: 1.04,
    msg: "已切换至【工业标准】母带模式 (推荐)",
    patch: {
      enableSpeed: true,
      speedRate: 1.02,
      enableMirror: false,
      enableNoise: true,
      noiseStrength: 0.02,
      enableFpsDrift: true,
      enablePitchShift: true,
      pitchShiftRate: 1.015,
      enableBgmReverb: true,
      enableMetadataScrub: true,
    },
  },
  aggressive: {
    zoom: 1.06,
    msg: "已切换至【多渠道定制】母带微调模式",
    patch: {
      enableSpeed: true,
      speedRate: 1.035,
      enableMirror: true,
      enableNoise: true,
      noiseStrength: 0.035,
      enableFpsDrift: true,
      enablePitchShift: true,
      pitchShiftRate: 1.025,
      enableBgmReverb: true,
      enableMetadataScrub: true,
    },
  },
};

export function mapSubtitlesForExport(
  subtitles: { id: string; text: string; start: number; duration: number }[],
) {
  return subtitles.map((s) => ({
    text: s.text,
    start: s.start,
    end: s.start + s.duration,
  }));
}

export function extractCutPoints(
  sceneCuts: { id: number; time: string; tag: string; emotion: string }[],
): number[] {
  return sceneCuts.map((c) => parseCutPoint(c.time));
}

export interface UseExportControllerArgs {
  currentProject: ProjectRecord | null;
  antiDupZoom: number;
  onAntiDupZoomChange: (val: number) => void;
  enableAmbientBlur: boolean;
  onEnableAmbientBlurChange: (val: boolean) => void;
  voiceAudioPath?: string | null;
  voiceDuration?: number;
  subtitles?: { id: string; text: string; start: number; duration: number }[];
  sceneCuts?: { id: number; time: string; tag: string; emotion: string }[];
}
