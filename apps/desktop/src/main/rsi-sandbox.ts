import { randomUUID } from 'node:crypto';
import type { PlannerInput, PlannerResult } from '../../../../packages/contracts/src/knowledge-planner.ts';
import { PolicyValidationSuiteSchema } from '../../../../packages/contracts/src/reflection.ts';
import type { KnowledgeItem, RoleId } from '../../../../packages/contracts/src/tools.ts';
import { createPolicyValidationSuite } from '../../../../evals/policy/validation-scenarios.ts';
import {
  createInterviewWorkflow,
  finishInterviewWorkflow,
  planInterviewQuestion,
  submitInterviewAnswer,
} from '../../../agent/src/orchestration/session-workflow.ts';
import { selectNextQuestion } from '../../../agent/src/planning/select-question.ts';
import { evaluateWorkflowRsi } from '../../../agent/src/reflection/evaluate-workflow-rsi.ts';
import { applyExperimentOperation, createExperimentRegistry } from '../../../agent/src/reflection/experiment-registry.ts';
import type { RsiSandboxRunResult } from '../shared/bridge.ts';

/**
 * Pure deterministic local RSI sandbox runner (`liveModelCalls: 0`).
 * Never imports Pi SDK or writes to SQLite; strictly marked synthetic & not_published.
 */
