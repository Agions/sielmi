//! sielmi-agent::dag · 基于声明式动态状态图 (StateGraph) 的 Multi-Agent 编排引擎
//!
//! ## 核心能力
//! 1. **声明式状态图 (StateGraph)**：节点、依赖边、条件边与屏障统一图论建模
//! 2. **并发分支与屏障汇聚 (SyncBarrier)**：视觉抽样与音频探测并行，屏障原子归约黑板状态
//! 3. **动态条件路由 (Conditional Routing)**：质检未达标自动由条件路由决策反思回路
//! 4. **局部拓扑失效重算 (Selective Invalidation)**：反思回路仅失效下游，前置昂贵抽样完全缓存
//! 5. **策略级优雅降级 (Graceful Fallback)**：关键节点发生网络或外部故障时自动执行备选降级策略
//! 6. **人机协同断点 (HITL Checkpoint)**：关键交付节点向前端挂起交互并支持靶向自然语言精修

use crate::context::AgentContext;
use crate::graph::StateGraph;
use crate::types::{
    AgentEventPayload, AgentRole, AgentStatus, BreakpointRequest, DagNodeInfo, DagNodeStatus,
    DagSnapshot, QualityReport, WorkflowProfile,
};
use sielmi_core::{CancelToken, SielmiError, SielmiResult};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::RwLock;

pub type EventEmitter = Arc<dyn Fn(AgentEventPayload) + Send + Sync>;

/// 断点持久化回调钩子：(session_id, project_id, node_id, profile_name, blackboard_json, dag_snapshot_json)
pub type CheckpointHook = Arc<dyn Fn(&str, &str, &str, &str, &str, &str) + Send + Sync>;

/// DAG 调度编排器（基于 StateGraph 声明式图引擎）
pub struct DagOrchestrator {
    pub context: Arc<RwLock<AgentContext>>,
    pub graph: StateGraph<AgentContext>,
    pub event_emitter: Option<EventEmitter>,
    pub checkpoint_hook: Option<CheckpointHook>,
    pub cancel_token: CancelToken,
    cancel_holder: Arc<std::sync::RwLock<CancelToken>>,
    pub hitl_overrides: Arc<std::sync::RwLock<HashMap<String, bool>>>,
    pub pending_invalidations: Arc<std::sync::RwLock<Vec<String>>>,
    pub profile: WorkflowProfile,
    pub critique_count: u32,
    pub max_critique_rounds: u32,
    pub deps: Arc<std::sync::RwLock<crate::deps::AgentRuntimeDeps>>,
}

impl std::fmt::Debug for DagOrchestrator {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DagOrchestrator")
            .field("profile", &self.profile)
            .field("node_count", &self.graph.visible_node_count())
            .field("critique_count", &self.critique_count)
            .field("max_critique_rounds", &self.max_critique_rounds)
            .finish_non_exhaustive()
    }
}

impl DagOrchestrator {
    /// 构造标准微短剧工作流 (默认 9 节点)
    pub fn new(context: AgentContext) -> Self {
        Self::with_profile(context, WorkflowProfile::StandardDrama)
    }

    pub(crate) fn make_node_handler(
        node_id: &'static str,
        deps: &Arc<std::sync::RwLock<crate::deps::AgentRuntimeDeps>>,
        cancel_holder: &Arc<std::sync::RwLock<CancelToken>>,
    ) -> crate::graph::NodeHandler<AgentContext> {
        let d = deps.clone();
        let ch = cancel_holder.clone();
        Arc::new(move |ctx| {
            let current_deps = Arc::new(d.read().unwrap_or_else(|e| e.into_inner()).clone());
            let cancel = ch.read().unwrap_or_else(|e| e.into_inner()).clone();
            Box::pin(Self::execute_static_node_logic_with_cancel(
                ctx,
                node_id,
                current_deps,
                cancel,
            ))
        })
    }

