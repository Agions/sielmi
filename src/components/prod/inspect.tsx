/**
 * sielmi v1.3.0 · 生产工作台右侧多智能体与创作工坊检视器 (ProductionInspector)
 *
 * 核心功能:
 * - 4 大标签页切换 (Agent 协同 / 剧本策划 / 配音克隆 / 矩阵交付)
 * - 创新「文音双联」工作区 (Dual-Dock Mode: 剧本与配音同屏实时对齐)
 * - 协同对接 AgentStudioRack、ScriptStudioPanel、VoiceStudioPanel、ExportStudioPanel
 * - 统一通过 useWorkshopStore 进行跨工坊参数驱动与脏标记联动
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { lazy, memo, Suspense, useState } from "react";
import { AgentStudioRack } from "@components/prod/rack";

const ScriptStudioPanel = lazy(() =>
  import("@components/prod/script").then((m) => ({
    default: m.ScriptStudioPanel,
  })),
);
const VoiceStudioPanel = lazy(() =>
  import("@components/prod/voice").then((m) => ({
    default: m.VoiceStudioPanel,
  })),
);
const ExportStudioPanel = lazy(() =>
  import("@components/prod/export").then((m) => ({
    default: m.ExportStudioPanel,
  })),
);
import {
  IconExport,
  IconMic,
  IconScript,
  IconSparkles,
  IconSplit,
} from "@sielmi/ui";
import {
  useSettingsStore,
  useWorkshopStore,
  type WorkshopTab,
} from "@sielmi/core";
import type {
  AgentMessage,
  Blackboard,
  BreakpointRequest,
  ProjectRecord,
} from "@sielmi/ipc";

interface ProductionInspectorProps {
  currentProject: ProjectRecord | null;
  currentStepIndex: number;
  isAgentRunning: boolean;
  agentAutoMode: boolean;
  onToggleAutoMode: (auto: boolean) => void;
  onStartAgent: () => void;
  agentMessages: AgentMessage[];
  breakpoint: BreakpointRequest | null;
  blackboard?: Blackboard | null;
  onApproveBreakpoint: (approved: boolean, feedback?: string) => Promise<void>;
  onGenerateScript: () => Promise<void>;
}

const ConnectedScriptPanel = memo(function ConnectedScriptPanel({
  onGenerateScript,
  blackboard,
  mediaPath,
}: {
  onGenerateScript: () => Promise<void>;
  blackboard?: Blackboard | null;
  mediaPath: string | null;
}) {
  const llmProvider = useWorkshopStore((s) => s.llmProvider);
  const setLlmProvider = useWorkshopStore((s) => s.setLlmProvider);
  const scriptStyle = useWorkshopStore((s) => s.scriptStyle);
  const setScriptStyle = useWorkshopStore((s) => s.setScriptStyle);
  const userPrompt = useWorkshopStore((s) => s.userPrompt);
  const setUserPrompt = useWorkshopStore((s) => s.setUserPrompt);
  const scriptText = useWorkshopStore((s) => s.scriptText);
  const setScriptText = useWorkshopStore((s) => s.setScriptText);
  const isGeneratingScript = useWorkshopStore((s) => s.isGeneratingScript);
  const markDirty = useWorkshopStore((s) => s.markDirty);

  return (
    <ScriptStudioPanel
      llmProvider={llmProvider}
      onLlmProviderChange={setLlmProvider}
      scriptStyle={scriptStyle}
      onScriptStyleChange={setScriptStyle}
      userPrompt={userPrompt}
      onUserPromptChange={setUserPrompt}
      scriptText={scriptText}
      onScriptTextChange={(text) => {
        setScriptText(text);
        markDirty(
          "voiceDirty",
          Boolean(useWorkshopStore.getState().voiceAudioPath),
        );
        markDirty("exportDirty", true);
      }}
      isGeneratingScript={isGeneratingScript}
      onGenerateScript={onGenerateScript}
      blackboard={blackboard}
      mediaPath={mediaPath}
    />
  );
});

const ConnectedVoicePanel = memo(function ConnectedVoicePanel() {
  const voiceEngine = useWorkshopStore((s) => s.voiceEngine);
  const setVoiceEngine = useWorkshopStore((s) => s.setVoiceEngine);
  const scriptText = useWorkshopStore((s) => s.scriptText);
  const setVoiceAudioPath = useWorkshopStore((s) => s.setVoiceAudioPath);

  return (
    <VoiceStudioPanel
      voiceEngine={voiceEngine}
      onVoiceEngineChange={setVoiceEngine}
      scriptText={scriptText}
      onAudioGenerated={setVoiceAudioPath}
    />
  );
});

const ConnectedExportPanel = memo(function ConnectedExportPanel({
  currentProject,
}: {
  currentProject: ProjectRecord | null;
}) {
  const antiDupZoom = useWorkshopStore((s) => s.antiDupZoom);
  const setAntiDupZoom = useWorkshopStore((s) => s.setAntiDupZoom);
  const enableAmbientBlur = useWorkshopStore((s) => s.enableAmbientBlur);
  const setEnableAmbientBlur = useWorkshopStore((s) => s.setEnableAmbientBlur);
  const voiceAudioPath = useWorkshopStore((s) => s.voiceAudioPath);
  const voiceDuration = useWorkshopStore((s) => s.voiceDuration);
  const subtitleSegments = useWorkshopStore((s) => s.subtitleSegments);
  const sceneCuts = useWorkshopStore((s) => s.sceneCuts);

  return (
    <ExportStudioPanel
      currentProject={currentProject}
      antiDupZoom={antiDupZoom}
      onAntiDupZoomChange={setAntiDupZoom}
      enableAmbientBlur={enableAmbientBlur}
      onEnableAmbientBlurChange={setEnableAmbientBlur}
      voiceAudioPath={voiceAudioPath}
      voiceDuration={voiceDuration}
      subtitles={subtitleSegments}
      sceneCuts={sceneCuts}
    />
  );
});

export const ProductionInspector = memo(function ProductionInspector({
  currentProject,
  currentStepIndex,
  isAgentRunning,
  agentAutoMode,
  onToggleAutoMode,
  onStartAgent,
  agentMessages,
  breakpoint,
  blackboard,
  onApproveBreakpoint,
  onGenerateScript,
}: ProductionInspectorProps) {
  const [isDualDock, setIsDualDock] = useState(false);
  const locale = useSettingsStore((s) => s.locale);
  const isEn = locale === "en-US";

  // 仅订阅导航态，叶子工坊参数下沉至各自 Connected* 面板隔离重渲染
  const activeTab = useWorkshopStore((s) => s.activeTab);
  const setActiveTab = useWorkshopStore((s) => s.setActiveTab);
  const setActiveWorkshop = useWorkshopStore((s) => s.setActiveWorkshop);

  const handleTabSwitch = (t: WorkshopTab) => {
    setIsDualDock(false);
    setActiveTab(t);
    if (t === "script") setActiveWorkshop("script");
    else if (t === "voice") setActiveWorkshop("timeline");
    else if (t === "export") setActiveWorkshop("export");
  };

  const mediaPath = currentProject?.project.media_files[0]?.path ?? null;

  return (
    <aside className="flex h-full w-full min-w-0 flex-col border-l border-border bg-surface overflow-hidden">
      {/* 顶部检视器标题 + 贴边下划线分页 Tab */}
      <div className="shrink-0 border-b border-border bg-surface-elevated/40 px-3.5 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-text-primary tracking-tight">
            {isDualDock
              ? isEn
                ? "Dual-Dock Studio"
                : "文音双联工坊"
              : isEn
                ? "Workshop Inspector"
                : "工坊检视器"}
          </span>
          <button
            type="button"
            onClick={() => {
              const next = !isDualDock;
              setIsDualDock(next);
              if (next) {
                setActiveWorkshop("script");
              }
            }}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-all duration-150 cursor-pointer ${
              isDualDock
                ? "bg-gold-muted border-gold/45 text-gold shadow-[var(--studio-inset-highlight)]"
                : "bg-surface border-border text-text-secondary hover:border-border-strong hover:text-text-primary"
            }`}
            title={
              isEn
                ? "Toggle split script & voice desk"
                : "开启/关闭剧本与配音同屏双联调音台"
            }
          >
            <IconSplit size={12} />
            <span>
              {isDualDock
                ? isEn
                  ? "Exit Split"
                  : "退出双联"
                : isEn
                  ? "Dual-Dock"
                  : "文音双联"}
            </span>
          </button>
        </div>

        {/* 贴边下划线导航栏（区分顶层导航与内部选项控件） */}
        <div className="mt-2.5 grid grid-cols-4 gap-1 -mb-px">
          {[
            { id: "agent" as const, label: "Agent", Icon: IconSparkles },
            {
              id: "script" as const,
              label: isEn ? "Script" : "剧本",
              Icon: IconScript,
            },
            {
              id: "voice" as const,
              label: isEn ? "Voice" : "克隆",
              Icon: IconMic,
            },
            {
              id: "export" as const,
              label: isEn ? "Export" : "交付",
              Icon: IconExport,
            },
          ].map((item) => {
            const IconComp = item.Icon;
            const active = !isDualDock && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabSwitch(item.id)}
                className={`flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 py-2 text-[11px] transition-colors duration-150 cursor-pointer ${
                  active
                    ? "border-gold text-text-primary font-bold"
                    : "border-transparent text-text-muted font-medium hover:text-text-primary"
                }`}
              >
                <IconComp
                  size={12}
                  className={active ? "text-gold" : "text-text-muted"}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 主内容滚动区 */}
      <div className="flex flex-1 min-h-0 min-w-0 flex-col overflow-y-auto overflow-x-hidden p-3.5 gap-3">
        {/* 双联模式: 同时呈现「剧本工坊」与「配音克隆工坊」 */}
        {isDualDock ? (
          <div className="flex flex-col gap-3">
            <div className="rounded-xl border border-gold/30 bg-surface-elevated/45 p-2.5 space-y-2 shadow-[var(--studio-inset-highlight)]">
              <div className="flex items-center justify-between border-b border-border pb-1.5">
                <span className="text-xs font-bold text-gold flex items-center gap-1.5">
                  <IconScript size={13} />
                  <span>AI 独白剧本工坊</span>
                </span>
                <span className="text-[10px] text-text-muted font-mono">
                  Panel 1
                </span>
              </div>
              <Suspense fallback={null}>
                <ConnectedScriptPanel
                  onGenerateScript={onGenerateScript}
                  blackboard={blackboard}
                  mediaPath={mediaPath}
                />
              </Suspense>
            </div>

            <div className="rounded-xl border border-gold/30 bg-surface-elevated/45 p-2.5 space-y-2 shadow-[var(--studio-inset-highlight)]">
              <div className="flex items-center justify-between border-b border-border pb-1.5">
                <span className="text-xs font-bold text-gold flex items-center gap-1.5">
                  <IconMic size={13} />
                  <span>48kHz 配音与人声克隆</span>
                </span>
                <span className="text-[10px] text-text-muted font-mono">
                  Panel 2
                </span>
              </div>
              <Suspense fallback={null}>
                <ConnectedVoicePanel />
              </Suspense>
            </div>
          </div>
        ) : (
          <Suspense fallback={null}>
            {/* Tab 0: Multi-Agent 协同视窗 */}
            {activeTab === "agent" && (
              <AgentStudioRack
                currentStepIndex={currentStepIndex}
                isAgentRunning={isAgentRunning}
                agentAutoMode={agentAutoMode}
                onToggleAutoMode={onToggleAutoMode}
                onStartPipeline={onStartAgent}
                agentMessages={agentMessages}
                breakpoint={breakpoint}
                blackboard={blackboard}
                onApproveBreakpoint={onApproveBreakpoint}
              />
            )}

            {/* Tab 1: AI 独白剧本工坊 */}
            {activeTab === "script" && (
              <ConnectedScriptPanel
                onGenerateScript={onGenerateScript}
                blackboard={blackboard}
                mediaPath={mediaPath}
              />
            )}

            {/* Tab 2: 人声克隆与 TTS */}
            {activeTab === "voice" && <ConnectedVoicePanel />}

            {/* Tab 3: 8 维消重矩阵与剪映草稿交付工坊 */}
            {activeTab === "export" && (
              <ConnectedExportPanel currentProject={currentProject} />
            )}
          </Suspense>
        )}
      </div>
    </aside>
  );
});
