import { Router } from 'express';
import { db, nowIso, parseJson } from '../db.js';
import { HttpError, str } from '../util.js';

/**
 * 跨岗位洞察 / 求职时间线 / 数据一致性自检。
 * 全部只读既有表；一致性修正动作是显式的、可追溯的单条操作。
 */
export const insightsRouter = Router();

const STAGE_LABEL: Record<string, string> = {
  applied: '已投递',
  written: '笔试',
  interview1: '一面',
  interview2: '二面',
  hr: 'HR 面',
  offer: 'Offer',
  rejected: '已拒绝',
  withdrawn: '已撤回',
};

/* ---------------- 跨岗位共性缺口 ---------------- */

insightsRouter.get('/insights/cross-gap', (_req, res) => {
  const analyses = db
    .prepare('SELECT id, resume_id, job_id, result_json, created_at FROM jd_analysis ORDER BY id DESC')
    .all() as { id: number; resume_id: number | null; job_id: number | null; result_json: string; created_at: string }[];

  // 同一个岗位只取最新一次诊断，避免重复诊断把频次刷高。
  const latestByJob = new Map<number, { id: number; jobId: number; missing: string[] }>();
  for (const row of analyses) {
    if (!row.job_id || latestByJob.has(row.job_id)) continue;
    const result = parseJson<{ missingKeywords?: string[] }>(row.result_json, {});
    const missing = (result.missingKeywords || []).map((s) => String(s || '').trim()).filter(Boolean);
    latestByJob.set(row.job_id, { id: row.id, jobId: row.job_id, missing });
  }

  const latestResume = db.prepare('SELECT content FROM resume ORDER BY id DESC LIMIT 1').get() as
    | { content: string }
    | undefined;
  const resumeText = (latestResume?.content || '').toLowerCase();

  const counts = new Map<string, Set<number>>();
  for (const analysis of latestByJob.values()) {
    for (const keyword of analysis.missing) {
      const set = counts.get(keyword) || new Set<number>();
      set.add(analysis.jobId);
      counts.set(keyword, set);
    }
  }

  const jobCount = latestByJob.size;
  const items = [...counts.entries()]
    .map(([keyword, jobs]) => ({
      keyword,
      jobs: jobs.size,
      share: jobCount ? Math.round((jobs.size / jobCount) * 100) : 0,
      covered: resumeText.includes(keyword.toLowerCase()),
      priority: jobs.size * 2 + (resumeText.includes(keyword.toLowerCase()) ? 0 : 3),
    }))
    .sort((a, b) => b.jobs - a.jobs || Number(a.covered) - Number(b.covered) || a.keyword.localeCompare(b.keyword))
    .slice(0, 20);

  res.json({
    jobCount,
    analysisCount: latestByJob.size,
    items,
    top: items.slice(0, 5),
    direction:
      items.length > 0
        ? `你诊断过的 ${jobCount} 个岗位里，出现频率最高的缺口是「${items[0].keyword}」（${items[0].jobs} 个岗位）。`
        : '还没有 JD 诊断记录，先去岗位页做一次匹配诊断。',
  });
});

/* ---------------- 求职时间线 ---------------- */