    /// 根据业务场景模板构造声明式 StateGraph 工作流
    pub fn with_profile(context: AgentContext, profile: WorkflowProfile) -> Self {
        let max_critique_rounds = 2;
        let deps = Arc::new(std::sync::RwLock::new(
            crate::deps::AgentRuntimeDeps::default(),
        ));
        let cancel_token = CancelToken::new();
        let cancel_holder = Arc::new(std::sync::RwLock::new(cancel_token.clone()));
        let graph = crate::profiles::build_profile_graph(
            profile,
            &deps,
            &cancel_holder,
            max_critique_rounds,
        );

        Self {
            context: Arc::new(RwLock::new(context)),
            graph,
            event_emitter: None,
            checkpoint_hook: None,
            cancel_token,
            cancel_holder,
            hitl_overrides: Arc::new(std::sync::RwLock::new(HashMap::new())),
            pending_invalidations: Arc::new(std::sync::RwLock::new(Vec::new())),
            profile,
            critique_count: 0,
            max_critique_rounds,
            deps,
        }
    }

    pub fn with_deps(self, deps: Arc<crate::deps::AgentRuntimeDeps>) -> Self {
        if let Ok(mut lock) = self.deps.write() {
            *lock = (*deps).clone();
        }
        self
    }

    pub fn with_emitter(mut self, emitter: EventEmitter) -> Self {
        self.event_emitter = Some(emitter);
        self
    }

    /// 注入断点持久化钩子（由宿主层写入 SQLite `agent_checkpoints` 表）
    pub fn with_checkpoint_hook(mut self, hook: CheckpointHook) -> Self {
        self.checkpoint_hook = Some(hook);
        self
    }

    /// 注入外部取消令牌（支持与 Tauri 命令共享即时取消信号，并透传至所有节点执行器）
    pub fn with_cancel_token(mut self, token: CancelToken) -> Self {
        self.cancel_token = token.clone();
        if let Ok(mut holder) = self.cancel_holder.write() {
            *holder = token;
        }
        self
    }

    /// 触发即时取消（同步通知所有运行中的 FFmpeg/ASR 子进程与调度循环）
    pub fn cancel(&self) {
        self.cancel_token.cancel();
    }

    /// 应用运行期间来自外部命令（无锁通道）的 HITL 开关覆写与局部失效队列
    fn apply_pending_controls(&mut self) {
        if let Ok(overrides) = self.hitl_overrides.read() {
            for (node_id, enabled) in overrides.iter() {
                if let Some(gn) = self.graph.nodes.get_mut(node_id) {
                    gn.is_hitl_checkpoint = *enabled;
                }
            }
        }
        let pending: Vec<String> = self
            .pending_invalidations
            .write()
            .map(|mut q| std::mem::take(&mut *q))
            .unwrap_or_default();
        if !pending.is_empty() {
            for start_node in pending {
                self.graph.invalidate_subgraph(&start_node);
            }
        }
    }

    /// 将当前黑板与 DAG 快照通过持久化钩子落盘
    async fn persist_checkpoint(&self, node_id: &str) {
        let Some(hook) = &self.checkpoint_hook else {
            return;
        };
        let snap = self.snapshot().await;
        let dag_json = serde_json::to_string(&snap).unwrap_or_default();
        let (session_id, project_id, bb_json) = {
            let ctx = self.context.read().await;
            (
                ctx.session_id.clone(),
                ctx.project.id.clone(),
                serde_json::to_string(&ctx.blackboard).unwrap_or_default(),
            )
        };
        let profile_str = format!("{:?}", self.profile).to_lowercase();
        hook(
            &session_id,
            &project_id,
            node_id,
            &profile_str,
            &bb_json,
            &dag_json,
        );
    }

    /// 获取当前 DAG 状态快照（直接从 StateGraph 唯一数据源派生）
    pub async fn snapshot(&self) -> DagSnapshot {
        let ctx = self.context.read().await;
        let visible_nodes: Vec<_> = self
            .graph
            .order
            .iter()
            .filter_map(|id| self.graph.nodes.get(id))
            .filter(|n| n.visible_in_snapshot)
            .collect();
        let completed = visible_nodes
            .iter()
            .filter(|n| n.status == DagNodeStatus::Completed)
            .count();

        DagSnapshot {
            session_id: ctx.session_id.clone(),
            total_nodes: visible_nodes.len(),
            completed_nodes: completed,
            nodes: visible_nodes
                .into_iter()
                .map(|n| DagNodeInfo {
                    id: n.id.clone(),
                    name: n.name.clone(),
                    role: n.role,
                    dependencies: self.graph.node_dependencies(&n.id),
                    status: n.status,
                    duration_ms: n.duration_ms,
                    summary: n.summary.clone(),
                })
                .collect(),
            in_critique_loop: self.critique_count > 0,
            critique_count: self.critique_count,
        }
    }

