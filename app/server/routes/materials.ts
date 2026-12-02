import { Router } from 'express';
import { db, nowIso } from '../db.js';
import { HttpError, idOf, str } from '../util.js';

/**
 * 材料包管理：成绩单、四六级、证书、作品集、证件照等投递材料的齐备度。
 * 状态由「是否齐备 + 有效期」推导，不额外维护状态字段，避免数据不一致。
 */
export const materialsRouter = Router();

interface MaterialRow {
  id: number;
  name: string;
  category: string;
  available: number;
  expires_on: string | null;
  note: string;
  created_at: string;
  updated_at: string;
}

const DEFAULTS: { name: string; category: string; available: number; expiresInDays: number | null; note: string }[] = [
  { name: '成绩单（盖章版）', category: '学业', available: 1, expiresInDays: null, note: '扫描件，投递前确认清晰完整' },
  { name: '四六级成绩单', category: '语言', available: 1, expiresInDays: null, note: '面试可能要求看原件' },
  { name: '专业证书', category: '证书', available: 0, expiresInDays: null, note: '如软考、竞赛、技能证书' },
  { name: '作品集 / 项目材料', category: '作品', available: 0, expiresInDays: null, note: '建议压成一个 10MB 内的 PDF' },
  { name: '证件照', category: '证件', available: 1, expiresInDays: 25, note: '白底一寸，注意有效期与用途' },
];

function withDays(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('sv-SE');
}

function ensureDefaults(): void {
  const row = db.prepare('SELECT COUNT(*) AS n FROM material_item').get() as { n: number };
  if (row.n > 0) return;
  const insert = db.prepare(
    'INSERT INTO material_item (name, category, available, expires_on, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const now = nowIso();
  for (const item of DEFAULTS) {
    insert.run(
      item.name,
      item.category,
      item.available,
      item.expiresInDays == null ? null : withDays(item.expiresInDays),
      item.note,
      now,
      now,
    );
  }
}

function decorate(row: MaterialRow) {
  const today = new Date().toLocaleDateString('sv-SE');
  const daysLeft = row.expires_on
    ? Math.round((Date.parse(`${row.expires_on}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
    : null;
  let status: 'ready' | 'missing' | 'expiring' = 'ready';
  let reason = '';
  if (!row.available) {
    status = 'missing';
    reason = '还没准备';
  } else if (daysLeft != null && daysLeft < 0) {
    status = 'missing';
    reason = '已过期';
  } else if (daysLeft != null && daysLeft <= 30) {
    status = 'expiring';
    reason = `还有 ${daysLeft} 天到期`;
  }
  return { ...row, status, daysLeft, reason };
}

function summary(rows: ReturnType<typeof decorate>[]) {
  return {
    total: rows.length,
    ready: rows.filter((r) => r.status === 'ready').length,
    missing: rows.filter((r) => r.status === 'missing').length,
    expiring: rows.filter((r) => r.status === 'expiring').length,
  };
}

function rows(): ReturnType<typeof decorate>[] {
  ensureDefaults();
  const list = db
    .prepare('SELECT * FROM material_item ORDER BY category ASC, id ASC')
    .all() as MaterialRow[];
  return list.map(decorate);
}

materialsRouter.get('/materials', (_req, res) => {
  const items = rows();
  res.json({ items, summary: summary(items), checkedAt: nowIso() });
});

materialsRouter.post('/materials', (req, res) => {
  const body = req.body ?? {};
  const name = str(body.name, 80).trim();
  if (!name) throw new HttpError(400, '请填写材料名称');
  const now = nowIso();
  const info = db
    .prepare(
      'INSERT INTO material_item (name, category, available, expires_on, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      name,
      str(body.category, 20).trim() || '其他',
      body.available ? 1 : 0,
      /^\d{4}-\d{2}-\d{2}$/.test(String(body.expiresOn || '')) ? String(body.expiresOn) : null,
      str(body.note, 300),
      now,
      now,
    );
  res.status(201).json({ item: decorate(db.prepare('SELECT * FROM material_item WHERE id = ?').get(Number(info.lastInsertRowid)) as MaterialRow) });
});

materialsRouter.put('/materials/:id', (req, res) => {
  const id = idOf(req);
  const existing = db.prepare('SELECT * FROM material_item WHERE id = ?').get(id) as MaterialRow | undefined;
  if (!existing) throw new HttpError(404, '材料不存在');
  const body = req.body ?? {};
  db.prepare(
    'UPDATE material_item SET name = ?, category = ?, available = ?, expires_on = ?, note = ?, updated_at = ? WHERE id = ?',
  ).run(
    body.name !== undefined ? str(body.name, 80).trim() || existing.name : existing.name,
    body.category !== undefined ? str(body.category, 20).trim() || existing.category : existing.category,
    body.available !== undefined ? (body.available ? 1 : 0) : existing.available,
    body.expiresOn !== undefined
      ? /^\d{4}-\d{2}-\d{2}$/.test(String(body.expiresOn || ''))
        ? String(body.expiresOn)
        : null
      : existing.expires_on,
    body.note !== undefined ? str(body.note, 300) : existing.note,
    nowIso(),
    id,
  );
  res.json({ item: decorate(db.prepare('SELECT * FROM material_item WHERE id = ?').get(id) as MaterialRow) });
});

materialsRouter.delete('/materials/:id', (req, res) => {
  db.prepare('DELETE FROM material_item WHERE id = ?').run(idOf(req));
  res.json({ ok: true });
});

/** 投递前一键检查：返回缺什么、什么快过期，以及一句行动建议。 */
materialsRouter.post('/materials/check', (_req, res) => {
  const items = rows();
  const missing = items.filter((item) => item.status === 'missing');
  const expiring = items.filter((item) => item.status === 'expiring');
  const ready = missing.length === 0;
  const advice = ready
    ? expiring.length
      ? `材料齐备，但有 ${expiring.length} 项快过期，投递前记得更新。`
      : '材料齐备，可以放心投递。'
    : `还缺 ${missing.length} 项：${missing.map((item) => item.name).join('、')}。先补齐再投，避免卡在资格审查。`;
  res.json({ ready, missing, expiring, summary: summary(items), advice });
});
