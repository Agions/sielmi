/**
 * sielmi v1.1.0 · settings store (Zustand)
 *
 * 架构规范:
 * - 确立 Tauri 后端 config.json 为唯一权威持久化源
 * - Zustand 仅作为内存响应式派发层，避免与 localStorage 双向覆盖冲突
 * - 提供 syncFromSnapshot 方法供应用启动/IPC变更时单向同步
 */

import { create } from "zustand";
import type {
  ConfigSnapshot,
  LlmProviderKind,
  TtsProviderKind,
} from "@sielmi/ipc";

/** 全局默认配置快照（单一真相源，供 Settings 与 FirstRunWizard 共享，防止字段漂移） */
export const DEFAULT_CONFIG_SNAPSHOT: ConfigSnapshot = {
  theme: "dark",
  language: "zh-CN",
  llm_provider: "open-ai",
  auto_update: true,
  first_run: true,
  llm_api_key: null,
  llm_base_url: null,
  llm_model: null,
  tts_provider: "edge",
  tts_api_key: null,
  tts_base_url: null,
  tts_voice: null,
  tts_model: null,
  tts_ref_audio_path: null,
  tts_prompt_text: null,
  agent_model_matrix: null,
  asr_provider: "auto",
  asr_whisper_cli_path: null,
  asr_whisper_model_path: null,
  asr_api_base_url: null,
  asr_api_model: null,
  asr_api_key: null,
  asr_language: "zh",
};

export interface SettingsState {
  locale: string;
  llmDefaultProvider: LlmProviderKind;
  ttsDefaultProvider: TtsProviderKind;
  autoSaveIntervalSec: number;
  initialized: boolean;
  setLocale: (locale: string) => void;
  setLlmDefault: (provider: LlmProviderKind) => void;
  setTtsDefault: (provider: TtsProviderKind) => void;
  setAutoSaveInterval: (sec: number) => void;
  syncFromSnapshot: (snapshot: Partial<ConfigSnapshot>) => void;
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  locale: "zh-CN",
  llmDefaultProvider: "open-ai",
  ttsDefaultProvider: "edge",
  autoSaveIntervalSec: 60,
  initialized: false,
  setLocale: (locale) => set({ locale }),
  setLlmDefault: (provider) => set({ llmDefaultProvider: provider }),
  setTtsDefault: (provider) => set({ ttsDefaultProvider: provider }),
  setAutoSaveInterval: (sec) => set({ autoSaveIntervalSec: sec }),
  syncFromSnapshot: (snapshot) =>
    set((prev) => ({
      ...prev,
      initialized: true,
      locale: snapshot.language ?? prev.locale,
      llmDefaultProvider:
        (snapshot.llm_provider as LlmProviderKind) ?? prev.llmDefaultProvider,
      ttsDefaultProvider:
        (snapshot.tts_provider as TtsProviderKind) ?? prev.ttsDefaultProvider,
    })),
}));