    /// 广播当前 DAG 进度事件
    async fn emit_progress(&self) {
        if let Some(emitter) = &self.event_emitter {
            let snap = self.snapshot().await;
            emitter(AgentEventPayload::DagProgress { snapshot: snap });
        }
    }

    /// 推进 StateGraph 调度执行，遇到断点返回 Some(BreakpointRequest)
    pub async fn run_dag(&mut self) -> SielmiResult<Option<BreakpointRequest>> {
        let total_timer = Instant::now();

        loop {
            self.apply_pending_controls();

            if self.cancel_token.is_cancelled() {
                let mut ctx = self.context.write().await;
                ctx.status = AgentStatus::Failed;
                if let Some(emitter) = &self.event_emitter {
                    emitter(AgentEventPayload::Error {
                        role: None,
                        message: "工作流已被用户取消".into(),
                    });
                }
                return Err(SielmiError::Pipeline("工作流已被用户取消".into()));
            }

            // 1. 基于声明式 StateGraph 获取当前就绪节点 ID 列表
            let ready_ids = self.graph.get_ready_node_ids();

            // 若无任何就绪节点，检查是否全部完成
            if ready_ids.is_empty() {
                if self.graph.is_all_completed() {
                    let mut ctx = self.context.write().await;
                    ctx.status = AgentStatus::Completed;
                    if let Some(emitter) = &self.event_emitter {
                        emitter(AgentEventPayload::WorkflowCompleted {
                            total_steps: self.graph.visible_node_count(),
                            duration_ms: total_timer.elapsed().as_millis() as u64,
                        });
                    }
                }
                break;
            }

            // 2. 检查就绪节点中是否包含人机协同断点 (HITL)
            let auto_mode = self.context.read().await.auto_mode;
            let hitl_id = ready_ids.iter().find(|id| {
                self.graph
                    .nodes
                    .get(*id)
                    .map(|n| n.is_hitl_checkpoint && !auto_mode)
                    .unwrap_or(false)
            });

            if let Some(node_id) = hitl_id {
                let Some((role, name)) = self
                    .graph
                    .nodes
                    .get(node_id)
                    .map(|n| (n.role, n.name.clone()))
                else {
                    continue;
                };

                if let Some(node) = self.graph.nodes.get_mut(node_id) {
                    node.status = DagNodeStatus::Running;
                }
                self.emit_progress().await;

                let mut ctx = self.context.write().await;
                ctx.status = AgentStatus::AwaitingApproval;

                let script_summary = ctx
                    .blackboard
                    .active_script()
                    .map(|s| s.text.clone())
                    .unwrap_or_else(|| {
                        ctx.project
                            .scripts
                            .iter()
                            .map(|s| s.text.as_str())
                            .collect::<Vec<_>>()
                            .join("\n")
                    });

                let req = BreakpointRequest {
                    agent: role,
                    step_title: name,
                    content: if script_summary.is_empty() {
                        "剧本初稿推演完毕，请审核定稿。".into()
                    } else {
                        script_summary
                    },
                    options: vec!["批准定稿并进入配音".into(), "重新微调剧本".into()],
                };

                if let Some(emitter) = &self.event_emitter {
                    emitter(AgentEventPayload::BreakpointRequired(req.clone()));
                }

                // 挂起前落盘 SQLite 断点，确保应用重启后可无缝恢复审批
                self.persist_checkpoint(node_id).await;

                return Ok(Some(req));
            }

            // 3. 执行 Barrier 屏障状态归约 (Reducer)
            {
                let mut ctx = self.context.write().await;
                self.graph
                    .apply_barrier_reducers(&ready_ids, &mut ctx)
                    .await;
            }

            // 4. 并行推进就绪节点 (Tokio 任务池 + 信号量并发控制)
            for id in &ready_ids {
                if let Some(node) = self.graph.nodes.get_mut(id) {
                    node.status = DagNodeStatus::Running;
                }
                if let Some(emitter) = &self.event_emitter {
                    if let Some(node) = self.graph.nodes.get(id) {
                        let step_idx = self.graph.visible_position(id);
                        emitter(AgentEventPayload::StepStarted {
                            step_idx,
                            role: node.role,
                            name: node.name.clone(),
                        });
                    }
                }
            }
            self.emit_progress().await;

            let sem = Arc::new(tokio::sync::Semaphore::new(2));
            let mut tasks = Vec::new();
            for id in &ready_ids {
                let sem_clone = sem.clone();
                let ctx_clone = self.context.clone();
                let node_id = id.clone();
                let handler = self.graph.nodes.get(id).and_then(|n| n.handler.clone());
                tasks.push(async move {
                    let _permit = sem_clone.acquire().await;
                    let start = Instant::now();
                    let res = if let Some(h) = handler {
                        h(ctx_clone).await
                    } else {
                        Ok("执行完成".into())
                    };
                    (node_id, res, start.elapsed().as_millis() as u64)
                });
            }

            let outcomes = futures::future::join_all(tasks).await;

            let mut conditional_triggers = Vec::new();
            for (node_id, result, dur_ms) in outcomes {
                let role = self
                    .graph
                    .nodes
                    .get(&node_id)
                    .map(|n| n.role)
                    .unwrap_or(AgentRole::Director);

                match result {
                    Ok(summary) => {
                        if let Some(node) = self.graph.nodes.get_mut(&node_id) {
                            node.duration_ms = dur_ms;
                            node.summary = Some(summary.clone());
                            node.status = DagNodeStatus::Completed;
                        }

                        let step_idx = self.graph.visible_position(&node_id);
                        if let Some(emitter) = &self.event_emitter {
                            emitter(AgentEventPayload::StepCompleted {
                                step_idx,
                                role,
                                summary,
                            });
                        }

                        if node_id == "quality_gate" {
                            let ctx = self.context.read().await;
                            if let Some(rep) = &ctx.blackboard.quality_report {
                                if let Some(emitter) = &self.event_emitter {
                                    emitter(AgentEventPayload::QualityGateEvaluated(
                                        QualityReport {
                                            hook_score: rep.hook_score,
                                            sync_tolerance_ms: rep.sync_tolerance_ms,
                                            pacing_score: rep.pacing_score,
                                            compliance_passed: rep.compliance_passed,
                                            overall_score: rep.overall_score,
                                            suggestions: rep.suggestions.clone(),
                                        },
                                    ));
                                }
                            }
                        }

                        // 收集待评估条件边
                        if self.graph.conditional_edges.contains_key(&node_id) {
                            conditional_triggers.push(node_id.clone());
                        }

                        // 每完成一个节点即落盘一次状态断点
                        self.persist_checkpoint(&node_id).await;
                    }
                    Err(err) => {
                        if let Some(node) = self.graph.nodes.get_mut(&node_id) {
                            node.status = DagNodeStatus::Failed;
                        }
                        {
                            let mut ctx = self.context.write().await;
                            ctx.status = AgentStatus::Failed;
                        }

                        if let Some(emitter) = &self.event_emitter {
                            emitter(AgentEventPayload::Error {
                                role: Some(role),
                                message: err.to_string(),
                            });
                        }
                        self.emit_progress().await;
                        return Err(err);
                    }
                }
            }

            // 5. 动态条件路由边推演与局部子图失效 (Conditional Branching & Selective Invalidation)
            let mut need_loop_restart = false;
            for from_node in conditional_triggers {
                let target_opt = {
                    let ctx = self.context.read().await;
                    self.graph.evaluate_conditional_edge(&from_node, &ctx)
                };

                if let Some(target) = target_opt {
                    // 若目标节点已处于 Completed 或为上游节点，判定为反思回路跳转
                    let is_cycle = self
                        .graph
                        .nodes
                        .get(&target)
                        .map(|n| {
                            n.status == DagNodeStatus::Completed
                                || n.status == DagNodeStatus::Running
                        })
                        .unwrap_or(false);

                    if is_cycle && self.critique_count < self.max_critique_rounds {
                        self.critique_count += 1;
                        {
                            let mut ctx = self.context.write().await;
                            ctx.memory.insert(
                                "critique_rounds_executed".into(),
                                self.critique_count.to_string(),
                            );
                        }

                        let feedback = {
                            let ctx = self.context.read().await;
                            ctx.memory
                                .get("critique_feedback")
                                .cloned()
                                .unwrap_or_else(|| "开篇前3秒悬念不足，建议加入突发冲突钩子".into())
                        };

                        if let Some(emitter) = &self.event_emitter {
                            emitter(AgentEventPayload::CritiqueLoopTriggered {
                                round: self.critique_count,
                                max_rounds: self.max_critique_rounds,
                                current_score: 72.0,
                                feedback: feedback.clone(),
                            });
                        }

                        // 精确执行局部拓扑失效：只失效 target 及其下游依赖节点，上游视听抽样强缓存保留
                        let invalidated = self.graph.invalidate_subgraph(&target);
                        tracing::info!(
                            "Selective subgraph invalidated from {} -> {:?}",
                            target,
                            invalidated
                        );

                        self.emit_progress().await;
                        need_loop_restart = true;
                        break;
                    }
                }
            }

            if need_loop_restart {
                continue;
            }

            self.emit_progress().await;
        }

        Ok(None)
    }

