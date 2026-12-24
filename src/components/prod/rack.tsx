/**
 * sielmi v1.3.0 · AgentStudioRack · 6-Agent 智能体机架与思考控制台
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { memo, useState } from "react";
import { Button, IconSparkles, IconZap, Input } from "@sielmi/ui";
import { useWorkshopStore } from "@sielmi/core";
import type { AgentMessage, BreakpointRequest, Blackboard } from "@sielmi/ipc";
import { WORKFLOW_PROFILES } from "./header";
import { ReflectionEvolutionCard } from "./script/evolve";

interface AgentStudioRackProps {
  currentStepIndex: number;
  isAgentRunning: boolean;
  agentAutoMode: boolean;
  onToggleAutoMode: (val: boolean) => void;
  onStartPipeline: () => void;
  agentMessages: AgentMessage[];
  breakpoint: BreakpointRequest | null;
  blackboard?: Blackboard | null;
  onApproveBreakpoint: (approved: boolean, feedback?: string) => void;
}

export const AgentStudioRack = memo(function AgentStudioRack({
  currentStepIndex: _currentStepIndex,
  isAgentRunning,
  agentAutoMode,
  onToggleAutoMode,
  onStartPipeline,
  agentMessages,
  breakpoint,
  blackboard,
  onApproveBreakpoint,
}: AgentStudioRackProps) {
  const [feedbackText, setFeedbackText] = useState("");
  const workflowProfile = useWorkshopStore((s) => s.workflowProfile);
  const setWorkflowProfile = useWorkshopStore((s) => s.setWorkflowProfile);

  const activeScript =
    blackboard?.scriptVersions?.[blackboard.activeScriptIndex] ||
    blackboard?.scriptVersions?.[blackboard.scriptVersions.length - 1];

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      {/* 工作流模板选择 (macOS 原生分段轨道，无多余外框) */}
      <div className="flex flex-col gap-2 border-b border-border pb-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-text-secondary">
            流水线工作流模板
          </span>
          <span className="rounded-full border border-border bg-surface-elevated px-2 py-0.5 font-mono text-[10px] font-semibold text-gold">
            {WORKFLOW_PROFILES.find((p) => p.id === workflowProfile)?.badge}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-muted/75 p-1">
          {WORKFLOW_PROFILES.map((p) => {
            const IconComp = p.Icon;
            const active = workflowProfile === p.id;
            return (
              <button
                key={p.id}
                type="button"
                disabled={isAgentRunning}
                onClick={() => setWorkflowProfile(p.id)}
                className={`flex flex-col items-center gap-1 py-1.5 px-1 rounded-lg text-center transition-all duration-150 cursor-pointer disabled:opacity-50 ${
                  active
                    ? "bg-surface text-text-primary font-semibold shadow-sm ring-1 ring-black/[0.06] dark:ring-white/10"
                    : "text-text-secondary hover:text-text-primary"
                }`}
                title={p.desc}
              >
                <IconComp
                  size={13}
                  className={active ? "text-gold" : "text-text-muted"}
                />
                <span className="text-[10px] whitespace-nowrap">{p.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 人机协同决策策略 */}
      <div className="flex flex-col gap-2 border-b border-border pb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-text-secondary whitespace-nowrap">
            人机协同决策策略
          </span>
          <span className="rounded-full border border-border bg-surface-elevated px-2 py-0.5 font-mono text-[10px] font-semibold text-text-muted">
            HITL
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted/75 p-1">
          <button
            type="button"
            onClick={() => onToggleAutoMode(true)}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] whitespace-nowrap transition-all duration-150 cursor-pointer ${
              agentAutoMode
                ? "bg-surface text-text-primary font-semibold shadow-sm ring-1 ring-black/[0.06] dark:ring-white/10"
                : "text-text-secondary font-medium hover:text-text-primary"
            }`}
          >
            <IconZap
              size={12}
              className={agentAutoMode ? "text-gold" : "text-text-muted"}
            />
            <span>全自动</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleAutoMode(false)}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] whitespace-nowrap transition-all duration-150 cursor-pointer ${
              !agentAutoMode
                ? "bg-surface text-text-primary font-semibold shadow-sm ring-1 ring-black/[0.06] dark:ring-white/10"
                : "text-text-secondary font-medium hover:text-text-primary"
            }`}
          >
            <IconSparkles
              size={12}
              className={!agentAutoMode ? "text-gold" : "text-text-muted"}
            />
            <span>半自动审核</span>
          </button>
        </div>

        <span className="text-[10.5px] text-text-muted leading-snug">
          {agentAutoMode
            ? "全自动批量生产模式，不阻塞工作流"
            : "关键决策节点暂停等待人工确认（推荐）"}
        </span>
      </div>

      {/* 剧本版本链徽章与自反思演化轨迹卡片 */}
      {blackboard && blackboard.scriptVersions.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between px-2 text-[11px] text-text-secondary">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>黑板总线: 当前草稿版本</span>
              <span className="font-mono font-bold text-gold">
                v{activeScript?.version || 1}
              </span>
              <span className="text-text-muted">
                (共 {blackboard.scriptVersions.length} 轮自反思)
              </span>
            </span>
            {activeScript?.critiqueFeedback && (
              <span
                className="text-[10px] text-amber-400 truncate max-w-[140px]"
                title={activeScript.critiqueFeedback}
              >
                已融合反思建议
              </span>
            )}
          </div>
          <ReflectionEvolutionCard blackboard={blackboard} />
        </div>
      )}

      {/* HITL 决策卡片 (支持对话式自然语言精修) */}
      {breakpoint && (
        <div className="rounded-xl border border-gold bg-gold-muted p-3 space-y-2.5 animate-fade-in shadow-lg">
          <div className="flex items-center justify-between">
            <span className="font-bold text-xs text-gold flex items-center gap-1">
              <span>⚠️</span>
              <span>智能体断点等待审批: {breakpoint.step_title}</span>
            </span>
            <span className="rounded bg-surface px-1.5 py-0.5 text-[9px] font-mono text-text-secondary">
              {breakpoint.agent}
            </span>
          </div>

          <p className="text-[11px] text-text-primary bg-bg p-2 rounded border border-border max-h-24 overflow-y-auto whitespace-pre-wrap font-sans">
            {breakpoint.content}
          </p>

          {/* 对话式精修输入框 */}
          <div className="space-y-1">
            <Input
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
              placeholder="💡 输入靶向精修意见 (如：把前3秒反转加剧，主角语气更冷峻)..."
              className="bg-bg text-xs"
            />
          </div>

          <div className="flex gap-2 justify-end pt-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onApproveBreakpoint(false, feedbackText || "重新微调剧本");
                setFeedbackText("");
              }}
              className="hover:text-amber-400 hover:border-amber-400/50"
            >
              {feedbackText ? "💬 携带指令靶向改写" : "打回重拟"}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onApproveBreakpoint(true);
                setFeedbackText("");
              }}
            >
              批准并继续 ➔
            </Button>
          </div>
        </div>
      )}

      {/* Agent 实时思考与动态流 */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between pb-2">
          <span className="text-[11px] font-bold text-text-secondary">
            Agent 思考流与决策日志
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
              isAgentRunning
                ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-400"
                : "border-border bg-surface-elevated text-text-muted"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isAgentRunning
                  ? "bg-emerald-400 animate-pulse"
                  : "bg-text-muted/60"
              }`}
            />
            {isAgentRunning ? "ACTIVE" : "IDLE"}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto rounded-xl border border-border/80 bg-surface-elevated/35 p-3 space-y-2 font-mono text-xs selectable">
          {agentMessages.length > 0 ? (
            agentMessages.map((m, idx) => (
              <div
                key={m.id || idx}
                className="flex flex-col gap-1 rounded-xl p-2.5 bg-surface border border-border shadow-[var(--studio-inset-highlight)]"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold text-gold">[{m.sender}]</span>
                  <span className="text-text-muted tabular-nums">
                    {new Date(m.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                {m.thought && (
                  <div className="text-[10.5px] text-text-muted italic leading-relaxed">
                    {m.thought}
                  </div>
                )}
                {m.action && (
                  <div className="text-[11px] text-emerald-400 font-medium leading-relaxed">
                    动作: {m.action} → {m.observation}
                  </div>
                )}
              </div>
            ))
          ) : (
            <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-center text-text-muted text-xs gap-2 px-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold/25 bg-gold-muted text-gold">
                <IconSparkles size={16} />
              </div>
              <span className="font-semibold text-text-primary">
                智能体团队处于待机状态
              </span>
              <span className="text-[10.5px] text-text-muted leading-relaxed">
                导入素材或点击下方按钮启动自适应流水线
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="pt-2 border-t border-border/70 shrink-0">
        <Button
          variant="primary"
          size="md"
          icon={<IconZap size={14} />}
          onClick={onStartPipeline}
          disabled={isAgentRunning}
          loading={isAgentRunning}
          className="w-full h-9"
        >
          {isAgentRunning ? "智能体接力中..." : "启动 Multi-Agent 自适应流水线"}
        </Button>
      </div>
    </div>
  );
});
