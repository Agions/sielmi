/**
 * sielmi v1.4.0 · 影视解说创作四大工坊领域状态 Store (WorkshopStore)
 *
 * 统一收敛 (SSOT) 并按工坊域拆分为模块化 Slice：
 * - W1: `createAssetsSlice`   — 素材拆条与 Scene-RAG 镜头切片
 * - W2: `createScriptSlice`   — 剧本策划、提示词与文案状态
 * - W3: `createTimelineSlice` — 声画时空对齐、配音与混音配置
 * - W4: `createExportSlice`   — 8 维消重矩阵与花字/遮罩参数
 * - 与 Rust Project.settings.workshop 双向映射 (hydrateFromProject / toWorkshopPersistedState)
 */

import { create } from "zustand";
import {
  createAssetsSlice,
  createExportSlice,
  createScriptSlice,
  createTimelineSlice,
} from "./workshop/slices";
import {
  clampOrDefault,
  initialDirtyState,
  VALID_DEDUP_INTENSITY,
  VALID_MASK_MODES,
  VALID_PROFILES,
  VALID_SCRIPT_STYLES,
  VALID_SUB_STYLES,
  type WorkshopState,
} from "./workshop/types";

export type {
  DirtyState,
  ScriptStyleKind,
  SubtitleSegment,
  SubtitleStyleKind,
  WorkshopAssetsSlice,
  WorkshopExportSlice,
  WorkshopKind,
  WorkshopSceneCut,
  WorkshopScriptSlice,
  WorkshopState,
  WorkshopTab,
  WorkshopTimelineSlice,
} from "./workshop/types";

