import type { StateCreator } from "zustand";
import type {
  WorkshopAssetsSlice,
  WorkshopExportSlice,
  WorkshopScriptSlice,
  WorkshopState,
  WorkshopTimelineSlice,
} from "./types";

export const createAssetsSlice: StateCreator<
  WorkshopState,
  [],
  [],
  WorkshopAssetsSlice
> = (set) => ({
  sceneCuts: [],
  subtitleSegments: [],
  setSceneCuts: (sceneCuts) => set({ sceneCuts }),
  setSubtitleSegments: (subtitleSegments) => set({ subtitleSegments }),
});

export const createScriptSlice: StateCreator<
  WorkshopState,
  [],
  [],
  WorkshopScriptSlice
> = (set) => ({
  llmProvider: "qwen",
  scriptStyle: "immersive",
  userPrompt: "",
  scriptText: "",
  isGeneratingScript: false,
  setLlmProvider: (llmProvider) => set({ llmProvider }),
  setScriptStyle: (scriptStyle) => set({ scriptStyle }),
  setUserPrompt: (userPrompt) => set({ userPrompt }),
  setScriptText: (scriptText) => set({ scriptText }),
  setIsGeneratingScript: (isGeneratingScript) => set({ isGeneratingScript }),
});

export const createTimelineSlice: StateCreator<
  WorkshopState,
  [],
  [],
  WorkshopTimelineSlice
> = (set) => ({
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
  alignmentPlan: null,
  isAligning: false,
  setVoiceEngine: (voiceEngine) => set({ voiceEngine }),
  setVoiceAudioPath: (voiceAudioPath) => set({ voiceAudioPath }),
  setVoiceDuration: (voiceDuration) => set({ voiceDuration }),
  setBgmPath: (bgmPath) => set({ bgmPath }),
  setBgmVolume: (bgmVolume) => set({ bgmVolume }),
  setAmbientPath: (ambientPath) => set({ ambientPath }),
  setAmbientVolume: (ambientVolume) => set({ ambientVolume }),
  setEnableAudioDucking: (enableAudioDucking) => set({ enableAudioDucking }),
  setBgmDuckingLevel: (bgmDuckingLevel) => set({ bgmDuckingLevel }),
  setSubtitleStyle: (subtitleStyle) => set({ subtitleStyle }),
  setAlignmentPlan: (alignmentPlan) => set({ alignmentPlan }),
  setIsAligning: (isAligning) => set({ isAligning }),
});

export const createExportSlice: StateCreator<
  WorkshopState,
  [],
  [],
  WorkshopExportSlice
> = (set) => ({
  antiDupZoom: 1.03,
  enableAmbientBlur: true,
  dedupIntensity: "standard",
  subtitleMaskMode: "none",
  setAntiDupZoom: (antiDupZoom) => set({ antiDupZoom }),
  setEnableAmbientBlur: (enableAmbientBlur) => set({ enableAmbientBlur }),
  setDedupIntensity: (dedupIntensity) => set({ dedupIntensity }),
  setSubtitleMaskMode: (subtitleMaskMode) => set({ subtitleMaskMode }),
});