export async function runLocalRsiSandbox(roleId: RoleId): Promise<RsiSandboxRunResult> {
  const startNow = Date.now();
  const identity = { userId: 'rsi-sandbox', roleId };
  const policy = {
    id: `rsi-baseline-${roleId}`,
    roleId,
    parameters: { maxFollowupDepth: 2, maxTurns: 3, wrapUpSeconds: 30 },
  };
  const sourceSessionId = `rsi-source-${roleId}-${startNow}`;
  const experimentId = `sandbox-rsi-${roleId}`;

  let workflow = createInterviewWorkflow({
    identity,
    session: {
      sessionId: sourceSessionId,
      roleId,
      durationMinutes: 20,
      skills: [
        { skillId: 'primary', relevance: 1 },
        { skillId: 'secondary', relevance: 0.1 },
        { skillId: 'third', relevance: 0.1 },
      ],
    },
    policy,
    goal: '合成 RSI 沙盒复现场次',
    skillLabels: { primary: '核心机制', secondary: '关联技能', third: '拓展维度' },
    allowDraftKnowledge: true,
    now: startNow,
  });

  const catalog: KnowledgeItem[] = Array.from({ length: 3 }, (_, i) => ({
    id: `synthetic-${roleId}-q${i}`,
    roleId,
    skillId: 'primary',
    questionType: 'technical',
    difficulty: 1,
    question: roleId === 'java-backend' ? `合成事务边界诊断 ${i + 1}` : `合成异步状态诊断 ${i + 1}`,
    keyPoints: ['说明边界条件与失败恢复'],
    rubric: [{ criterionId: 'correctness', description: '合成手工量规', maxScore: 4, weight: 1 }],
    sourceIds: ['team-original'],
    version: 'synthetic-1',
    reviewStatus: 'draft',
  }));

  const plan = async (input: PlannerInput): Promise<PlannerResult> => {
    const selection = selectNextQuestion(
      {
        state: input.state,
        now: Date.now(),
        knowledge: catalog,
        askedQuestionIds: input.askedQuestionIds,
        planningPolicy: input.planningPolicy,
      },
      { allowDraftKnowledge: true },
    );
    const items = catalog.filter((item) => !input.askedQuestionIds.includes(item.id));
    return {
      kind: 'uncommitted-knowledge-plan',
      selection,
      modelMessages: 0,
      receipts: [
        {
          callId: randomUUID(),
          toolName: 'query_role_knowledge',
          durationMs: 0,
          status: items.length ? 'ok' : 'empty',
          sourceIds: items.length ? ['team-original'] : [],
          data: { items },
        },
      ],
    };
  };

  const evaluate = async () => ({
    evidence: [{ id: 'e', start: 0, end: 4, excerpt: '边界条件' }],
    criterionScores: [{ criterionId: 'correctness', score: 1, evidenceIds: ['e'] }],
    feedback: { strengths: ['合成固定评分'], improvements: ['补充其他技能诊断'] },
  });

  for (let i = 0; i < 3; i += 1) {
    const context = { ...identity, runId: `rsi-plan-${i}`, attemptId: 'a', deadlineAt: Date.now() + 60_000 };
    workflow = await planInterviewQuestion(workflow, { identity, expectedRevision: workflow.revision, context }, { plan });
    workflow = await submitInterviewAnswer(
      workflow,
      {
        identity,
        expectedRevision: workflow.revision,
        context: { ...context, runId: `rsi-answer-${i}` },
        observationId: `rsi-o${i}`,
        answer: { id: `rsi-a${i}`, text: '边界条件还需验证。' },
        quality: 1,
        evidenceMode: 'offline-fixture',
      },
      { evaluate },
    );
  }

  workflow = await finishInterviewWorkflow(workflow, {
    identity,
    expectedRevision: workflow.revision,
    sourceGroupId: `development-sandbox-${roleId}`,
  });

  const generatedAt = workflow.closeout!.generatedAt;
  const registry = createExperimentRegistry({
    experimentId,
    roleId,
    baselinePolicy: workflow.policy,
    now: generatedAt,
  });

  const suite = PolicyValidationSuiteSchema.parse(createPolicyValidationSuite(roleId));
  const evalNow = Math.max(Date.now(), generatedAt);
  const nextSessionId = `sandbox-next-${roleId}-${evalNow}`;

  const rsi = await evaluateWorkflowRsi(
    {
      identity,
      snapshot: workflow,
      experimentId,
      registry,
      expectedRegistryVersion: 0,
      operationId: `sandbox-eval-${evalNow}`,
      suite,
      developmentGroupIds: [],
      developmentSessionIds: [],
      nextSessionId,
      now: evalNow,
    },
    { now: () => evalNow },
  );

  const reflection = workflow.closeout!.reflection;
  const candidate = reflection.candidate;
  const firstChange = candidate?.changes[0] ?? rsi.changes?.[0] ?? null;

  const devGroupSet = new Set(rsi.isolation.developmentGroupIds);
  const overlapCount = rsi.isolation.validationGroupIds.filter((g) => devGroupSet.has(g)).length;

  let rollbackVerified: RsiSandboxRunResult['rollbackVerified'] = null;
  if (rsi.activeAfter !== workflow.policy.id) {
    const rb = applyExperimentOperation(rsi.registryCandidate, {
      experimentId,
      roleId,
      operationId: `sandbox-rb-${evalNow}`,
      expectedVersion: rsi.registryCandidate.version,
      now: evalNow,
      action: 'rollback',
      targetPolicyId: workflow.policy.id,
      reason: '合成沙盒一键回退基线验证',
    });
    const restoredPolicy = rb.policies.find((p) => p.id === rb.activePolicyId);
    rollbackVerified = {
      targetPolicyId: rb.activePolicyId,
      restoredDepth: restoredPolicy?.parameters.maxFollowupDepth ?? workflow.policy.parameters.maxFollowupDepth,
      registryVersionAfter: rb.version,
      status: 'rolled_back',
    };
  }

  return {
    roleId,
    sourceCatalogMode: 'hand-authored-synthetic',
    evidenceMode: 'synthetic',
    scope: 'offline-experiment',
    productionPublished: false,
    deploymentStatus: 'not_published',
    liveModelCalls: 0,
    experimentId,
    sourceSessionId,
    metrics: reflection.metrics,
    findings: reflection.findings.map((f) => ({ code: f.code, count: f.observationIds.length })),
    change: firstChange
      ? {
          parameter: firstChange.parameter,
          from: firstChange.from,
          to: firstChange.to,
          reason: firstChange.reason,
        }
      : null,
    baselinePolicyId: workflow.policy.id,
    candidatePolicyId: candidate?.id ?? null,
    activeBefore: rsi.activeBefore,
    activeAfter: rsi.activeAfter,
    oldDepth: workflow.policy.parameters.maxFollowupDepth,
    previewDepth: rsi.nextSessionPin.policy.parameters.maxFollowupDepth,
    previewNextSessionId: rsi.nextSessionPin.sessionId,
    isolation: {
      developmentGroupIds: rsi.isolation.developmentGroupIds,
      validationGroupIds: rsi.isolation.validationGroupIds,
      overlapCount,
    },
    status: rsi.status,
    evaluation: rsi.evaluation
      ? {
          suiteVersion: rsi.evaluation.suiteVersion,
          baselineMatched: rsi.evaluation.baseline.matched,
          candidateMatched: rsi.evaluation.candidate.matched,
          total: rsi.evaluation.baseline.total,
          baselineRate: rsi.evaluation.baseline.value,
          candidateRate: rsi.evaluation.candidate.value,
          delta: rsi.evaluation.delta,
          regressions: rsi.evaluation.regressions,
          reasons: rsi.evaluation.reasons,
          cases: rsi.evaluation.cases.map((c) => ({
            id: c.id,
            groupId: c.groupId,
            expectedAction: c.expected.action,
            expectedSkill: c.expected.skillId,
            baselineAction: c.baseline.action,
            baselineSkill: c.baseline.skillId,
            candidateAction: c.candidate.action,
            candidateSkill: c.candidate.skillId,
            baselineMatched: c.baselineMatched,
            candidateMatched: c.candidateMatched,
          })),
        }
      : null,
    explanation: rsi.explanation,
    rollbackVerified,
  };
}
