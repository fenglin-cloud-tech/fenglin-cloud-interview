import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Button, Callout, Card, Chip, EmptyState, Field, Modal, PageHeader, PageSkeleton } from '../components/ui';
import { useApp } from '../state';
import type { ApplicationRecord, OfferData, OfferScores } from '../types';

/**
 * P4 批次 B：Offer 对比（简化版）。
 *
 * 只读取当前阶段为 offer 的投递，把薪资、城市、成长、团队、稳定性放在一张表里；
 * 权重由用户自己调，加权总分只作并列参考。不做自动推荐，也不做税前税后换算。
 */

const DIMENSIONS: { key: keyof OfferScores; label: string }[] = [
  { key: 'salary', label: '薪资' },
  { key: 'city', label: '城市' },
  { key: 'growth', label: '成长' },
  { key: 'team', label: '团队' },
  { key: 'stability', label: '稳定性' },
];

type Weights = Record<keyof OfferScores, number>;
const DEFAULT_WEIGHTS: Weights = { salary: 30, city: 20, growth: 20, team: 15, stability: 15 };

function emptyOffer(): OfferData {
  return {
    city: '',
    salaryMonthly: null,
    salaryAnnual: null,
    monthsPerYear: null,
    signingBonus: null,
    startDate: '',
    replyBy: '',
    team: '',
    pros: '',
    cons: '',
    scores: { salary: 3, city: 3, growth: 3, team: 3, stability: 3 },
  };
}

function weightedScore(offer: OfferData, weights: Weights): number | null {
  let sum = 0;
  let total = 0;
  for (const d of DIMENSIONS) {
    const score = offer.scores[d.key];
    const weight = weights[d.key];
    if (score == null || !weight) continue;
    sum += score * weight;
    total += weight;
  }
  return total ? Math.round((sum / total) * 10) / 10 : null;
}

function text(v: string | null | undefined): string {
  return v && v.trim() ? v : '未填';
}

function money(v: number | null): string {
  return v == null ? '未填' : String(v);
}