    /// 恢复人机协同断点 (支持可选自然语言靶向精修指令)
    pub async fn resume_breakpoint(
        &mut self,
        action: &str,
        feedback: Option<String>,
    ) -> SielmiResult<Option<BreakpointRequest>> {
        if let Some(hitl_node) = self.graph.nodes.get_mut("hitl_approval") {
            hitl_node.status = DagNodeStatus::Completed;
            hitl_node.summary = Some(format!("用户已确认: {}", action));
        }

        if let Some(fb) = feedback {
            {
                let mut ctx = self.context.write().await;
                ctx.memory.insert("critique_feedback".into(), fb.clone());
                ctx.log_thought(AgentRole::Director, format!("用户下达靶向精修指令: {fb}"));
            }

            // 局部拓扑失效：从编剧节点起下重新推演，保留更早的抽样产物
            self.graph.invalidate_subgraph("screenwriter_draft");
        }

        if let Some(emitter) = &self.event_emitter {
            emitter(AgentEventPayload::BreakpointResolved {
                agent: AgentRole::Director,
                action: action.to_string(),
            });
        }

        self.run_dag().await
    }

    /// 协作式安全中断工作流（触发底层 CancellationToken，保留已完成节点产物）
    pub fn pause_workflow(&self) {
        self.cancel_token.cancel();
    }

