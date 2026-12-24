/**
 * sielmi v1.3.0 · 引擎就绪度预检条 (EngineReadinessBar)
 *
 * 实时检测三大核心生产依赖：
 * - LLM 大模型密钥（Ollama 本地模式免 Key，其余云端供应商校验 API Key）
 * - TTS 语音合成引擎（Edge 免费引擎免 Key，其余云端引擎校验 API Key）
 * - FFmpeg 音视频渲染内核（读取 AppData 托管目录与系统 PATH 探测结果）
 */

import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { settingsIpc, type ConfigSnapshot } from "@sielmi/ipc";
import { useSettingsStore } from "@sielmi/core";
import { useToolchain } from "@hooks/toolchain";
import { logIgnored } from "../../utils/toast";
import {
  Button,
  IconCheck,
  IconRedo,
  IconSettings,
  IconShield,
} from "@sielmi/ui";

export interface EngineReadinessBarProps {
  /** 紧凑模式（用于创作工坊顶部，仅在存在未就绪项时展示警告条） */
  compact?: boolean;
}

const KEYLESS_LLM_PROVIDERS = new Set(["ollama", "local"]);
const KEYLESS_TTS_PROVIDERS = new Set(["edge", "local", ""]);

export function evaluateEngineReadiness(
  snapshot: ConfigSnapshot | null | undefined,
  ffmpegReady: boolean,
) {
  const llmProvider = (snapshot?.llm_provider ?? "").trim().toLowerCase();
  const ttsProvider = (snapshot?.tts_provider ?? "edge").trim().toLowerCase();

  const llmReady =
    Boolean(snapshot) &&
    (KEYLESS_LLM_PROVIDERS.has(llmProvider) ||
      Boolean(snapshot?.llm_api_key?.trim()));

  const ttsReady =
    Boolean(snapshot) &&
    (KEYLESS_TTS_PROVIDERS.has(ttsProvider) ||
      Boolean(snapshot?.tts_api_key?.trim()));

  return {
    llmReady,
    ttsReady,
    ffmpegReady,
    allReady: llmReady && ttsReady && ffmpegReady,
    llmProvider: snapshot?.llm_provider || "未选择",
    ttsProvider: snapshot?.tts_provider || "edge",
  };
}

export function EngineReadinessBar({
  compact = false,
}: EngineReadinessBarProps) {
  const navigate = useNavigate();
  const locale = useSettingsStore((s) => s.locale);
  const isEn = locale === "en-US";

  const {
    data: snapshot,
    isLoading: settingsLoading,
    refetch: refetchSettings,
  } = useQuery<ConfigSnapshot | null>({
    queryKey: ["settings-snapshot"],
    queryFn: async () => {
      try {
        return await settingsIpc.get();
      } catch (err) {
        logIgnored("ready:settingsGet", err);
        return null;
      }
    },
    staleTime: 30_000,
    retry: false,
  });

  const {
    status: toolchain,
    isLoading: toolchainLoading,
    refetch: refetchToolchain,
  } = useToolchain();

  const isLoading = settingsLoading || toolchainLoading;
  if (isLoading || (!snapshot && !toolchain)) {
    return null;
  }

  const state = evaluateEngineReadiness(
    snapshot,
    Boolean(toolchain?.ffmpeg?.ready),
  );

  if (compact && state.allReady) {
    return null;
  }

  const items = [
    {
      key: "llm",
      label: isEn ? "LLM Key" : "大模型密钥",
      ready: state.llmReady,
      hint: state.llmReady
        ? state.llmProvider
        : isEn
          ? "Missing API Key"
          : "未配置 Key",
    },
    {
      key: "tts",
      label: isEn ? "TTS Voice" : "配音引擎",
      ready: state.ttsReady,
      hint: state.ttsReady
        ? state.ttsProvider
        : isEn
          ? "Missing Key"
          : "待配置",
    },
    {
      key: "ffmpeg",
      label: "FFmpeg",
      ready: state.ffmpegReady,
      hint: state.ffmpegReady
        ? isEn
          ? "Ready"
          : "已就绪"
        : isEn
          ? "Not Installed"
          : "未安装",
    },
  ];

  const handleRefresh = () => {
    void refetchSettings();
    void refetchToolchain();
  };

  if (compact) {
    const missing = items.filter((item) => !item.ready);
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 bg-amber-500/8 px-3 py-1.5 text-[11px] text-amber-200 lg:px-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <IconShield size={13} className="shrink-0 text-amber-400" />
          <span className="font-semibold text-amber-300">
            {isEn ? "Engine setup incomplete:" : "引擎前置依赖未就绪："}
          </span>
          {missing.map((item) => (
            <span
              key={item.key}
              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200"
            >
              {item.label} · {item.hint}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/25 px-2 py-0.5 text-[10.5px] text-amber-200 transition-colors hover:bg-amber-500/15 cursor-pointer"
          >
            <IconRedo size={11} />
            <span>{isEn ? "Recheck" : "重检"}</span>
          </button>
          <button
            type="button"
            onClick={() => void navigate({ to: "/settings" })}
            className="inline-flex items-center gap-1 rounded-md bg-amber-400 px-2.5 py-0.5 text-[10.5px] font-semibold text-zinc-950 transition-opacity hover:opacity-90 cursor-pointer"
          >
            <IconSettings size={11} />
            <span>{isEn ? "Configure Now" : "一键前往配置"}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label={isEn ? "Engine readiness" : "引擎就绪度检查"}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 transition-colors ${
        state.allReady
          ? "border-emerald-500/20 bg-emerald-500/[0.04]"
          : "border-amber-500/30 bg-amber-500/[0.06]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          {state.allReady ? (
            <>
              <IconCheck size={14} className="text-emerald-400" />
              <span className="text-text-primary">
                {isEn ? "All engines ready" : "生产引擎已全面就绪"}
              </span>
            </>
          ) : (
            <>
              <IconShield size={14} className="text-amber-400" />
              <span className="text-text-primary">
                {isEn
                  ? "Complete engine setup before running 6-Agent"
                  : "运行 6-Agent 前请完成以下引擎配置"}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {items.map((item) => (
            <span
              key={item.key}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
                item.ready
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-400"
                  : "border-amber-500/30 bg-amber-500/12 text-amber-300"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  item.ready ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              <span>{item.label}</span>
              <span className="font-mono text-[10px] opacity-80">
                {item.hint}
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          icon={<IconRedo size={12} />}
          onClick={handleRefresh}
          title={isEn ? "Recheck engines" : "重新检测引擎状态"}
        >
          {isEn ? "Recheck" : "重检"}
        </Button>
        {!state.allReady && (
          <Button
            variant="primary"
            size="sm"
            icon={<IconSettings size={12} />}
            onClick={() => void navigate({ to: "/settings" })}
          >
            {isEn ? "Engine Settings" : "前往引擎配置"}
          </Button>
        )}
      </div>
    </section>
  );
}
