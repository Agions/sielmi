import type {
  AlignmentPlan,
  DedupIntensity,
  Project,
  SceneVisualFeature,
  SubtitleMaskMode,
  WorkflowProfile,
  WorkshopPersistedState,
} from "@sielmi/ipc";

export type WorkshopKind = "assets" | "script" | "timeline" | "export";
export type WorkshopTab = "agent" | "script" | "voice" | "export";
export type ScriptStyleKind = "immersive" | "critic" | "story" | "roast";
export type SubtitleStyleKind =
  | "cinema_amber"
  | "yellow_black"
  | "retro_red"
  | "minimal_white";

export interface DirtyState {
  scenesDirty: boolean;
  scriptDirty: boolean;
  voiceDirty: boolean;
  timelineDirty: boolean;
  exportDirty: boolean;
}

export interface WorkshopSceneCut {
  id: number;
  time: string;
  tag: string;
  emotion: string;
  cutSec?: number;
  conflictScore?: number;
  motionIntensity?: number;
  visualSummary?: string;
  rawFeature?: SceneVisualFeature;
}

export interface SubtitleSegment {
  id: string;
  text: string;
  start: number;
  duration: number;
}

export interface WorkshopAssetsSlice {
  sceneCuts: WorkshopSceneCut[];
  subtitleSegments: SubtitleSegment[];
  setSceneCuts: (cuts: WorkshopSceneCut[]) => void;
  setSubtitleSegments: (subs: SubtitleSegment[]) => void;
}

export interface WorkshopScriptSlice {
  llmProvider: string;
  scriptStyle: ScriptStyleKind;
  userPrompt: string;
  scriptText: string;
  isGeneratingScript: boolean;
  setLlmProvider: (provider: string) => void;
  setScriptStyle: (style: ScriptStyleKind) => void;
  setUserPrompt: (prompt: string) => void;
  setScriptText: (text: string) => void;
  setIsGeneratingScript: (generating: boolean) => void;
}

export interface WorkshopTimelineSlice {
  voiceEngine: string;
  voiceAudioPath: string | null;
  voiceDuration: number;
  bgmPath: string | null;
  bgmVolume: number;
  ambientPath: string | null;
  ambientVolume: number;
  enableAudioDucking: boolean;
  bgmDuckingLevel: number;
  subtitleStyle: SubtitleStyleKind;
  alignmentPlan: AlignmentPlan | null;
  isAligning: boolean;
  setVoiceEngine: (engine: string) => void;
  setVoiceAudioPath: (path: string | null) => void;
  setVoiceDuration: (duration: number) => void;
  setBgmPath: (path: string | null) => void;
  setBgmVolume: (vol: number) => void;
  setAmbientPath: (path: string | null) => void;
  setAmbientVolume: (vol: number) => void;
  setEnableAudioDucking: (enabled: boolean) => void;
  setBgmDuckingLevel: (level: number) => void;
  setSubtitleStyle: (style: SubtitleStyleKind) => void;
  setAlignmentPlan: (plan: AlignmentPlan | null) => void;
  setIsAligning: (aligning: boolean) => void;
}

export interface WorkshopExportSlice {
  antiDupZoom: number;
  enableAmbientBlur: boolean;
  dedupIntensity: DedupIntensity;
  subtitleMaskMode: SubtitleMaskMode;
  setAntiDupZoom: (zoom: number) => void;
  setEnableAmbientBlur: (enabled: boolean) => void;
  setDedupIntensity: (intensity: DedupIntensity) => void;
  setSubtitleMaskMode: (mode: SubtitleMaskMode) => void;
}

export interface WorkshopState
  extends WorkshopAssetsSlice,
    WorkshopScriptSlice,
    WorkshopTimelineSlice,
    WorkshopExportSlice {
  hydratedProjectId: string | null;
  /** 最近一次已落盘或水合/撤销恢复的工坊快照签名，防 Undo 后自动保存覆盖 Redo 栈 */
  lastSavedSignature: string;

  // 工坊导航
  activeWorkshop: WorkshopKind;
  activeTab: WorkshopTab;
  workflowProfile: WorkflowProfile;

  // 脏标记追踪
  dirtyState: DirtyState;

  // 导航与生命周期 Actions
  setActiveWorkshop: (w: WorkshopKind) => void;
  setActiveTab: (t: WorkshopTab) => void;
  setWorkflowProfile: (profile: WorkflowProfile) => void;
  setDirtyState: (updater: (prev: DirtyState) => DirtyState) => void;
  markDirty: (key: keyof DirtyState, value?: boolean) => void;
  resetAllDirty: () => void;
  resetProjectState: () => void;
  setLastSavedSignature: (sig: string) => void;
  hydrateFromProject: (project: Project | null) => void;
  toWorkshopPersistedState: () => WorkshopPersistedState;
}

export const initialDirtyState: DirtyState = {
  scenesDirty: false,
  scriptDirty: false,
  voiceDirty: false,
  timelineDirty: false,
  exportDirty: false,
};

export const VALID_PROFILES: WorkflowProfile[] = [
  "standard_drama",
  "fast_commentary",
  "pure_broll_montage",
];
export const VALID_SCRIPT_STYLES: ScriptStyleKind[] = [
  "immersive",
  "critic",
  "story",
  "roast",
];
export const VALID_SUB_STYLES: SubtitleStyleKind[] = [
  "cinema_amber",
  "yellow_black",
  "retro_red",
  "minimal_white",
];
export const VALID_DEDUP_INTENSITY: DedupIntensity[] = [
  "mild",
  "standard",
  "aggressive",
  "custom",
];
export const VALID_MASK_MODES: SubtitleMaskMode[] = [
  "none",
  "blur-box",
  "crop-bottom",
  "gradient-bar",
];

export function clampOrDefault<T extends string>(
  raw: string | undefined | null,
  allowed: readonly T[],
  fallback: T,
): T {
  return raw && (allowed as readonly string[]).includes(raw)
    ? (raw as T)
    : fallback;
}