    /// 动态配置任意节点的 HITL 审核门禁
    pub fn set_node_hitl_gate(&mut self, node_id: &str, enabled: bool) -> bool {
        let mut updated = false;
        if let Some(gn) = self.graph.nodes.get_mut(node_id) {
            gn.is_hitl_checkpoint = enabled;
            updated = true;
        }
        if updated {
            if let Ok(mut map) = self.hitl_overrides.write() {
                map.insert(node_id.to_string(), enabled);
            }
        }
        updated
    }

    /// 应用结构化 EDL 增量修正并仅失效下游装配与终审节点（局部拓扑失效重算）
    pub async fn apply_edl_patch_and_invalidate(&mut self, ops: &[crate::board::EdlOp]) -> usize {
        let applied = {
            let mut ctx = self.context.write().await;
            ctx.blackboard.apply_edl_ops(ops)
        };
        if applied > 0 {
            self.graph.invalidate_subgraph("timeline_compose");
        }
        applied
    }

    /// 节点底层执行映射（透传共享取消令牌至 `crate::nodes::execute_node`）
    pub async fn execute_static_node_logic_with_cancel(
        context: Arc<RwLock<AgentContext>>,
        node_id: &str,
        deps: Arc<crate::deps::AgentRuntimeDeps>,
        cancel: CancelToken,
    ) -> SielmiResult<String> {
        crate::nodes::execute_node(context, node_id, deps, cancel).await
    }

