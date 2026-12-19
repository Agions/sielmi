import type { MutableRefObject } from "react";
import type {
  Blackboard,
  BreakpointRequest,
  DagSnapshot,
  QualityReport,
} from "@sielmi/ipc";
import { formatTime } from "@sielmi/utils";

export type AgentStreamEvent =
  | { type: "step_started"; data?: { step_idx?: number } }
  | { type: "breakpoint_required"; data?: BreakpointRequest | null }
  | { type: "breakpoint_resolved"; data?: unknown }
  | { type: "dag_progress"; data?: { snapshot?: DagSnapshot } }
  | {
      type: "critique_loop_triggered";
      data?: { round?: number; max_rounds?: number; current_score?: number };
    }
  | { type: "workflow_completed"; data?: unknown }
  | { type: "quality_gate_evaluated"; data?: QualityReport }
  | { type: "error"; data?: { message?: string } };

export interface UseAgentWorkflowOptions {
  onStepChange?: (stepIndex: number) => void;
  onWorkflowComplete?: () => void;
  onSceneCutsGenerated?: (
    cuts: {
      id: number;
      time: string;
      tag: string;
      emotion: string;
      cutSec?: number;
    }[],
  ) => void;
  onScriptGenerated?: (script: string) => void;
  onVoiceGenerated?: (audioPath: string, duration: number) => void;
  onSubtitlesGenerated?: (
    subtitles: { id: string; text: string; start: number; duration: number }[],
  ) => void;
  onQualityEvaluated?: (report: QualityReport) => void;
}

export function dispatchBlackboardArtifacts(
  bb: Blackboard,
  optionsRef: MutableRefObject<UseAgentWorkflowOptions | undefined>,
  setQualityReport: (report: QualityReport | null) => void,
) {
  if (bb.visualBrief && bb.visualBrief.sceneCutsSec.length > 0) {
    let prevTime = 0;
    const sceneItems = bb.visualBrief.sceneCutsSec.map(
      (cut: number, idx: number) => {
        const timeStr = `${formatTime(prevTime)} - ${formatTime(cut)}`;
        prevTime = cut;
        const tag =
          idx === 0
            ? "开篇悬念镜头"
            : idx === 1
              ? "角色冲突爆发"
              : idx === 2
                ? "反转高潮段落"
                : "下集留白钩子";
        const emotion = idx % 2 === 0 ? "高能" : "紧张";
        return { id: idx + 1, time: timeStr, tag, emotion, cutSec: cut };
      },
    );
    optionsRef.current?.onSceneCutsGenerated?.(sceneItems);
  }

  if (bb.scriptVersions && bb.scriptVersions.length > 0) {
    const activeScript =
      bb.scriptVersions[bb.activeScriptIndex] ||
      bb.scriptVersions[bb.scriptVersions.length - 1];
    if (activeScript?.text) {
      optionsRef.current?.onScriptGenerated?.(activeScript.text);
    }
  }

  if (bb.voiceArtifact) {
    optionsRef.current?.onVoiceGenerated?.(
      bb.voiceArtifact.audioPath,
      bb.voiceArtifact.durationSeconds,
    );
  }

  if (bb.qualityReport) {
    const qr: QualityReport = {
      hookScore: bb.qualityReport.hookScore,
      syncToleranceMs: bb.qualityReport.syncToleranceMs,
      pacingScore: bb.qualityReport.pacingScore,
      compliancePassed: bb.qualityReport.compliancePassed,
      overallScore: bb.qualityReport.overallScore,
      suggestions: bb.qualityReport.suggestions,
    };
    setQualityReport(qr);
    optionsRef.current?.onQualityEvaluated?.(qr);
  }
}
