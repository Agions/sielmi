//! sielmi-agent::profiles · 声明式 StateGraph 业务工作流模板构建器
//!
//! 统一封装 4 大工作流模板（`StandardDrama` / `FastCommentary` / `PureBrollMontage` / `DeterministicLinear`）
//! 的节点拓扑、同步屏障与条件反思路由边定义。

use std::sync::Arc;

use sielmi_core::CancelToken;

use crate::context::AgentContext;
use crate::dag::DagOrchestrator;
use crate::graph::{GraphNode, StateGraph};
use crate::types::{AgentRole, WorkflowProfile};

struct NodeSpec {
    id: &'static str,
    name: &'static str,
    role: AgentRole,
    is_hitl: bool,
    visible_in_snapshot: bool,
}

const fn spec(id: &'static str, name: &'static str, role: AgentRole) -> NodeSpec {
    NodeSpec {
        id,
        name,
        role,
        is_hitl: false,
        visible_in_snapshot: true,
    }
}

/// 根据业务场景模板构造声明式 `StateGraph<AgentContext>`
pub fn build_profile_graph(
    profile: WorkflowProfile,
    deps: &Arc<std::sync::RwLock<crate::deps::AgentRuntimeDeps>>,
    cancel_holder: &Arc<std::sync::RwLock<CancelToken>>,
    max_critique_rounds: u32,
) -> StateGraph<AgentContext> {
    let mut graph = StateGraph::<AgentContext>::new();

    let register_specs = |graph: &mut StateGraph<AgentContext>, specs: &[NodeSpec]| {
        for s in specs {
            let mut node = GraphNode::new(s.id, s.name, s.role)
                .with_handler(DagOrchestrator::make_node_handler(
                    s.id,
                    deps,
                    cancel_holder,
                ))
                .with_visible_in_snapshot(s.visible_in_snapshot);
            if s.is_hitl {
                node = node.with_hitl(true);
            }
            graph.add_node(node);
        }
    };

    match profile {
        WorkflowProfile::StandardDrama => {
            let specs = [
                spec(
                    "director_plan",
                    "🎬 总控导演 · 统筹策划与任务派发",
                    AgentRole::Director,
                ),
                spec(
                    "visual_analysis",
                    "👁️ 视觉分析师 · 场景突变硬切与关键帧萃取",
                    AgentRole::VisualCritic,
                ),
                spec(
                    "dialogue_probe",
                    "🎧 音频分析师 · 原片原声对白与节奏探测",
                    AgentRole::SoundEngineer,
                ),
                spec(
                    "screenwriter_draft",
                    "✍️ 金牌编剧 · 第一人称爆款解说撰写",
                    AgentRole::Screenwriter,
                ),
                spec(
                    "critic_review",
                    "🔍 剧本质检 · 节奏密度与黄金前3秒评审闭环",
                    AgentRole::QualityReviewer,
                ),
                NodeSpec {
                    is_hitl: true,
                    ..spec(
                        "hitl_approval",
                        "🤝 人机协同 · 剧本精修与终版确认 (HITL)",
                        AgentRole::Director,
                    )
                },
                spec(
                    "voice_synthesis",
                    "🎙️ 配音师 · 48kHz 影视广播级人声合成",
                    AgentRole::VoiceArtist,
                ),
                spec(
                    "rough_cut_edl",
                    "✂️ 剪辑决策师 · 声明式 EDL 选段与转场编排",
                    AgentRole::RoughCutEditor,
                ),
                spec(
                    "timeline_compose",
                    "🎛️ 音频调音师 · 5轨毫秒级磁吸与智能避让",
                    AgentRole::SoundEngineer,
                ),
                spec(
                    "quality_gate",
                    "🛡️ 终审守门员 · 视听合规与全案质检",
                    AgentRole::QualityReviewer,
                ),
            ];
            register_specs(&mut graph, &specs);

            graph.add_edge("director_plan", "visual_analysis");
            graph.add_edge("director_plan", "dialogue_probe");
            graph.add_barrier(
                "screenwriter_draft",
                vec!["visual_analysis".into(), "dialogue_probe".into()],
                Some(Arc::new(|ctx: &mut AgentContext| {
                    ctx.log_action(
                        AgentRole::Screenwriter,
                        "视听多模态汇聚",
                        "已聚合视觉场景硬切切点与原片音频声学节奏，准备生成第一人称故事脚本",
                    );
                })),
            );
            graph.add_edge("screenwriter_draft", "critic_review");
            graph.add_conditional_edge(
                "critic_review",
                Arc::new(move |ctx: &AgentContext| {
                    let score = ctx
                        .memory
                        .get("critic_score")
                        .and_then(|s| s.parse::<f32>().ok())
                        .unwrap_or(85.0);
                    let critique_rounds = ctx
                        .memory
                        .get("critique_rounds_executed")
                        .and_then(|s| s.parse::<u32>().ok())
                        .unwrap_or(0);

                    if score < 80.0 && critique_rounds < max_critique_rounds {
                        "screenwriter_draft".into()
                    } else {
                        "hitl_approval".into()
                    }
                }),
                vec!["screenwriter_draft".into(), "hitl_approval".into()],
            );
            graph.add_edge("hitl_approval", "voice_synthesis");
            graph.add_edge("voice_synthesis", "rough_cut_edl");
            graph.add_edge("rough_cut_edl", "timeline_compose");
            graph.add_edge("timeline_compose", "quality_gate");
        }
        WorkflowProfile::FastCommentary => {
            let specs = [
                spec(
                    "director_plan",
                    "🎬 总控导演 · 统筹策划与任务派发",
                    AgentRole::Director,
                ),
                spec(
                    "visual_analysis",
                    "👁️ 视觉分析师 · 场景关键帧萃取",
                    AgentRole::VisualCritic,
                ),
                spec(
                    "screenwriter_draft",
                    "✍️ 金牌编剧 · 极速解说文案撰写",
                    AgentRole::Screenwriter,
                ),
                NodeSpec {
                    is_hitl: true,
                    ..spec(
                        "hitl_approval",
                        "🤝 人机协同 · 文案终审确认 (HITL)",
                        AgentRole::Director,
                    )
                },
                spec(
                    "voice_synthesis",
                    "🎙️ 配音师 · 快速独白人声合成",
                    AgentRole::VoiceArtist,
                ),
                NodeSpec {
                    visible_in_snapshot: false,
                    ..spec(
                        "rough_cut_edl",
                        "✂️ 剪辑决策师 · 声明式 EDL 选段与转场编排",
                        AgentRole::RoughCutEditor,
                    )
                },
                spec(
                    "timeline_compose",
                    "🎛️ 音频调音师 · 5轨极速对齐",
                    AgentRole::SoundEngineer,
                ),
                spec(
                    "quality_gate",
                    "🛡️ 终审守门员 · 快速成片验收",
                    AgentRole::QualityReviewer,
                ),
            ];
            register_specs(&mut graph, &specs);
            for pair in specs.windows(2) {
                graph.add_edge(pair[0].id, pair[1].id);
            }
        }
        WorkflowProfile::PureBrollMontage => {
            let specs = [
                spec(
                    "director_plan",
                    "🎬 总控导演 · 混剪统筹与节奏打点",
                    AgentRole::Director,
                ),
                spec(
                    "visual_analysis",
                    "👁️ 视觉分析师 · 镜头突变高能切点分析",
                    AgentRole::VisualCritic,
                ),
                NodeSpec {
                    visible_in_snapshot: false,
                    ..spec(
                        "rough_cut_edl",
                        "✂️ 剪辑决策师 · 声明式 EDL 选段与转场编排",
                        AgentRole::RoughCutEditor,
                    )
                },
                spec(
                    "timeline_compose",
                    "🎛️ 混剪师 · 卡点转场与 BGM 动态混流",
                    AgentRole::SoundEngineer,
                ),
                spec(
                    "quality_gate",
                    "🛡️ 终审守门员 · 视听连贯度终验",
                    AgentRole::QualityReviewer,
                ),
            ];
            register_specs(&mut graph, &specs);
            graph.add_edge("director_plan", "visual_analysis");
            graph.add_edge("visual_analysis", "timeline_compose");
            graph.add_edge("timeline_compose", "quality_gate");
        }
        WorkflowProfile::DeterministicLinear => {
            let specs = [
                spec(
                    "director_plan",
                    "🎬 步骤 1 · 媒体校验与总控策划",
                    AgentRole::Director,
                ),
                spec(
                    "visual_analysis",
                    "👁️ 步骤 2 · 场景切点与视觉分析",
                    AgentRole::VisualCritic,
                ),
                spec(
                    "dialogue_probe",
                    "🎧 步骤 3 · 原片 VAD 与 ASR 台词提取",
                    AgentRole::SoundEngineer,
                ),
                spec(
                    "screenwriter_draft",
                    "✍️ 步骤 4 · 确定性解说剧本生成",
                    AgentRole::Screenwriter,
                ),
                spec(
                    "voice_synthesis",
                    "🎙️ 步骤 5 · 48kHz 配音合成",
                    AgentRole::VoiceArtist,
                ),
                spec(
                    "timeline_compose",
                    "🎛️ 步骤 6 · 5 轨声画对齐与混流",
                    AgentRole::SoundEngineer,
                ),
                spec(
                    "quality_gate",
                    "🛡️ 步骤 7 · 成片合规质检与交付准备",
                    AgentRole::QualityReviewer,
                ),
            ];
            register_specs(&mut graph, &specs);
            for pair in specs.windows(2) {
                graph.add_edge(pair[0].id, pair[1].id);
            }
        }
    }

    graph
}
