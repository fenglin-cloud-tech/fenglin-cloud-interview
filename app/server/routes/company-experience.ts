import { Router } from 'express';
import { db, nowIso } from '../db.js';
import { HttpError, idOf, num, str } from '../util.js';

/**
 * 公司体验记录：面完后给流程打分，记录等待时长、是否守时、是否给反馈。
 * 同类公司/岗位再次出现时，前端用 /company-experience/reminder 给出提醒。
 */
export const companyExperienceRouter = Router();

interface ExperienceRow {
  id: number;
  company: string;
  job_id: number | null;
  interview_id: number | null;
  score: number;
  rounds: number;
  wait_minutes: number;
  punctual: number;
  gave_feedback: number;
  note: string;
  created_at: string;
}

function listRows(company?: string) {
  const where = company ? 'WHERE ce.company = ?' : '';
  const stmt = db.prepare(
    `SELECT ce.*, j.title AS job_title FROM company_experience ce
     LEFT JOIN job j ON j.id = ce.job_id
     ${where}
     ORDER BY ce.created_at DESC, ce.id DESC`,
  );
  return (company ? stmt.all(company) : stmt.all()) as (ExperienceRow & { job_title: string | null })[];
}

companyExperienceRouter.get('/company-experience', (_req, res) => {
  const items = listRows();
  const byCompany = new Map<string, { company: string; count: number; scoreSum: number; lastAt: string }>();
  for (const item of items) {
    const cur = byCompany.get(item.company) || { company: item.company, count: 0, scoreSum: 0, lastAt: item.created_at };
    cur.count += 1;
    cur.scoreSum += item.score;
    if (item.created_at > cur.lastAt) cur.lastAt = item.created_at;
    byCompany.set(item.company, cur);
  }
  const companies = [...byCompany.values()]
    .map((c) => ({ company: c.company, count: c.count, avgScore: Math.round((c.scoreSum / c.count) * 10) / 10, lastAt: c.lastAt }))
    .sort((a, b) => a.avgScore - b.avgScore || b.lastAt.localeCompare(a.lastAt));
  res.json({ items, companies });
});

companyExperienceRouter.post('/company-experience', (req, res) => {
  const body = req.body ?? {};
  const company = str(body.company, 80).trim();
  if (!company) throw new HttpError(400, '请填写公司名称');
  const info = db
    .prepare(
      `INSERT INTO company_experience
       (company, job_id, interview_id, score, rounds, wait_minutes, punctual, gave_feedback, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      company,
      body.jobId ? Number(body.jobId) : null,
      body.interviewId ? Number(body.interviewId) : null,
      Math.max(1, Math.min(5, num(body.score, 3))),
      Math.max(1, Math.min(10, num(body.rounds, 1))),
      Math.max(0, Math.min(600, num(body.waitMinutes, 0))),
      body.punctual === false ? 0 : 1,
      body.gaveFeedback ? 1 : 0,
      str(body.note, 600),
      nowIso(),
    );
  const item = db
    .prepare(
      'SELECT ce.*, j.title AS job_title FROM company_experience ce LEFT JOIN job j ON j.id = ce.job_id WHERE ce.id = ?',
    )
    .get(Number(info.lastInsertRowid));
  res.status(201).json({ item });
});

companyExperienceRouter.delete('/company-experience/:id', (req, res) => {
  db.prepare('DELETE FROM company_experience WHERE id = ?').run(idOf(req));
  res.json({ ok: true });
});

/** 同类岗位再出现时：按公司名或岗位标题匹配历史记录，返回提醒与坑点。 */
companyExperienceRouter.get('/company-experience/reminder', (req, res) => {
  const company = str(req.query.company, 80).trim();
  const jobTitle = str(req.query.jobTitle, 120).trim();
  if (!company && !jobTitle) {
    res.json({ matched: false, items: [], message: '' });
    return;
  }
  const items = db
    .prepare(
      `SELECT ce.*, j.title AS job_title FROM company_experience ce
       LEFT JOIN job j ON j.id = ce.job_id
       WHERE (? <> '' AND ce.company = ?)
          OR (? <> '' AND j.title LIKE '%' || ? || '%')
       ORDER BY ce.created_at DESC, ce.id DESC LIMIT 5`,
    )
    .all(company, company, jobTitle, jobTitle) as (ExperienceRow & { job_title: string | null })[];
  if (!items.length) {
    res.json({ matched: false, items: [], message: '' });
    return;
  }
  const avg = Math.round((items.reduce((sum, item) => sum + item.score, 0) / items.length) * 10) / 10;
  const pitfalls: string[] = [];
  const slow = items.filter((item) => item.wait_minutes >= 30);
  if (slow.length) pitfalls.push(`有 ${slow.length} 次等待超过 30 分钟（最长 ${Math.max(...slow.map((i) => i.wait_minutes))} 分钟）`);
  if (items.some((item) => !item.punctual)) pitfalls.push('有面试官迟到或临时改期');
  if (!items.some((item) => item.gave_feedback)) pitfalls.push('面完没有给反馈');
  const rounds = Math.max(...items.map((item) => item.rounds));
  if (rounds >= 3) pitfalls.push(`流程偏长，最多走到 ${rounds} 轮`);
  const message =
    avg <= 2.5 || pitfalls.length
      ? `你之前记录过 ${items[0].company}：体验 ${avg} 分。${pitfalls.length ? `注意：${pitfalls.join('；')}。` : ''}`
      : `你之前记录过 ${items[0].company}：体验 ${avg} 分，流程整体正常。`;
  res.json({ matched: true, items, avgScore: avg, pitfalls, message });
});
