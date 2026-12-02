import { Router } from 'express';
import { db, nowIso } from '../db.js';
import { HttpError, ah, str } from '../util.js';
import { buildIcs, type IcsEvent } from '../ics.js';

/**
 * 投递追踪：只记录“实际投出去的申请”，与目标岗位（JD 沉淀）区分开。
 * 关联面试/复盘使用独立 application_link 表，不给既有表加列，避免迁移。
 */
export const applicationsRouter = Router();

const STAGES = ['applied', 'written', 'interview1', 'interview2', 'hr', 'offer', 'rejected', 'withdrawn'] as const;
type Stage = (typeof STAGES)[number];

/** P4 批次 B：投递渠道。旧记录为 ''，统计时单独归为「未填」。 */
const CHANNELS = ['官网', '内推', '招聘平台', '校招宣讲', '其他'] as const;
type Channel = (typeof CHANNELS)[number];

interface ApplicationRow {
  id: number;
  company: string;
  title: string;
  job_id: number | null;
  resume_id: number | null;
  applied_on: string;
  stage: Stage;
  channel: string;
  note: string;
  next_action_at: string | null;
  next_action_note: string;
  offer_json: string | null;
  created_at: string;
  updated_at: string;
  job_title?: string | null;
  resume_title?: string | null;
}

/** Offer 对比：字段全部由用户填写，服务端只做宽松校验与存储，不做税后换算与推荐。 */
interface OfferScores {
  salary: number | null;
  city: number | null;
  growth: number | null;
  team: number | null;
  stability: number | null;
}
interface OfferData {
  city: string;
  salaryMonthly: number | null;
  salaryAnnual: number | null;
  monthsPerYear: number | null;
  signingBonus: number | null;
  startDate: string;
  replyBy: string;
  team: string;
  pros: string;
  cons: string;
  scores: OfferScores;
}

function stageOf(v: unknown): Stage {
  if (typeof v !== 'string' || !STAGES.includes(v as Stage)) {
    throw new HttpError(400, '投递阶段不合法');
  }
  return v as Stage;
}

function dateOf(v: unknown): string {
  const s = str(v, 10).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, '投递日期格式应为 YYYY-MM-DD');
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new HttpError(400, '投递日期不是有效日期');
  }
  return s;
}

function parseBody(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const company = str(b.company, 120).trim();
  const title = str(b.title, 160).trim();
  if (!company) throw new HttpError(400, '请填写公司名称');
  if (!title) throw new HttpError(400, '请填写岗位名称');
  const appliedOn = dateOf(b.appliedOn);
  const stage = stageOf(b.stage);
  const note = str(b.note, 5000);
  const nextActionAt = b.nextActionAt ? dateOf(b.nextActionAt) : null;
  const nextActionNote = str(b.nextActionNote, 500);
  let jobId: number | null = null;
  if (b.jobId !== null && b.jobId !== undefined && b.jobId !== '') {
    jobId = Number(b.jobId);
    if (!Number.isInteger(jobId) || jobId < 1) throw new HttpError(400, '目标岗位不合法');
    if (!db.prepare('SELECT id FROM job WHERE id = ?').get(jobId)) throw new HttpError(404, '目标岗位不存在');
  }
  let resumeId: number | null = null;
  if (b.resumeId !== null && b.resumeId !== undefined && b.resumeId !== '') {
    resumeId = Number(b.resumeId);
    if (!Number.isInteger(resumeId) || resumeId < 1) throw new HttpError(400, '简历版本不合法');
    if (!db.prepare('SELECT id FROM resume WHERE id = ?').get(resumeId)) throw new HttpError(404, '简历版本不存在');
  }
  // 渠道由表单必选；老接口调用未传时归为「其他」。
  // 旧记录编辑时允许保留 ''（未填），不做猜测性回填。
  const channel =
    b.channel === undefined || b.channel === null ? '其他' : String(b.channel);
  if (channel !== '' && !(CHANNELS as readonly string[]).includes(channel)) {
    throw new HttpError(400, '投递渠道不合法');
  }
  return { company, title, appliedOn, stage, note, nextActionAt, nextActionNote, jobId, resumeId, channel };
}

