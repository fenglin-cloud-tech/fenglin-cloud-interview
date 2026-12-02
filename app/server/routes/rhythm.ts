import { Router } from 'express';
import { db, nowIso } from '../db.js';
import { HttpError, num, str } from '../util.js';

/**
 * 求职节奏与状态：按周统计投递、面试、复盘与准备时长，配状态打卡。
 * 连续零回复时给出提醒和调整建议，数据全部来自既有表 + 每周打卡。
 */
export const rhythmRouter = Router();

const WEEKS = 6;
const STATUS_OPTIONS = ['稳定', '冲刺', '焦虑', '疲惫', '放松'];

function fmt(date: Date): string {
  return date.toLocaleDateString('sv-SE');
}

function weekStart(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function countRows(sql: string, from: string, to: string): number {
  return (db.prepare(sql).get(from, to) as { n: number }).n;
}

rhythmRouter.get('/stats/rhythm', (_req, res) => {
  const today = fmt(new Date());
  const start = weekStart(new Date());
  const weeks: {
    week: string;
    from: string;
    to: string;
    applications: number;
    replies: number;
    interviews: number;
    reviews: number;
    prepMinutes: number;
    status: string;
    note: string;
  }[] = [];

  for (let i = WEEKS - 1; i >= 0; i -= 1) {
    const ws = addDays(start, -i * 7);
    const from = fmt(ws);
    const we = addDays(ws, 6);
    const to = fmt(we > new Date() ? new Date() : we);
    const checkin = db.prepare('SELECT * FROM rhythm_checkin WHERE week = ?').get(from) as
      | { status: string; prep_minutes: number; note: string }
      | undefined;
    weeks.push({
      week: from,
      from,
      to,
      applications: countRows(
        "SELECT COUNT(*) AS n FROM application WHERE applied_on BETWEEN ? AND ? AND stage != 'withdrawn'",
        from,
        to,
      ),
      replies: countRows(
        `SELECT COUNT(*) AS n FROM application_stage_log
         WHERE to_stage IN ('written','interview1','interview2','hr','offer','rejected')
           AND substr(changed_at, 1, 10) BETWEEN ? AND ?`,
        from,
        to,
      ),
      interviews: countRows(
        "SELECT COUNT(*) AS n FROM interview WHERE status = 'finished' AND substr(started_at, 1, 10) BETWEEN ? AND ?",
        from,
        to,
      ),
      reviews: countRows(
        'SELECT COUNT(*) AS n FROM review WHERE substr(created_at, 1, 10) BETWEEN ? AND ?',
        from,
        to,
      ),
      prepMinutes: checkin?.prep_minutes || 0,
      status: checkin?.status || '',
      note: checkin?.note || '',
    });
  }

  // 连续零回复：从最近一周往回数，只看有投递的周。
  let zeroReplyWeeks = 0;
  for (let i = weeks.length - 1; i >= 0; i -= 1) {
    const week = weeks[i];
    if (week.applications === 0) continue;
    if (week.replies > 0) break;
    zeroReplyWeeks += 1;
  }

  const activeNoReply = db
    .prepare(
      `SELECT COUNT(*) AS n FROM application
       WHERE stage = 'applied' AND applied_on <= ?`,
    )
    .get(fmt(addDays(new Date(), -7))) as { n: number };

  const currentWeek = fmt(start);
  const checkin = db.prepare('SELECT * FROM rhythm_checkin WHERE week = ?').get(currentWeek) as
    | { week: string; status: string; prep_minutes: number; note: string; updated_at: string }
    | undefined;

  const last = weeks[weeks.length - 1];
  let alert = '';
  let advice = '';
  if (zeroReplyWeeks >= 2 || activeNoReply.n >= 3) {
    alert =
      zeroReplyWeeks >= 2
        ? `已经连续 ${zeroReplyWeeks} 周没有收到回复`
        : `有 ${activeNoReply.n} 条投递超过 7 天仍未回复`;
    advice =
      '先暂停加量，做三件事：回看最近 3 条投递的简历与 JD 匹配；把停滞投递按优先级跟进一遍；找同学或模拟面试做一次表达校准。';
  } else if (last.applications === 0) {
    alert = '本周还没有新增投递';
    advice = '把本周目标拆成「每天 1 条」：先选 3 个匹配度最高的岗位，再按 JD 改写简历关键词。';
  } else if (last.interviews === 0 && last.replies > 0) {
    alert = '有回复但还没转成面试';
    advice = '下一步重点准备一面：项目细节、数据来源和个人贡献各准备一个 1 分钟版本。';
  } else {
    advice = '节奏正常：保持每周投递、至少一场模拟面试和一条复盘。';
  }

  res.json({
    generatedAt: nowIso(),
    weeks,
    currentWeek,
    checkin: checkin
      ? { week: checkin.week, status: checkin.status, prepMinutes: checkin.prep_minutes, note: checkin.note }
      : null,
    statusOptions: STATUS_OPTIONS,
    zeroReplyWeeks,
    activeNoReply: activeNoReply.n,
    alert,
    advice,
    totals: {
      applications: weeks.reduce((sum, w) => sum + w.applications, 0),
      interviews: weeks.reduce((sum, w) => sum + w.interviews, 0),
      reviews: weeks.reduce((sum, w) => sum + w.reviews, 0),
      prepMinutes: weeks.reduce((sum, w) => sum + w.prepMinutes, 0),
    },
  });
});

rhythmRouter.post('/rhythm/checkin', (req, res) => {
  const body = req.body ?? {};
  const week = /^\d{4}-\d{2}-\d{2}$/.test(String(body.week || ''))
    ? String(body.week)
    : fmt(weekStart(new Date()));
  const status = str(body.status, 20).trim();
  if (status && !STATUS_OPTIONS.includes(status)) throw new HttpError(400, '状态选项不正确');
  const prepMinutes = Math.max(0, Math.min(10_000, num(body.prepMinutes, 0)));
  const note = str(body.note, 300);
  const now = nowIso();
  db.prepare(
    `INSERT INTO rhythm_checkin (week, status, prep_minutes, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(week) DO UPDATE SET status = excluded.status, prep_minutes = excluded.prep_minutes,
       note = excluded.note, updated_at = excluded.updated_at`,
  ).run(week, status, prepMinutes, note, now, now);
  res.json({ checkin: { week, status, prepMinutes, note } });
});