insightsRouter.get('/timeline', (_req, res) => {
  const events: {
    id: string;
    kind: 'application' | 'stage' | 'interview' | 'review' | 'offer';
    date: string;
    title: string;
    detail: string;
    score: number | null;
  }[] = [];

  const apps = db
    .prepare('SELECT id, company, title, applied_on, stage, updated_at FROM application ORDER BY applied_on ASC, id ASC')
    .all() as { id: number; company: string; title: string; applied_on: string; stage: string; updated_at: string }[];
  for (const app of apps) {
    events.push({
      id: `app-${app.id}`,
      kind: 'application',
      date: app.applied_on,
      title: `${app.company} · ${app.title}`,
      detail: '投递',
      score: null,
    });
  }

  const logs = db
    .prepare(
      `SELECT l.id, l.to_stage, l.changed_at, a.company, a.title
       FROM application_stage_log l JOIN application a ON a.id = l.application_id
       ORDER BY l.changed_at ASC, l.id ASC`,
    )
    .all() as { id: number; to_stage: string; changed_at: string; company: string; title: string }[];
  for (const log of logs) {
    if (log.to_stage === 'applied') continue;
    events.push({
      id: `stage-${log.id}`,
      kind: log.to_stage === 'offer' ? 'offer' : 'stage',
      date: log.changed_at.slice(0, 10),
      title: `${log.company} · ${log.title}`,
      detail: STAGE_LABEL[log.to_stage] || log.to_stage,
      score: null,
    });
  }

  const interviews = db
    .prepare(
      `SELECT i.id, i.started_at, i.overall_score, i.status, j.company, j.title
       FROM interview i LEFT JOIN job j ON j.id = i.job_id
       WHERE i.status = 'finished' ORDER BY i.started_at ASC, i.id ASC`,
    )
    .all() as { id: number; started_at: string; overall_score: number | null; status: string; company: string | null; title: string | null }[];
  for (const iv of interviews) {
    events.push({
      id: `iv-${iv.id}`,
      kind: 'interview',
      date: iv.started_at.slice(0, 10),
      title: iv.company ? `${iv.company} · ${iv.title}` : '模拟面试',
      detail: iv.overall_score != null ? `面试完成 · ${iv.overall_score} 分` : '面试完成',
      score: iv.overall_score,
    });
  }

  const reviews = db
    .prepare('SELECT id, question, rating, created_at FROM review ORDER BY created_at ASC, id ASC')
    .all() as { id: number; question: string; rating: number; created_at: string }[];
  for (const rv of reviews) {
    events.push({
      id: `rv-${rv.id}`,
      kind: 'review',
      date: rv.created_at.slice(0, 10),
      title: rv.question.slice(0, 40),
      detail: `复盘 · 自评 ${rv.rating} 星`,
      score: null,
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const scorePoints = events.filter((e) => e.score != null).map((e) => ({ date: e.date, score: e.score as number, title: e.title }));
  res.json({
    generatedAt: nowIso(),
    events,
    scorePoints,
    summary: {
      applications: apps.length,
      interviews: interviews.length,
      reviews: reviews.length,
      offers: events.filter((e) => e.kind === 'offer').length,
    },
  });
});

/* ---------------- 数据一致性自检 ---------------- */

interface ConsistencyIssue {
  key: string;
  type: string;
  severity: 'warn' | 'error';
  message: string;
  action: 'fix' | 'ignore' | 'both';
}

function makeIssues(): ConsistencyIssue[] {
  const issues: ConsistencyIssue[] = [];
  const jobExists = (id: number | null) =>
    id == null ? true : !!db.prepare('SELECT id FROM job WHERE id = ?').get(id);
  const resumeExists = (id: number | null) =>
    id == null ? true : !!db.prepare('SELECT id FROM resume WHERE id = ?').get(id);
  const interviewExists = (id: number | null) =>
    id == null ? true : !!db.prepare('SELECT id FROM interview WHERE id = ?').get(id);

  // 有面试但投递台账里没有对应岗位
  const interviewJobs = db
    .prepare(
      `SELECT i.job_id, COUNT(*) AS n, j.company, j.title
       FROM interview i JOIN job j ON j.id = i.job_id
       WHERE i.job_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM application a WHERE a.job_id = i.job_id)
       GROUP BY i.job_id`,
    )
    .all() as { job_id: number; n: number; company: string; title: string }[];
  for (const row of interviewJobs) {
    issues.push({
      key: `interview-no-app:${row.job_id}`,
      type: 'interview-no-application',
      severity: 'warn',
      message: `「${row.company} · ${row.title}」有 ${row.n} 场面试，但投递台账里没有对应记录。`,
      action: 'both',
    });
  }

  const interviewRows = db.prepare('SELECT id, job_id, resume_id FROM interview').all() as {
    id: number;
    job_id: number | null;
    resume_id: number | null;
  }[];
  for (const row of interviewRows) {
    if (!jobExists(row.job_id)) {
      issues.push({
        key: `interview-orphan-job:${row.id}`,
        type: 'interview-orphan-job',
        severity: 'error',
        message: `面试 #${row.id} 关联的岗位已删除。`,
        action: 'both',
      });
    }
    if (!resumeExists(row.resume_id)) {
      issues.push({
        key: `interview-orphan-resume:${row.id}`,
        type: 'interview-orphan-resume',
        severity: 'warn',
        message: `面试 #${row.id} 指向的简历已删除。`,
        action: 'both',
      });
    }
  }

  const apps = db.prepare('SELECT id, job_id, resume_id, company, title FROM application').all() as {
    id: number;
    job_id: number | null;
    resume_id: number | null;
    company: string;
    title: string;
  }[];
  for (const row of apps) {
    if (!jobExists(row.job_id)) {
      issues.push({
        key: `application-orphan-job:${row.id}`,
        type: 'application-orphan-job',
        severity: 'warn',
        message: `投递「${row.company} · ${row.title}」关联的岗位已删除。`,
        action: 'both',
      });
    }
    if (!resumeExists(row.resume_id)) {
      issues.push({
        key: `application-orphan-resume:${row.id}`,
        type: 'application-orphan-resume',
        severity: 'warn',
        message: `投递「${row.company} · ${row.title}」指向的简历已删除。`,
        action: 'both',
      });
    }
  }

  // 简历版本（parent_id）指向已删除的简历
  const resumes = db.prepare('SELECT id, title, parent_id FROM resume').all() as {
    id: number;
    title: string;
    parent_id: number | null;
  }[];
  for (const row of resumes) {
    if (row.parent_id != null && !resumes.some((r) => r.id === row.parent_id)) {
      issues.push({
        key: `resume-orphan-parent:${row.id}`,
        type: 'resume-orphan-parent',
        severity: 'warn',
        message: `简历版本「${row.title}」指向的父简历已删除。`,
        action: 'both',
      });
    }
  }

  const reviews = db.prepare('SELECT id, interview_id, job_id, question FROM review').all() as {
    id: number;
    interview_id: number | null;
    job_id: number | null;
    question: string;
  }[];
  for (const row of reviews) {
    if (!interviewExists(row.interview_id)) {
      issues.push({
        key: `review-orphan-interview:${row.id}`,
        type: 'review-orphan-interview',
        severity: 'warn',
        message: `复盘「${row.question.slice(0, 20)}」关联的面试已删除。`,
        action: 'both',
      });
    }
    if (!jobExists(row.job_id)) {
      issues.push({
        key: `review-orphan-job:${row.id}`,
        type: 'review-orphan-job',
        severity: 'warn',
        message: `复盘「${row.question.slice(0, 20)}」关联的岗位已删除。`,
        action: 'both',
      });
    }
  }

  const analyses = db.prepare('SELECT id, resume_id, job_id FROM jd_analysis').all() as {
    id: number;
    resume_id: number | null;
    job_id: number | null;
  }[];
  for (const row of analyses) {
    if (!resumeExists(row.resume_id) || !jobExists(row.job_id)) {
      issues.push({
        key: `analysis-orphan:${row.id}`,
        type: 'analysis-orphan',
        severity: 'warn',
        message: `JD 诊断 #${row.id} 指向的简历或岗位已删除。`,
        action: 'both',
      });
    }
  }

  const banks = db.prepare('SELECT id, question, job_id FROM bank_item WHERE job_id IS NOT NULL').all() as {
    id: number;
    question: string;
    job_id: number;
  }[];
  for (const row of banks) {
    if (!jobExists(row.job_id)) {
      issues.push({
        key: `bank-orphan-job:${row.id}`,
        type: 'bank-orphan-job',
        severity: 'warn',
        message: `题库「${row.question.slice(0, 20)}」关联的岗位已删除。`,
        action: 'both',
      });
    }
  }

  return issues;
}

insightsRouter.get('/consistency', (_req, res) => {
  const ignored = new Set(
    (db.prepare('SELECT key FROM consistency_ignore').all() as { key: string }[]).map((row) => row.key),
  );
  const all = makeIssues();
  const items = all.filter((issue) => !ignored.has(issue.key));
  res.json({
    items,
    total: items.length,
    ignored: all.length - items.length,
    errors: items.filter((i) => i.severity === 'error').length,
    warnings: items.filter((i) => i.severity === 'warn').length,
  });
});

insightsRouter.post('/consistency/fix', (req, res) => {
  const key = str(req.body?.key, 160).trim();
  if (!key) throw new HttpError(400, '缺少问题标识');
  const [type, rawId] = key.split(':');
  const id = Number(rawId);
  if (!Number.isInteger(id)) throw new HttpError(400, '问题标识不正确');

  if (type === 'interview-no-app') {
    const job = db.prepare('SELECT id, company, title FROM job WHERE id = ?').get(id) as
      | { id: number; company: string; title: string }
      | undefined;
    if (!job) throw new HttpError(404, '岗位不存在，无法补建投递');
    const first = db
      .prepare('SELECT MIN(started_at) AS d FROM interview WHERE job_id = ?')
      .get(id) as { d: string | null };
    const now = nowIso();
    const info = db
      .prepare(
        `INSERT INTO application (company, title, job_id, resume_id, applied_on, stage, channel, note, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, 'interview1', '补建', '由一致性自检根据面试记录补建', ?, ?)`,
      )
      .run(job.company, job.title, job.id, (first.d || now).slice(0, 10), now, now);
    const appId = Number(info.lastInsertRowid);
    db.prepare(
      'INSERT INTO application_stage_log (application_id, from_stage, to_stage, note, changed_at) VALUES (?, NULL, ?, ?, ?)',
    ).run(appId, 'interview1', '由一致性自检补建', now);
    res.json({ ok: true, message: '已按面试记录补建投递台账' });
    return;
  }

  const clear: Record<string, [string, string]> = {
    'interview-orphan-job': ['interview', 'job_id'],
    'interview-orphan-resume': ['interview', 'resume_id'],
    'application-orphan-job': ['application', 'job_id'],
    'application-orphan-resume': ['application', 'resume_id'],
    'resume-orphan-parent': ['resume', 'parent_id'],
    'review-orphan-interview': ['review', 'interview_id'],
    'review-orphan-job': ['review', 'job_id'],
    'bank-orphan-job': ['bank_item', 'job_id'],
  };
  if (type === 'analysis-orphan') {
    db.prepare('UPDATE jd_analysis SET resume_id = NULL, job_id = NULL WHERE id = ?').run(id);
    res.json({ ok: true, message: '已清除诊断记录上的失效关联' });
    return;
  }
  const target = clear[type];
  if (!target) throw new HttpError(400, '这个问法暂不支持自动修正，可以忽略');
  db.prepare(`UPDATE ${target[0]} SET ${target[1]} = NULL WHERE id = ?`).run(id);
  res.json({ ok: true, message: '已清除失效关联' });
});

insightsRouter.post('/consistency/ignore', (req, res) => {
  const key = str(req.body?.key, 160).trim();
  if (!key) throw new HttpError(400, '缺少问题标识');
  db.prepare('INSERT OR IGNORE INTO consistency_ignore (key, created_at) VALUES (?, ?)').run(key, nowIso());
  res.json({ ok: true });
});