function parseOffer(raw: string | null): OfferData | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as OfferData;
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function numberOrNull(v: unknown, label: string, max: number): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new HttpError(400, `${label}不合法`);
  return Math.round(n);
}

function scoreOrNull(v: unknown, label: string): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new HttpError(400, `${label}应为 1-5 分`);
  return n;
}

function normalizeOffer(raw: unknown): OfferData {
  const b = (raw ?? {}) as Record<string, unknown>;
  const scores = (b.scores ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => str(v, max).trim();
  const dateField = (v: unknown, label: string) => {
    const s = str(v, 10).trim();
    if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, `${label}格式应为 YYYY-MM-DD`);
    return s;
  };
  return {
    city: text(b.city, 60),
    salaryMonthly: numberOrNull(b.salaryMonthly, '月薪', 1_000_000),
    salaryAnnual: numberOrNull(b.salaryAnnual, '年薪', 10_000_000),
    monthsPerYear: numberOrNull(b.monthsPerYear, '薪资月数', 24),
    signingBonus: numberOrNull(b.signingBonus, '签字费', 10_000_000),
    startDate: dateField(b.startDate, '入职时间'),
    replyBy: dateField(b.replyBy, '答复截止'),
    team: text(b.team, 120),
    pros: text(b.pros, 2000),
    cons: text(b.cons, 2000),
    scores: {
      salary: scoreOrNull(scores.salary, '薪资评分'),
      city: scoreOrNull(scores.city, '城市评分'),
      growth: scoreOrNull(scores.growth, '成长评分'),
      team: scoreOrNull(scores.team, '团队评分'),
      stability: scoreOrNull(scores.stability, '稳定性评分'),
    },
  };
}

function appById(id: number): ApplicationRow & { job_title: string | null; resume_title: string | null } {
  const row = db
    .prepare(
      `SELECT a.*, j.title AS job_title, r.title AS resume_title FROM application a
       LEFT JOIN job j ON j.id = a.job_id
       LEFT JOIN resume r ON r.id = a.resume_id
       WHERE a.id = ?`,
    )
    .get(id) as (ApplicationRow & { job_title: string | null; resume_title: string | null }) | undefined;
  if (!row) throw new HttpError(404, '投递记录不存在');
  return row;
}

function linkRows(appId: number) {
  return db
    .prepare('SELECT kind, ref_id FROM application_link WHERE application_id = ? ORDER BY created_at DESC')
    .all(appId) as { kind: 'interview' | 'review'; ref_id: number }[];
}

function detailOf(app: ApplicationRow & { job_title?: string | null; resume_title?: string | null }) {
  const links = linkRows(app.id);
  const interviewIds = links.filter((l) => l.kind === 'interview').map((l) => l.ref_id);
  const reviewIds = links.filter((l) => l.kind === 'review').map((l) => l.ref_id);
  const interviews = interviewIds.length
    ? (db
        .prepare(
          `SELECT id, started_at, ended_at, overall_score, mode, status FROM interview
           WHERE id IN (${interviewIds.map(() => '?').join(',')}) ORDER BY started_at DESC`,
        )
        .all(...interviewIds) as {
        id: number;
        started_at: string;
        ended_at: string | null;
        overall_score: number | null;
        mode: string;
        status: string;
      }[])
    : [];
  const reviews = reviewIds.length
    ? (db
        .prepare(
          `SELECT id, question, rating, created_at FROM review
           WHERE id IN (${reviewIds.map(() => '?').join(',')}) ORDER BY created_at DESC`,
        )
        .all(...reviewIds) as { id: number; question: string; rating: number; created_at: string }[])
    : [];
  const stageLog = (
    db
      .prepare(
        `SELECT id, application_id, from_stage, to_stage, note, changed_at
         FROM application_stage_log WHERE application_id = ? ORDER BY changed_at ASC, id ASC`,
      )
      .all(app.id) as {
      id: number;
      application_id: number;
      from_stage: Stage | null;
      to_stage: Stage;
      note: string;
      changed_at: string;
    }[]
  ).map((l) => ({
    id: l.id,
    applicationId: l.application_id,
    fromStage: l.from_stage,
    toStage: l.to_stage,
    note: l.note,
    changedAt: l.changed_at,
  }));
  return {
    id: app.id,
    company: app.company,
    title: app.title,
    jobId: app.job_id,
    jobTitle: app.job_title || null,
    resumeId: app.resume_id,
    resumeTitle: app.resume_title || null,
    appliedOn: app.applied_on,
    stage: app.stage,
    channel: app.channel || '',
    offer: parseOffer(app.offer_json),
    note: app.note,
    nextActionAt: app.next_action_at || null,
    nextActionNote: app.next_action_note || '',
    createdAt: app.created_at,
    updatedAt: app.updated_at,
    stageLog,
    links: { interviews, reviews },
  };
}