export function Offers() {
  const { toast } = useApp();
  const [apps, setApps] = useState<ApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ApplicationRecord | null>(null);
  const [form, setForm] = useState<OfferData>(emptyOffer());
  const [saving, setSaving] = useState(false);
  const [weights, setWeights] = useState<Weights>(DEFAULT_WEIGHTS);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.applications();
      setApps(r.applications);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Offer 数据加载失败', 'err');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const offers = useMemo(() => apps.filter((a) => a.stage === 'offer'), [apps]);

  const openEdit = (app: ApplicationRecord) => {
    setEditing(app);
    setForm(app.offer ? { ...JSON.parse(JSON.stringify(app.offer)) } : emptyOffer());
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await api.saveApplicationOffer(editing.id, form);
      toast('Offer 信息已保存', 'ok');
      setEditing(null);
      await load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '保存失败', 'err');
    } finally {
      setSaving(false);
    }
  };

  const clearOffer = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await api.saveApplicationOffer(editing.id, null);
      toast('已清除这条 Offer 信息', 'ok');
      setEditing(null);
      await load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '清除失败', 'err');
    } finally {
      setSaving(false);
    }
  };

  const setScore = (key: keyof OfferScores, value: string) => {
    const n = Number(value);
    setForm((prev) => ({
      ...prev,
      scores: { ...prev.scores, [key]: Number.isInteger(n) && n >= 1 && n <= 5 ? n : null },
    }));
  };

  const num = (value: string) =>
    value === '' ? null : Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : null;

  return (
    <div className="page">
      <PageHeader
        eyebrow="求职进度 · Offer 对比"
        title="把到手的 offer，放在一张表里看"
        desc="看板只对当前阶段为 offer 的投递生效；薪资与城市按你填写的原始值展示，不做税前税后换算，也不替你选择。"
      />

      {loading ? (
        <PageSkeleton variant="cards" label="正在读取 Offer 数据" />
      ) : offers.length === 0 ? (
        <Card>
          <EmptyState
            title="还没有 offer 阶段的投递"
            desc="在投递追踪里把某条记录的阶段改为「已发 offer」，它就会出现在这里，可以并排比较。"
            action={
              <Link to="/applications" className="btn btn-ink">
                去投递追踪
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <Card
            title="评分权重"
            subtitle="加权总分只作并列参考；某一维未填分时不参与计算，权重可随时调整"
            extra={<span className="muted small">共 {offers.length} 个 offer</span>}
          >
            <div className="row gap-16 wrap">
              {DIMENSIONS.map((d) => (
                <label key={d.key} className="row gap-8 small">
                  <span>{d.label}</span>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={100}
                    style={{ width: 72 }}
                    aria-label={`${d.label}权重`}
                    value={weights[d.key]}
                    onChange={(e) => setWeights({ ...weights, [d.key]: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </label>
              ))}
            </div>
          </Card>

          <Card title="并排对比" subtitle="每列一个 offer；「未填」表示还没有记录该项">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>维度</th>
                    {offers.map((a) => (
                      <th key={a.id}>
                        <div>{a.company}</div>
                        <div className="muted small">{a.title}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>加权评分</td>
                    {offers.map((a) => {
                      const s = a.offer ? weightedScore(a.offer, weights) : null;
                      return (
                        <td key={a.id}>
                          <Chip tone={s == null ? 'default' : 'green'}>{s == null ? '未评分' : `${s} / 5`}</Chip>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td>城市</td>
                    {offers.map((a) => (
                      <td key={a.id}>{text(a.offer?.city)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>月薪 / 年薪</td>
                    {offers.map((a) => (
                      <td key={a.id}>
                        {a.offer
                          ? `${money(a.offer.salaryMonthly)} / ${money(a.offer.salaryAnnual)}`
                          : '未填'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>几薪 / 签字费</td>
                    {offers.map((a) => (
                      <td key={a.id}>
                        {a.offer ? `${money(a.offer.monthsPerYear)} / ${money(a.offer.signingBonus)}` : '未填'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>入职 / 答复截止</td>
                    {offers.map((a) => (
                      <td key={a.id}>
                        {a.offer ? `${text(a.offer.startDate)} / ${text(a.offer.replyBy)}` : '未填'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>团队</td>
                    {offers.map((a) => (
                      <td key={a.id}>{text(a.offer?.team)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>评分</td>
                    {offers.map((a) => (
                      <td key={a.id}>
                        {a.offer
                          ? DIMENSIONS.map((d) => `${d.label} ${a.offer?.scores[d.key] ?? '—'}`).join(' · ')
                          : '未填'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>优点</td>
                    {offers.map((a) => (
                      <td key={a.id}>{text(a.offer?.pros)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>顾虑</td>
                    {offers.map((a) => (
                      <td key={a.id}>{text(a.offer?.cons)}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>操作</td>
                    {offers.map((a) => (
                      <td key={a.id}>
                        <button className="link-btn" onClick={() => openEdit(a)}>
                          {a.offer ? '编辑' : '填写'}
                        </button>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Callout tone="info">
            Offer 信息只保存在当前实例的数据库里，随 JSON 备份一起导出；页面不生成分享链接。结论请结合城市生活成本、团队与个人规划自行判断。
          </Callout>
        </>
      )}

      <Modal
        open={!!editing}
        title={editing ? `${editing.company} · ${editing.title}` : '填写 Offer'}
        onClose={() => setEditing(null)}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
            {editing?.offer && (
              <Button variant="quiet" onClick={() => void clearOffer()} loading={saving}>
                清除
              </Button>
            )}
            <Button onClick={() => void save()} loading={saving}>
              保存
            </Button>
          </>
        }
      >
        <div className="form-row">
          <Field label="城市">
            <input
              className="input"
              aria-label="城市"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder="例如：杭州"
            />
          </Field>
          <Field label="团队 / 部门">
            <input
              className="input"
              aria-label="团队"
              value={form.team}
              onChange={(e) => setForm({ ...form, team: e.target.value })}
              placeholder="例如：交易中台后端组"
            />
          </Field>
        </div>
        <div className="form-row">
          <Field label="月薪">
            <input
              className="input"
              type="number"
              min={0}
              aria-label="月薪"
              value={form.salaryMonthly ?? ''}
              onChange={(e) => setForm({ ...form, salaryMonthly: num(e.target.value) })}
            />
          </Field>
          <Field label="年薪">
            <input
              className="input"
              type="number"
              min={0}
              aria-label="年薪"
              value={form.salaryAnnual ?? ''}
              onChange={(e) => setForm({ ...form, salaryAnnual: num(e.target.value) })}
            />
          </Field>
        </div>
        <div className="form-row">
          <Field label="几薪">
            <input
              className="input"
              type="number"
              min={0}
              max={24}
              aria-label="几薪"
              value={form.monthsPerYear ?? ''}
              onChange={(e) => setForm({ ...form, monthsPerYear: num(e.target.value) })}
            />
          </Field>
          <Field label="签字费">
            <input
              className="input"
              type="number"
              min={0}
              aria-label="签字费"
              value={form.signingBonus ?? ''}
              onChange={(e) => setForm({ ...form, signingBonus: num(e.target.value) })}
            />
          </Field>
        </div>
        <div className="form-row">
          <Field label="入职时间">
            <input
              className="input"
              type="date"
              aria-label="入职时间"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
          </Field>
          <Field label="答复截止">
            <input
              className="input"
              type="date"
              aria-label="答复截止"
              value={form.replyBy}
              onChange={(e) => setForm({ ...form, replyBy: e.target.value })}
            />
          </Field>
        </div>
        <Field label="评分" hint="每项 1-5 分，用于加权总分；未填分不参与计算">
          <div className="row gap-16 wrap">
            {DIMENSIONS.map((d) => (
              <label key={d.key} className="row gap-8 small">
                <span>{d.label}</span>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={5}
                  style={{ width: 64 }}
                  aria-label={`${d.label}评分`}
                  value={form.scores[d.key] ?? ''}
                  onChange={(e) => setScore(d.key, e.target.value)}
                />
              </label>
            ))}
          </div>
        </Field>
        <Field label="优点">
          <textarea
            className="input"
            rows={3}
            aria-label="优点"
            value={form.pros}
            onChange={(e) => setForm({ ...form, pros: e.target.value })}
            placeholder="例如：团队技术氛围好，能做核心链路"
          />
        </Field>
        <Field label="顾虑">
          <textarea
            className="input"
            rows={3}
            aria-label="顾虑"
            value={form.cons}
            onChange={(e) => setForm({ ...form, cons: e.target.value })}
            placeholder="例如：通勤较远，业务稳定性未知"
          />
        </Field>
      </Modal>
    </div>
  );
}