export const useWorkshopStore = create<WorkshopState>((set, get, api) => ({
  hydratedProjectId: null,
  lastSavedSignature: "",

  activeWorkshop: "assets",
  activeTab: "agent",
  workflowProfile: "standard_drama",

  ...createAssetsSlice(set, get, api),
  ...createScriptSlice(set, get, api),
  ...createTimelineSlice(set, get, api),
  ...createExportSlice(set, get, api),

  dirtyState: initialDirtyState,

  setActiveWorkshop: (activeWorkshop) => set({ activeWorkshop }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setWorkflowProfile: (workflowProfile) => set({ workflowProfile }),
  setDirtyState: (updater) =>
    set((state) => ({ dirtyState: updater(state.dirtyState) })),
  markDirty: (key, value = true) =>
    set((state) => ({
      dirtyState: { ...state.dirtyState, [key]: value },
    })),
  resetAllDirty: () => set({ dirtyState: initialDirtyState }),
  resetProjectState: () =>
    set({
      hydratedProjectId: null,
      lastSavedSignature: "",
      workflowProfile: "standard_drama",
      sceneCuts: [],
      subtitleSegments: [],
      userPrompt: "",
      scriptText: "",
      isGeneratingScript: false,
      voiceAudioPath: null,
      voiceDuration: 0,
      bgmPath: null,
      bgmVolume: 0.6,
      ambientPath: null,
      ambientVolume: 0.35,
      enableAudioDucking: true,
      bgmDuckingLevel: 0.18,
      subtitleStyle: "cinema_amber",
      antiDupZoom: 1.03,
      enableAmbientBlur: true,
      dedupIntensity: "standard",
      subtitleMaskMode: "none",
      alignmentPlan: null,
      isAligning: false,
      dirtyState: initialDirtyState,
    }),

  setLastSavedSignature: (lastSavedSignature) => set({ lastSavedSignature }),

  hydrateFromProject: (project) => {
    if (!project) {
      get().resetProjectState();
      return;
    }

    const w = project.settings?.workshop;
    if (!w) {
      const fallbackScript = project.scripts
        .map((s) => s.text.trim())
        .filter(Boolean)
        .join("\n");
      set({
        hydratedProjectId: project.id,
        workflowProfile: "standard_drama",
        llmProvider: "qwen",
        scriptStyle: "immersive",
        userPrompt: "",
        scriptText: fallbackScript,
        voiceEngine: "edge",
        voiceAudioPath: null,
        voiceDuration: 0,
        bgmPath: null,
        bgmVolume: 0.6,
        ambientPath: null,
        ambientVolume: 0.35,
        enableAudioDucking: true,
        bgmDuckingLevel: 0.18,
        subtitleStyle: "cinema_amber",
        antiDupZoom: 1.03,
        enableAmbientBlur: true,
        dedupIntensity: "standard",
        subtitleMaskMode: "none",
        sceneCuts: [],
        subtitleSegments: [],
        alignmentPlan: null,
        dirtyState: initialDirtyState,
      });
      const syncedSig = `${project.id}::${JSON.stringify(get().toWorkshopPersistedState())}`;
      set({ lastSavedSignature: syncedSig });
      return;
    }

    set({
      hydratedProjectId: project.id,
      workflowProfile: clampOrDefault(
        w.workflowProfile,
        VALID_PROFILES,
        "standard_drama",
      ),
      llmProvider: w.llmProvider || "qwen",
      scriptStyle: clampOrDefault(w.scriptStyle, VALID_SCRIPT_STYLES, "immersive"),
      userPrompt: w.userPrompt ?? "",
      scriptText: w.scriptText ?? "",
      voiceEngine: w.voiceEngine || "edge",
      voiceAudioPath: w.voiceAudioPath ?? null,
      voiceDuration: w.voiceDuration ?? 0,
      bgmPath: w.bgmPath ?? null,
      bgmVolume: w.bgmVolume ?? 0.6,
      ambientPath: w.ambientPath ?? null,
      ambientVolume: w.ambientVolume ?? 0.35,
      enableAudioDucking: w.enableAudioDucking ?? true,
      bgmDuckingLevel: w.bgmDuckingLevel ?? 0.18,
      subtitleStyle: clampOrDefault(
        w.subtitleStyle,
        VALID_SUB_STYLES,
        "cinema_amber",
      ),
      antiDupZoom: w.antiDupZoom ?? 1.03,
      enableAmbientBlur: w.enableAmbientBlur ?? true,
      dedupIntensity: clampOrDefault(
        w.dedupIntensity,
        VALID_DEDUP_INTENSITY,
        "standard",
      ),
      subtitleMaskMode: clampOrDefault(
        w.subtitleMaskMode,
        VALID_MASK_MODES,
        "none",
      ),
      sceneCuts: (w.sceneCuts ?? []).map((c) => ({
        id: c.id,
        time: c.time,
        tag: c.tag,
        emotion: c.emotion,
        cutSec: c.cutSec ?? undefined,
        conflictScore: c.conflictScore ?? undefined,
        motionIntensity: c.motionIntensity ?? undefined,
        visualSummary: c.visualSummary ?? undefined,
      })),
      subtitleSegments: (w.subtitleSegments ?? []).map((s) => ({
        id: s.id,
        text: s.text,
        start: s.start,
        duration: s.duration,
      })),
      alignmentPlan: null,
      dirtyState: initialDirtyState,
    });
    const syncedSig = `${project.id}::${JSON.stringify(get().toWorkshopPersistedState())}`;
    set({ lastSavedSignature: syncedSig });
  },

  toWorkshopPersistedState: () => {
    const s = get();
    return {
      workflowProfile: s.workflowProfile,
      llmProvider: s.llmProvider,
      scriptStyle: s.scriptStyle,
      userPrompt: s.userPrompt,
      scriptText: s.scriptText,
      voiceEngine: s.voiceEngine,
      voiceAudioPath: s.voiceAudioPath,
      voiceDuration: s.voiceDuration,
      bgmPath: s.bgmPath,
      bgmVolume: s.bgmVolume,
      ambientPath: s.ambientPath,
      ambientVolume: s.ambientVolume,
      enableAudioDucking: s.enableAudioDucking,
      bgmDuckingLevel: s.bgmDuckingLevel,
      subtitleStyle: s.subtitleStyle,
      antiDupZoom: s.antiDupZoom,
      enableAmbientBlur: s.enableAmbientBlur,
      dedupIntensity: s.dedupIntensity,
      subtitleMaskMode: s.subtitleMaskMode,
      sceneCuts: s.sceneCuts.map((c) => ({
        id: c.id,
        time: c.time,
        tag: c.tag,
        emotion: c.emotion,
        cutSec: c.cutSec ?? null,
        conflictScore: c.conflictScore ?? null,
        motionIntensity: c.motionIntensity ?? null,
        visualSummary: c.visualSummary ?? null,
      })),
      subtitleSegments: s.subtitleSegments.map((sub) => ({
        id: sub.id,
        text: sub.text,
        start: sub.start,
        duration: sub.duration,
      })),
    };
  },
}));
