/**
 * sielmi v1.3.0 · 创作工坊单主线步骤引导条 (StudioFlowGuide)
 *
 * 为三栏高密度专业工作台提供清晰的「当前进度 + 下一步唯一主动作」导航：
 * ① 导入原片素材 (W1) -> ② 生成剧本 / 启动 6-Agent (W2) -> ③ 48kHz 配音与精修 (W3) -> ④ 导出剪映草稿 (W4)
 */

import {
  useSettingsStore,
  useWorkshopStore,
  type WorkshopKind,
  type WorkshopTab,
} from "@sielmi/core";
import {
  IconArrowRight,
  IconCheck,
  IconExport,
  IconFilm,
  IconMic,
  IconSparkles,
  IconZap,
} from "@sielmi/ui";

export interface StudioFlowGuideProps {
  hasUploadedVideo: boolean;
  isAgentRunning: boolean;
  hasBreakpoint: boolean;
  onImportVideo: () => void;
  onStartAgent: () => void;
  onFocusInspector?: () => void;
}

export type FlowNextAction =
  | "breakpoint"
  | "running"
  | "import"
  | "agent"
  | "voice"
  | "export";

export function deriveNextFlowAction(params: {
  hasUploadedVideo: boolean;
  hasScript: boolean;
  hasVoice: boolean;
  isAgentRunning: boolean;
  hasBreakpoint: boolean;
}): FlowNextAction {
  if (params.hasBreakpoint) return "breakpoint";
  if (params.isAgentRunning) return "running";
  if (!params.hasUploadedVideo) return "import";
  if (!params.hasScript) return "agent";
  if (!params.hasVoice) return "voice";
  return "export";
}

export function StudioFlowGuide({
  hasUploadedVideo,
  isAgentRunning,
  hasBreakpoint,
  onImportVideo,
  onStartAgent,
  onFocusInspector,
}: StudioFlowGuideProps) {
  const locale = useSettingsStore((s) => s.locale);
  const isEn = locale === "en-US";

  const activeWorkshop = useWorkshopStore((s) => s.activeWorkshop);
  const setActiveWorkshop = useWorkshopStore((s) => s.setActiveWorkshop);
  const setActiveTab = useWorkshopStore((s) => s.setActiveTab);
  const scriptText = useWorkshopStore((s) => s.scriptText);
  const voiceAudioPath = useWorkshopStore((s) => s.voiceAudioPath);

  const hasScript = Boolean(scriptText.trim());
  const hasVoice = Boolean(voiceAudioPath);

  const nextAction = deriveNextFlowAction({
    hasUploadedVideo,
    hasScript,
    hasVoice,
    isAgentRunning,
    hasBreakpoint,
  });

  const jumpTo = (workshop: WorkshopKind, tab: WorkshopTab) => {
    setActiveWorkshop(workshop);
    setActiveTab(tab);
    onFocusInspector?.();
  };

  const steps: {
    id: WorkshopKind;
    tab: WorkshopTab;
    num: string;
    label: string;
    done: boolean;
    recommended: boolean;
  }[] = [
    {
      id: "assets",
      tab: "agent",
      num: "1",
      label: isEn ? "Import Video" : "导入原片",
      done: hasUploadedVideo,
      recommended: nextAction === "import",
    },
    {
      id: "script",
      tab: "script",
      num: "2",
      label: isEn ? "Script & 6-Agent" : "剧本编导",
      done: hasScript,
      recommended: nextAction === "agent" || nextAction === "breakpoint",
    },
    {
      id: "timeline",
      tab: "voice",
      num: "3",
      label: isEn ? "48kHz Voice" : "配音精修",
      done: hasVoice,
      recommended: nextAction === "voice",
    },
    {
      id: "export",
      tab: "export",
      num: "4",
      label: isEn ? "Export Draft" : "导出交付",
      done: false,
      recommended: nextAction === "export",
    },
  ];

  const renderPrimaryCta = () => {
    if (nextAction === "breakpoint") {
      return (
        <button
          type="button"
          onClick={() => jumpTo("script", "agent")}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1 text-[11px] font-bold text-zinc-950 shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
        >
          <IconSparkles size={12} />
          <span>{isEn ? "Review Breakpoint" : "待人工审批 · 前往放行"}</span>
        </button>
      );
    }

    if (nextAction === "running") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
          <span>{isEn ? "6-Agent Running..." : "6-Agent 正在协同执行…"}</span>
        </span>
      );
    }

    if (nextAction === "import") {
      return (
        <button
          type="button"
          onClick={onImportVideo}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3 py-1 text-[11px] font-bold text-zinc-950 shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
        >
          <IconFilm size={12} />
          <span>{isEn ? "Next: Import Video" : "下一步：导入原片素材"}</span>
        </button>
      );
    }

    if (nextAction === "agent") {
      return (
        <button
          type="button"
          onClick={onStartAgent}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3 py-1 text-[11px] font-bold text-zinc-950 shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
        >
          <IconZap size={12} />
          <span>{isEn ? "Next: Run 6-Agent" : "下一步：启动 6-Agent 创作"}</span>
        </button>
      );
    }

    if (nextAction === "voice") {
      return (
        <button
          type="button"
          onClick={() => jumpTo("timeline", "voice")}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3 py-1 text-[11px] font-bold text-zinc-950 shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
        >
          <IconMic size={12} />
          <span>{isEn ? "Next: Synthesize Voice" : "下一步：前往 W3 合成配音"}</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => jumpTo("export", "export")}
        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-1 text-[11px] font-bold text-zinc-950 shadow-sm transition-opacity hover:opacity-90 cursor-pointer"
      >
        <IconExport size={12} />
        <span>{isEn ? "Ready: Export Draft" : "已就绪：前往 W4 导出草稿"}</span>
      </button>
    );
  };

  return (
    <nav
      aria-label={isEn ? "Production flow guide" : "创作主线步骤引导"}
      className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/65 px-3 py-1.5 text-[11px] lg:px-4"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="hidden xl:inline text-[10.5px] font-semibold text-text-muted mr-1">
          {isEn ? "Flow" : "主线进度"}
        </span>
        {steps.map((step, idx) => {
          const isCurrent = activeWorkshop === step.id;
          return (
            <div key={step.id} className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => jumpTo(step.id, step.tab)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition-all cursor-pointer ${
                  step.recommended
                    ? "border-gold/50 bg-gold/12 font-semibold text-gold"
                    : step.done
                      ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-400 hover:border-emerald-500/45"
                      : isCurrent
                        ? "border-border-strong bg-surface-elevated text-text-primary font-medium"
                        : "border-border bg-surface/60 text-text-muted hover:text-text-secondary"
                }`}
              >
                <span
                  className={`flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-bold ${
                    step.done
                      ? "bg-emerald-500/20 text-emerald-400"
                      : step.recommended
                        ? "bg-gold/25 text-gold"
                        : "bg-surface-elevated text-text-muted"
                  }`}
                >
                  {step.done ? <IconCheck size={9} /> : step.num}
                </span>
                <span>{step.label}</span>
              </button>
              {idx < steps.length - 1 && (
                <IconArrowRight size={10} className="text-text-muted/60" />
              )}
            </div>
          );
        })}
      </div>

      <div className="ml-auto flex items-center">{renderPrimaryCta()}</div>
    </nav>
  );
}