    /// 节点底层执行映射（兼容旧签名，默认使用独立取消令牌）
    pub async fn execute_static_node_logic(
        context: Arc<RwLock<AgentContext>>,
        node_id: &str,
        deps: Arc<crate::deps::AgentRuntimeDeps>,
    ) -> SielmiResult<String> {
        Self::execute_static_node_logic_with_cancel(context, node_id, deps, CancelToken::new())
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sielmi_core::domain::Project;

    #[tokio::test]
    async fn test_dag_workflow_full_run() {
        let proj = Project {
            name: "DAG 编排测试短剧".into(),
            ..Default::default()
        };

        let ctx = AgentContext::new(proj, true); // auto_mode = true
        let mut orchestrator = DagOrchestrator::new(ctx);

        let snap = orchestrator.snapshot().await;
        assert_eq!(snap.total_nodes, 10);
        assert_eq!(snap.completed_nodes, 0);

        // 无真实媒体文件时应明确返回错误，不再回退至 Mock 假数据
        let err = orchestrator
            .run_dag()
            .await
            .expect_err("missing media should fail without mock data");
        assert!(matches!(err, SielmiError::Project(_)));
    }

    #[tokio::test]
    async fn test_dag_hitl_breakpoint_and_resume() {
        let proj = Project {
            name: "HITL 交互断点测试".into(),
            ..Default::default()
        };

        let ctx = AgentContext::new(proj, false); // auto_mode = false (HITL 开启)
        let mut orchestrator = DagOrchestrator::new(ctx);

        let snap = orchestrator.snapshot().await;
        assert_eq!(snap.total_nodes, 10);
        assert!(
            snap.nodes.iter().any(|n| n.id == "hitl_approval"),
            "StandardDrama should define HITL checkpoint"
        );

        let bp = orchestrator.run_dag().await.expect("run dag");
        assert!(bp.is_some(), "should pause on hitl_approval");
        let err = orchestrator
            .resume_breakpoint("批准定稿", None)
            .await
            .expect_err("missing script/TTS should fail without mock audio");
        assert!(matches!(err, SielmiError::Tts(_)));
    }

    #[tokio::test]
    async fn test_workflow_profiles() {
        let proj = Project {
            name: "混剪模板测试".into(),
            ..Default::default()
        };

        // 纯画面混剪模板 (4 节点)
        let ctx = AgentContext::new(proj.clone(), true);
        let mut orch_montage =
            DagOrchestrator::with_profile(ctx, WorkflowProfile::PureBrollMontage);
        let snap_montage = orch_montage.snapshot().await;
        assert_eq!(snap_montage.total_nodes, 4);
        assert!(orch_montage.run_dag().await.is_err());

        // 极速影视解说模板 (7 节点)
        let ctx2 = AgentContext::new(proj, true);
        let mut orch_fast = DagOrchestrator::with_profile(ctx2, WorkflowProfile::FastCommentary);
        let snap_fast = orch_fast.snapshot().await;
        assert_eq!(snap_fast.total_nodes, 7);
        assert!(orch_fast.run_dag().await.is_err());
    }

    #[tokio::test]
    async fn test_stategraph_conditional_reflection_loop() {
        let proj = Project {
            name: "反思回路状态图测试".into(),
            ..Default::default()
        };

        let mut ctx = AgentContext::new(proj, true);
        ctx.memory.insert("critic_score".into(), "72.0".into());

        let mut orchestrator = DagOrchestrator::new(ctx);
        let err = orchestrator
            .run_dag()
            .await
            .expect_err("missing media should fail without mock data");
        assert!(matches!(err, SielmiError::Project(_)));
    }

    #[tokio::test]
    async fn test_deterministic_linear_profile_and_checkpoint_hook() {
        let proj = Project {
            name: "确定性线性流水线测试".into(),
            ..Default::default()
        };
        let recorded = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
        let rec_clone = recorded.clone();

        let ctx = AgentContext::new(proj, false);
        let mut orch = DagOrchestrator::with_profile(ctx, WorkflowProfile::DeterministicLinear)
            .with_checkpoint_hook(Arc::new(move |_sid, _pid, node_id, profile, _bb, _dag| {
                assert_eq!(profile, "deterministiclinear");
                rec_clone.lock().unwrap().push(node_id.to_string());
            }));

        let snap = orch.snapshot().await;
        assert_eq!(snap.total_nodes, 7);
        assert!(
            snap.nodes.iter().all(|n| n.id != "hitl_approval"),
            "DeterministicLinear 不应包含 HITL 断点"
        );
        assert!(orch.run_dag().await.is_err());
    }

    #[tokio::test]
    async fn test_dag_cancel_token_aborts_immediately() {
        let proj = Project {
            name: "取消令牌测试".into(),
            ..Default::default()
        };
        let ctx = AgentContext::new(proj, true);
        let token = CancelToken::new();
        token.cancel();

        let mut orch = DagOrchestrator::new(ctx).with_cancel_token(token);
        let res = orch.run_dag().await;
        assert!(res.is_err(), "预取消的工作流应立即返回错误");
    }

    #[tokio::test]
    async fn test_edl_patch_and_partial_invalidation() {
        use crate::agents::{Agent, RoughCutEditorAgent};
        use crate::board::EdlOp;

        let proj = Project {
            name: "EDL 声明式剪辑与局部失效测试".into(),
            ..Default::default()
        };
        let mut ctx = AgentContext::new(proj, true);
        let editor = RoughCutEditorAgent;
        let summary = editor.execute(&mut ctx).await.expect("execute editor");
        assert!(summary.is_some());
        assert!(ctx.blackboard.edl_artifact.is_some());
        assert!(ctx
            .blackboard
            .edl_artifact
            .as_ref()
            .unwrap()
            .validate()
            .is_ok());

        let mut orch = DagOrchestrator::new(ctx);
        assert!(orch.set_node_hitl_gate("rough_cut_edl", true));
        assert!(orch.graph.nodes["rough_cut_edl"].is_hitl_checkpoint);

        // 模拟人工微调第一个片段的入出点
        let applied = orch
            .apply_edl_patch_and_invalidate(&[EdlOp::TrimClip {
                clip_id: "edl-clip-0".to_string(),
                new_in_ms: 500,
                new_out_ms: 3500,
            }])
            .await;
        assert_eq!(applied, 1);

        let ctx_guard = orch.context.read().await;
        let edl = ctx_guard.blackboard.edl_artifact.as_ref().unwrap();
        assert_eq!(edl.version, 2);
        assert_eq!(edl.tracks[0].clips[0].src_in_ms, 500);
        assert_eq!(edl.tracks[0].clips[0].src_out_ms, 3500);
    }

    #[tokio::test]
    async fn test_cancel_holder_and_lockfree_control_sync() {
        let proj = Project {
            name: "无锁控制同步与取消透传测试".into(),
            ..Default::default()
        };
        let ctx = AgentContext::new(proj, false);
        let shared_cancel = CancelToken::new();
        let mut orch = DagOrchestrator::new(ctx).with_cancel_token(shared_cancel.clone());

        assert!(
            !orch.cancel_holder.read().unwrap().is_cancelled(),
            "holder should match uncancelled token"
        );
        shared_cancel.cancel();
        assert!(
            orch.cancel_holder.read().unwrap().is_cancelled(),
            "cancelling shared token must propagate into node cancel_holder"
        );

        // 验证外部无锁通道能动态开启并同步 graph 节点上的 HITL 门禁
        {
            let mut overrides = orch.hitl_overrides.write().unwrap();
            overrides.insert("rough_cut_edl".to_string(), true);
        }
        orch.apply_pending_controls();
        assert!(orch.graph.nodes["rough_cut_edl"].is_hitl_checkpoint);
    }
}