applicationsRouter.get(
  '/applications',
  ah(async (_req, res) => {
    const rows = db
      .prepare(
        `SELECT a.*, j.title AS job_title, r.title AS resume_title FROM application a
         LEFT JOIN job j ON j.id = a.job_id
         LEFT JOIN resume r ON r.id = a.resume_id
         ORDER BY a.applied_on DESC, a.id DESC`,
      )
      .all() as (ApplicationRow & { job_title: string | null; resume_title: string | null })[];
    res.json({ applications: rows.map(detailOf) });
  }),
);

applicationsRouter.get('/applications/calendar', (req, res) => {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const now = new Date();
  const defFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const defTo = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
  const from = String(req.query.from || defFrom);
  const to = String(req.query.to || defTo);
  if (!dateRe.test(from) || !dateRe.test(to) || from > to) {
    throw new HttpError(400, '日期范围不正确，格式应为 YYYY-MM-DD');
  }

  type Event = {
    date: string;
    type: 'applied' | 'followup' | 'deadline' | 'stage';
    applicationId?: number;
    jobId?: number;
    company?: string;
    title?: string;
    stage?: Stage;
    fromStage?: Stage | null;
    toStage?: Stage;
    note?: string;
  };
  const events: Event[] = [];

  const applied = db
    .prepare('SELECT id, company, title, stage, applied_on FROM application WHERE applied_on BETWEEN ? AND ?')
    .all(from, to) as { id: number; company: string; title: string; stage: Stage; applied_on: string }[];
  for (const a of applied) {
    events.push({
      date: a.applied_on,
      type: 'applied',
      applicationId: a.id,
      company: a.company,
      title: a.title,
      stage: a.stage,
    });
  }

  const followups = db
    .prepare(
      `SELECT id, company, title, stage, next_action_at, next_action_note FROM application
       WHERE next_action_at IS NOT NULL AND next_action_at BETWEEN ? AND ?
         AND stage NOT IN ('offer', 'rejected', 'withdrawn')`,
    )
    .all(from, to) as {
    id: number;
    company: string;
    title: string;
    stage: Stage;
    next_action_at: string;
    next_action_note: string;
  }[];
  for (const a of followups) {
    events.push({
      date: a.next_action_at,
      type: 'followup',
      applicationId: a.id,
      company: a.company,
      title: a.title,
      stage: a.stage,
      note: a.next_action_note,
    });
  }

  const deadlines = db
    .prepare(
      `SELECT j.id, j.title, j.company, j.deadline, MIN(a.id) AS application_id
       FROM job j JOIN application a ON a.job_id = j.id
       WHERE j.deadline IS NOT NULL AND j.deadline BETWEEN ? AND ?
       GROUP BY j.id, j.title, j.company, j.deadline`,
    )
    .all(from, to) as {
    id: number;
    title: string;
    company: string;
    deadline: string;
    application_id: number;
  }[];
  for (const j of deadlines) {
    events.push({
      date: j.deadline,
      type: 'deadline',
      jobId: j.id,
      applicationId: j.application_id,
      company: j.company,
      title: j.title,
    });
  }

  const logs = db
    .prepare(
      `SELECT l.application_id, l.from_stage, l.to_stage, l.note, l.changed_at,
              a.company, a.title
       FROM application_stage_log l JOIN application a ON a.id = l.application_id
       WHERE substr(l.changed_at, 1, 10) BETWEEN ? AND ?`,
    )
    .all(from, to) as {
    application_id: number;
    from_stage: Stage | null;
    to_stage: Stage;
    note: string;
    changed_at: string;
    company: string;
    title: string;
  }[];
  for (const l of logs) {
    events.push({
      date: l.changed_at.slice(0, 10),
      type: 'stage',
      applicationId: l.application_id,
      company: l.company,
      title: l.title,
      fromStage: l.from_stage,
      toStage: l.to_stage,
      note: l.note,
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
  res.json({ from, to, events });
});

/**
 * 求职日历导出：把投递截止、笔试/面试节点、跟进提醒导成手机可导入的 .ics。
 * 只读聚合，不改数据；默认导出「近 30 天到未来 1 年」，可用 from/to 收窄。
 */
applicationsRouter.get('/applications/calendar.ics', (req, res) => {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const fmtDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = new Date();
  const defaultFrom = new Date(now);
  defaultFrom.setDate(defaultFrom.getDate() - 30);
  const defaultTo = new Date(now);
  defaultTo.setDate(defaultTo.getDate() + 365);
  const from = String(req.query.from || fmtDate(defaultFrom));
  const to = String(req.query.to || fmtDate(defaultTo));
  if (!dateRe.test(from) || !dateRe.test(to) || from > to) {
    throw new HttpError(400, '日期范围不正确，格式应为 YYYY-MM-DD');
  }

  const events: IcsEvent[] = [];

  const deadlines = db
    .prepare(
      "SELECT id, title, company, deadline FROM job WHERE deadline IS NOT NULL AND deadline BETWEEN ? AND ? AND status != 'closed'",
    )
    .all(from, to) as { id: number; title: string; company: string; deadline: string }[];
  for (const j of deadlines) {
    events.push({
      uid: `deadline-job-${j.id}@fenglin.local`,
      start: j.deadline,
      end: j.deadline,
      allDay: true,
      summary: `投递截止：${j.company ? `${j.company} · ` : ''}${j.title}`,
      description: '目标岗位投递截止日。',
    });
  }

  const followups = db
    .prepare(
      `SELECT id, company, title, next_action_at, next_action_note FROM application
       WHERE next_action_at IS NOT NULL AND next_action_at BETWEEN ? AND ?
         AND stage NOT IN ('offer', 'rejected', 'withdrawn')`,
    )
    .all(from, to) as {
    id: number;
    company: string;
    title: string;
    next_action_at: string;
    next_action_note: string;
  }[];
  for (const a of followups) {
    events.push({
      uid: `followup-app-${a.id}@fenglin.local`,
      start: a.next_action_at,
      end: a.next_action_at,
      allDay: true,
      summary: `跟进提醒：${a.company} · ${a.title}`,
      description: a.next_action_note || '投递跟进提醒。',
    });
  }

  const stageLabels: Record<string, string> = {
    written: '笔试',
    interview1: '一面',
    interview2: '二面',
    hr: 'HR 面',
  };
  const stageLogs = db
    .prepare(
      `SELECT l.id, l.to_stage, l.note, l.changed_at, a.company, a.title
       FROM application_stage_log l
       JOIN application a ON a.id = l.application_id
       WHERE l.to_stage IN ('written', 'interview1', 'interview2', 'hr')
         AND substr(l.changed_at, 1, 10) BETWEEN ? AND ?`,
    )
    .all(from, to) as {
    id: number;
    to_stage: string;
    note: string;
    changed_at: string;
    company: string;
    title: string;
  }[];
  for (const log of stageLogs) {
    const label = stageLabels[log.to_stage] || '面试';
    const timed = /T\d{2}:\d{2}/.test(log.changed_at);
    events.push({
      uid: `stage-log-${log.id}@fenglin.local`,
      start: timed ? log.changed_at : log.changed_at.slice(0, 10),
      end: null,
      allDay: !timed,
      summary: `${label}：${log.company} · ${log.title}`,
      description: log.note || `${label}阶段记录。`,
    });
  }

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="job-calendar_${from}_${to}.ics"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buildIcs(events, '枫林求职日历'));
});

/* ── P4 批次 B：投递转化分析（只读聚合，不改写任何数据） ─────── */

const REPLY_STAGES: Stage[] = ['written', 'interview1', 'interview2', 'hr', 'offer', 'rejected'];
const INTERVIEW_STAGES: Stage[] = ['interview1', 'interview2', 'hr', 'offer'];

/** 岗位类型按标题关键词归类，不做模型分类；无法判定归「其他」。 */
const JOB_TYPES: { key: string; re: RegExp }[] = [
  { key: '算法', re: /算法|机器学习|深度学习|NLP|CV|推荐|搜索策略/i },
  { key: '前端', re: /前端|React|Vue|Web|H5|客户端|Android|iOS|小程序/i },
  { key: '数据', re: /数据|数仓|BI|SQL|ETL/i },
  { key: '后端', re: /后端|服务端|Java|Go|C\+\+|Python|Node|后台/i },
  { key: '测试', re: /测试|QA/i },
  { key: '产品', re: /产品/ },
  { key: '运营', re: /运营/ },
];

function jobTypeOf(title: string): string {
  for (const t of JOB_TYPES) if (t.re.test(title)) return t.key;
  return '其他';
}

function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(value * 10) / 10;
}

function daysFrom(appliedOn: string, changedAt: string): number | null {
  const a = Date.parse(`${appliedOn}T00:00:00Z`);
  const b = Date.parse(`${changedAt.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

interface Agg {
  total: number;
  replied: number;
  interviewed: number;
  offered: number;
  firstReplyDays: number[];
}

function emptyAgg(): Agg {
  return { total: 0, replied: 0, interviewed: 0, offered: 0, firstReplyDays: [] };
}

function addTo(agg: Agg, item: { replied: boolean; interviewed: boolean; offered: boolean; firstReply: number | null }) {
  agg.total += 1;
  if (item.replied) agg.replied += 1;
  if (item.interviewed) agg.interviewed += 1;
  if (item.offered) agg.offered += 1;
  if (item.firstReply !== null) agg.firstReplyDays.push(item.firstReply);
}

function aggOut(agg: Agg) {
  return {
    total: agg.total,
    replied: agg.replied,
    interviewed: agg.interviewed,
    offered: agg.offered,
    firstReplyMedianDays: median(agg.firstReplyDays),
  };
}

applicationsRouter.get('/applications/analytics', (req, res) => {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const from = req.query.from ? String(req.query.from) : '';
  const to = req.query.to ? String(req.query.to) : '';
  if ((from && !dateRe.test(from)) || (to && !dateRe.test(to))) {
    throw new HttpError(400, '日期范围格式应为 YYYY-MM-DD');
  }
  if (from && to && from > to) throw new HttpError(400, '日期范围不正确');

  const where: string[] = [];
  const params: string[] = [];
  if (from) {
    where.push('a.applied_on >= ?');
    params.push(from);
  }
  if (to) {
    where.push('a.applied_on <= ?');
    params.push(to);
  }
  const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.applied_on, a.stage, a.resume_id, a.channel, r.title AS resume_title
       FROM application a LEFT JOIN resume r ON r.id = a.resume_id
       ${cond} ORDER BY a.applied_on ASC, a.id ASC`,
    )
    .all(...params) as {
    id: number;
    title: string;
    applied_on: string;
    stage: Stage;
    resume_id: number | null;
    channel: string;
    resume_title: string | null;
  }[];

  const ids = new Set(rows.map((r) => r.id));
  const logs = (
    db
      .prepare(
        'SELECT application_id, to_stage, changed_at FROM application_stage_log ORDER BY application_id, changed_at ASC, id ASC',
      )
      .all() as { application_id: number; to_stage: Stage; changed_at: string }[]
  ).filter((l) => ids.has(l.application_id));
  const logsOf = new Map<number, { to_stage: Stage; changed_at: string }[]>();
  for (const l of logs) {
    const list = logsOf.get(l.application_id) || [];
    list.push(l);
    logsOf.set(l.application_id, list);
  }

  const overall = emptyAgg();
  const byChannel = new Map<string, Agg>();
  const byJobType = new Map<string, Agg>();
  const byMonth = new Map<string, Agg>();
  const byResume = new Map<string, Agg & { resumeId: number | null; resumeTitle: string | null }>();
  let excludedWithdrawn = 0;
  let linked = 0;
  let unreplied = 0;

  for (const row of rows) {
    // 分母排除「自己放弃」；这些记录不参与任何分组，单独给出计数。
    if (row.stage === 'withdrawn') {
      excludedWithdrawn += 1;
      continue;
    }
    const own = logsOf.get(row.id) || [];
    const reached = (stages: Stage[]) =>
      stages.includes(row.stage) || own.some((l) => stages.includes(l.to_stage));
    const replied = reached(REPLY_STAGES);
    const interviewed = reached(INTERVIEW_STAGES);
    const offered = reached(['offer']);
    const firstLog = own.find((l) => l.to_stage !== 'applied' && l.to_stage !== 'withdrawn');
    const item = {
      replied,
      interviewed,
      offered,
      firstReply: firstLog ? daysFrom(row.applied_on, firstLog.changed_at) : null,
    };
    if (!replied && row.stage === 'applied') unreplied += 1;
    if (row.resume_id) linked += 1;

    addTo(overall, item);
    const channelKey = row.channel || '未填';
    if (!byChannel.has(channelKey)) byChannel.set(channelKey, emptyAgg());
    addTo(byChannel.get(channelKey)!, item);
    const typeKey = jobTypeOf(row.title);
    if (!byJobType.has(typeKey)) byJobType.set(typeKey, emptyAgg());
    addTo(byJobType.get(typeKey)!, item);
    const monthKey = row.applied_on.slice(0, 7);
    if (!byMonth.has(monthKey)) byMonth.set(monthKey, emptyAgg());
    addTo(byMonth.get(monthKey)!, item);
    const resumeKey = row.resume_id ? String(row.resume_id) : 'none';
    if (!byResume.has(resumeKey)) {
      byResume.set(resumeKey, { ...emptyAgg(), resumeId: row.resume_id, resumeTitle: row.resume_title });
    }
    addTo(byResume.get(resumeKey)!, item);
  }

  res.json({
    from: from || null,
    to: to || null,
    total: overall.total,
    excludedWithdrawn,
    funnel: {
      replied: overall.replied,
      interviewed: overall.interviewed,
      offered: overall.offered,
      unreplied,
    },
    firstReplyMedianDays: median(overall.firstReplyDays),
    byChannel: [...byChannel.entries()].map(([key, agg]) => ({ key, ...aggOut(agg) })),
    byJobType: [...byJobType.entries()].map(([key, agg]) => ({ key, ...aggOut(agg) })),
    byMonth: [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, agg]) => ({ key, ...aggOut(agg) })),
    byResume: [...byResume.values()].map((agg) => ({
      resumeId: agg.resumeId,
      resumeTitle: agg.resumeTitle,
      ...aggOut(agg),
    })),
    coverage: { linked, total: overall.total },
    jobTypes: JOB_TYPES.map((t) => t.key),
  });
});

