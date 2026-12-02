import { db, parseJson } from './db.js';
import { localJdMatch } from './fallback.js';
import { detectJdLanguage } from './prompts.js';

/**
 * 面试评分卡：把已有的逐轮反馈聚合成四个维度，并补一个确定性的「岗位贴合」。
 * - 结构 / 证据 / 表达：来自每轮反馈的 structure / content / expression 均值；
 * - 岗位贴合：用岗位 JD 关键词覆盖回答文本，纯本地计算，不额外调用模型；
 * - 排除 reverse（反问环节），避免把「提问质量」混入回答表达。
 */

export interface ScorecardDims {
  structure: number | null;
  evidence: number | null;
  jobFit: number | null;
  expression: number | null;
}

export interface ScorecardInterview {
  id: number;
  startedAt: string;
  endedAt: string | null;
  jobId: number | null;
  jobTitle: string;
  resumeId: number | null;
  resumeTitle: string | null;
  overallScore: number | null;
  turns: number;
  dims: ScorecardDims;
  level: string;
}

export interface ScorecardData {
  generatedAt: string;
  interviews: ScorecardInterview[];
  averages: ScorecardDims;
  jobGroups: { jobId: number; title: string; count: number }[];
  notes: string[];
}

interface FeedbackLike {
  scores?: { structure?: number; content?: number; expression?: number };
}

function avg(values: number[]): number | null {
  if (!values.length) return null;
  return Math.round(values.reduce((sum, n) => sum + n, 0) / values.length);
}

function levelOf(value: number | null): string {
  if (value === null) return '待积累';
  if (value >= 85) return '优秀';
  if (value >= 70) return '良好';
  if (value >= 55) return '待提升';
  return '需重点练习';
}

export function computeScorecards(params: { jobId?: number; interviewId?: number } = {}): ScorecardData {
  const where: string[] = ["i.status = 'finished'"];
  const args: number[] = [];
  if (params.jobId) {
    where.push('i.job_id = ?');
    args.push(params.jobId);
  }
  if (params.interviewId) {
    where.push('i.id = ?');
    args.push(params.interviewId);
  }

  const rows = db
    .prepare(
      `SELECT i.id, i.started_at, i.ended_at, i.overall_score, i.job_id, i.resume_id,
              j.title AS job_title, j.jd AS job_jd, r.title AS resume_title
       FROM interview i
       LEFT JOIN job j ON j.id = i.job_id
       LEFT JOIN resume r ON r.id = i.resume_id
       WHERE ${where.join(' AND ')}
       ORDER BY i.started_at ASC, i.id ASC
       LIMIT 300`,
    )
    .all(...args) as {
    id: number;
    started_at: string;
    ended_at: string | null;
    overall_score: number | null;
    job_id: number | null;
    resume_id: number | null;
    job_title: string | null;
    job_jd: string | null;
    resume_title: string | null;
  }[];

  const turnStmt = db.prepare(
    "SELECT round_key, feedback_json, answer FROM interview_turn WHERE interview_id = ? AND skipped = 0 AND round_key != 'reverse' ORDER BY seq ASC",
  );

  const interviews: ScorecardInterview[] = rows.map((row) => {
    const turns = turnStmt.all(row.id) as { round_key: string; feedback_json: string | null; answer: string | null }[];
    const structures: number[] = [];
    const contents: number[] = [];
    const expressions: number[] = [];
    const answers: string[] = [];
    for (const turn of turns) {
      if (turn.answer && turn.answer.trim().length >= 10) answers.push(turn.answer.trim());
      if (!turn.feedback_json) continue;
      const feedback = parseJson<FeedbackLike | null>(turn.feedback_json, null);
      const scores = feedback?.scores;
      if (!scores) continue;
      if (typeof scores.structure === 'number') structures.push(scores.structure);
      if (typeof scores.content === 'number') contents.push(scores.content);
      if (typeof scores.expression === 'number') expressions.push(scores.expression);
    }

    let jobFit: number | null = null;
    const jd = String(row.job_jd ?? '').trim();
    const answerText = answers.join('\n');
    if (jd.length >= 30 && answerText.length >= 30) {
      jobFit = localJdMatch(answerText, jd, detectJdLanguage(jd)).score;
    }

    const dims: ScorecardDims = {
      structure: avg(structures),
      evidence: avg(contents),
      jobFit,
      expression: avg(expressions),
    };
    const present = [dims.structure, dims.evidence, dims.jobFit, dims.expression].filter(
      (n): n is number => typeof n === 'number',
    );
    const overall = row.overall_score ?? avg(present);

    return {
      id: row.id,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      jobId: row.job_id,
      jobTitle: row.job_title || '未关联岗位',
      resumeId: row.resume_id,
      resumeTitle: row.resume_title,
      overallScore: overall,
      turns: turns.filter((t) => (t.answer ?? '').trim().length > 0).length,
      dims,
      level: levelOf(overall),
    };
  });

  const averages: ScorecardDims = {
    structure: avg(interviews.map((i) => i.dims.structure).filter((n): n is number => n !== null)),
    evidence: avg(interviews.map((i) => i.dims.evidence).filter((n): n is number => n !== null)),
    jobFit: avg(interviews.map((i) => i.dims.jobFit).filter((n): n is number => n !== null)),
    expression: avg(interviews.map((i) => i.dims.expression).filter((n): n is number => n !== null)),
  };

  // 岗位筛选下拉始终列出全部有已完成面试的岗位，不受当前筛选影响。
  const groupRows = db
    .prepare(
      `SELECT i.job_id, j.title, COUNT(*) AS count
       FROM interview i JOIN job j ON j.id = i.job_id
       WHERE i.status = 'finished' AND i.job_id IS NOT NULL
       GROUP BY i.job_id, j.title
       ORDER BY j.title ASC`,
    )
    .all() as { job_id: number; title: string; count: number }[];

  return {
    generatedAt: new Date().toISOString(),
    interviews,
    averages,
    jobGroups: groupRows.map((g) => ({ jobId: Number(g.job_id), title: String(g.title), count: Number(g.count) })),
    notes: [
      '结构 / 证据 / 表达来自每轮 AI 反馈的均值；证据对应反馈里的 content 项。',
      '岗位贴合按岗位 JD 关键词覆盖本次回答文本自动计算，不额外调用模型。',
      '反问环节不计入四维评分；没有关联岗位或 JD 时，岗位贴合显示为空。',
    ],
  };
}