/** 投递停滞预警：按投递天数、当前阶段、是否有回复排序，列出今天该跟进的清单。 */
const STAGE_WEIGHT: Record<Stage, number> = {
  applied: 0,
  written: 1,
  interview1: 2,
  interview2: 3,
  hr: 4,
  offer: 5,
  rejected: 5,
  withdrawn: 5,
};
const REPLY_STAGE_SET = new Set<string>(REPLY_STAGES);

function localDay(date: Date): string {
  return date.toLocaleDateString('sv-SE');
}

function dayDiff(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

applicationsRouter.get('/applications/stagnation', (_req, res) => {
  const today = localDay(new Date());
  const rows = db
    .prepare(
      `SELECT id, company, title, applied_on, stage, next_action_at, next_action_note, updated_at
       FROM application
       WHERE stage NOT IN ('offer', 'rejected', 'withdrawn')
       ORDER BY applied_on ASC, id ASC`,
    )
    .all() as {
    id: number;
    company: string;
    title: string;
    applied_on: string;
    stage: Stage;
    next_action_at: string | null;
    next_action_note: string;
    updated_at: string;
  }[];
  const logs = db
    .prepare('SELECT application_id, to_stage, changed_at FROM application_stage_log ORDER BY changed_at ASC, id ASC')
    .all() as { application_id: number; to_stage: Stage; changed_at: string }[];
  const logsOf = new Map<number, { to_stage: Stage; changed_at: string }[]>();
  for (const log of logs) {
    const list = logsOf.get(log.application_id) || [];
    list.push({ to_stage: log.to_stage, changed_at: log.changed_at });
    logsOf.set(log.application_id, list);
  }

  const items = rows.map((row) => {
    const own = logsOf.get(row.id) || [];
    const replied = row.stage !== 'applied' || own.some((l) => REPLY_STAGE_SET.has(l.to_stage));
    const daysSinceApplied = dayDiff(row.applied_on, today);
    const lastChangeAt = own.length ? own[own.length - 1].changed_at : row.updated_at || row.applied_on;
    const daysSinceChange = dayDiff(lastChangeAt, today);
    let reason: string | null = null;
    if (row.next_action_at && row.next_action_at <= today) {
      reason = '跟进日期已到';
    } else if (!replied && daysSinceApplied >= 7) {
      reason = `投递 ${daysSinceApplied} 天未回复`;
    } else if (replied && daysSinceChange >= 14) {
      reason = `${daysSinceChange} 天没有阶段推进`;
    }
    return {
      id: row.id,
      company: row.company,
      title: row.title,
      stage: row.stage,
      appliedOn: row.applied_on,
      daysSinceApplied,
      lastChangeAt,
      daysSinceChange,
      replied,
      reason,
      nextActionAt: row.next_action_at || null,
      nextActionNote: row.next_action_note || '',
    };
  });

  items.sort(
    (a, b) =>
      Number(!!b.reason) - Number(!!a.reason) ||
      b.daysSinceApplied - a.daysSinceApplied ||
      Number(a.replied) - Number(b.replied) ||
      STAGE_WEIGHT[b.stage] - STAGE_WEIGHT[a.stage],
  );
  const todayItems = items.filter((item) => !!item.reason);
  res.json({
    today,
    active: items.length,
    needFollowUp: todayItems.length,
    noReply: items.filter((item) => !item.replied).length,
    todayItems,
    items,
  });
});

applicationsRouter.get(
  '/applications/:id',
  ah(async (req, res) => {
    const id = Number(req.params.id);
    const app = appById(id);
    const linked = new Map<string, number>();
    for (const l of db.prepare('SELECT kind, ref_id, application_id FROM application_link').all() as {
      kind: string;
      ref_id: number;
      application_id: number;
    }[]) {
      linked.set(`${l.kind}:${l.ref_id}`, l.application_id);
    }
    const interviews = db
      .prepare(
        `SELECT i.id, i.started_at, i.ended_at, i.overall_score, i.mode, i.status, i.job_id
         FROM interview i ORDER BY i.started_at DESC LIMIT 100`,
      )
      .all() as {
      id: number;
      started_at: string;
      ended_at: string | null;
      overall_score: number | null;
      mode: string;
      status: string;
      job_id: number | null;
    }[];
    const reviews = db
      .prepare('SELECT id, question, rating, created_at, job_id FROM review ORDER BY created_at DESC LIMIT 100')
      .all() as { id: number; question: string; rating: number; created_at: string; job_id: number | null }[];
    res.json({
      application: detailOf(app),
      options: {
        interviews: interviews.map((i) => ({ ...i, linkedApplicationId: linked.get(`interview:${i.id}`) ?? null })),
        reviews: reviews.map((r) => ({ ...r, linkedApplicationId: linked.get(`review:${r.id}`) ?? null })),
      },
    });
  }),
);

applicationsRouter.post(
  '/applications',
  ah(async (req, res) => {
    const p = parseBody(req.body);
    const now = nowIso();
    const r = db
      .prepare(
        `INSERT INTO application (company, title, job_id, resume_id, applied_on, stage, channel, note, next_action_at, next_action_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        p.company,
        p.title,
        p.jobId,
        p.resumeId,
        p.appliedOn,
        p.stage,
        p.channel,
        p.note,
        p.nextActionAt,
        p.nextActionNote,
        now,
        now,
      );
    db.prepare(
      'INSERT INTO application_stage_log (application_id, from_stage, to_stage, note, changed_at) VALUES (?, NULL, ?, ?, ?)',
    ).run(r.lastInsertRowid, p.stage, '创建投递', now);
    res.json({ application: detailOf(appById(r.lastInsertRowid)) });
  }),
);

applicationsRouter.put(
  '/applications/:id',
  ah(async (req, res) => {
    const id = Number(req.params.id);
    const before = appById(id);
    const p = parseBody(req.body);
    const now = nowIso();
    db.prepare(
      `UPDATE application SET company = ?, title = ?, job_id = ?, resume_id = ?, applied_on = ?, stage = ?, channel = ?, note = ?,
       next_action_at = ?, next_action_note = ?, updated_at = ? WHERE id = ?`,
    ).run(
      p.company,
      p.title,
      p.jobId,
      p.resumeId,
      p.appliedOn,
      p.stage,
      p.channel,
      p.note,
      p.nextActionAt,
      p.nextActionNote,
      now,
      id,
    );
    // 只有阶段真正变化才追加历史，避免每次编辑都写一条噪音。
    if (before.stage !== p.stage) {
      db.prepare(
        'INSERT INTO application_stage_log (application_id, from_stage, to_stage, note, changed_at) VALUES (?, ?, ?, ?, ?)',
      ).run(id, before.stage, p.stage, '', now);
    }
    res.json({ application: detailOf(appById(id)) });
  }),
);

/* P4 批次 B：Offer 信息保存/清除。只存用户填写的原始值，不做任何换算或推荐。 */
applicationsRouter.put(
  '/applications/:id/offer',
  ah(async (req, res) => {
    const id = Number(req.params.id);
    appById(id);
    const raw = req.body?.offer;
    const offer = raw === null || raw === undefined ? null : normalizeOffer(raw);
    db.prepare('UPDATE application SET offer_json = ?, updated_at = ? WHERE id = ?').run(
      offer ? JSON.stringify(offer) : null,
      nowIso(),
      id,
    );
    res.json({ application: detailOf(appById(id)) });
  }),
);

applicationsRouter.delete(
  '/applications/:id',
  ah(async (req, res) => {
    const id = Number(req.params.id);
    appById(id);
    db.prepare('DELETE FROM application_stage_log WHERE application_id = ?').run(id);
    db.prepare('DELETE FROM application_link WHERE application_id = ?').run(id);
    db.prepare('DELETE FROM application WHERE id = ?').run(id);
    res.json({ ok: true });
  }),
);

applicationsRouter.post(
  '/applications/:id/links',
  ah(async (req, res) => {
    const id = Number(req.params.id);
    appById(id);
    const kind = req.body?.kind;
    const refId = Number(req.body?.refId);
    if ((kind !== 'interview' && kind !== 'review') || !Number.isInteger(refId) || refId < 1) {
      throw new HttpError(400, '关联对象不合法');
    }
    const table = kind === 'interview' ? 'interview' : 'review';
    if (!db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(refId)) {
      throw new HttpError(404, '要关联的记录不存在');
    }
    const existing = db
      .prepare('SELECT application_id FROM application_link WHERE kind = ? AND ref_id = ?')
      .get(kind, refId) as { application_id: number } | undefined;
    if (existing && existing.application_id !== id) {
      throw new HttpError(409, '这条记录已经关联到其他投递，请先解除原关联');
    }
    db.prepare(
      'INSERT OR IGNORE INTO application_link (application_id, kind, ref_id, created_at) VALUES (?, ?, ?, ?)',
    ).run(id, kind, refId, nowIso());
    res.json({ application: detailOf(appById(id)) });
  }),
);

applicationsRouter.delete(
  '/applications/:id/links/:kind/:refId',
  ah(async (req, res) => {
    const id = Number(req.params.id);
    appById(id);
    const kind = req.params.kind;
    const refId = Number(req.params.refId);
    if (kind !== 'interview' && kind !== 'review') throw new HttpError(400, '关联类型不合法');
    db.prepare('DELETE FROM application_link WHERE application_id = ? AND kind = ? AND ref_id = ?').run(id, kind, refId);
    res.json({ application: detailOf(appById(id)) });
  }),
);
