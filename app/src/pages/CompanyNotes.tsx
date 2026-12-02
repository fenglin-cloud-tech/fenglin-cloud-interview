import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useApp } from '../state';
import type { CompanyExperience } from '../types';
import { formatDate } from '../lib/format';
import { Button, Callout, Card, Chip, EmptyState, ErrorState, Field, PageHeader, PageSkeleton } from '../components/ui';

/** 公司体验记录：给流程打分并记坑点，同类岗位再出现时在模拟面试页提醒。 */
export function CompanyNotes() {
  const { jobs, toast } = useApp();
  const [params] = useSearchParams();
  const [items, setItems] = useState<CompanyExperience[]>([]);
  const [companies, setCompanies] = useState<{ company: string; count: number; avgScore: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    company: '',
    jobId: '' as string,
    score: 3,
    rounds: 2,
    waitMinutes: 15,
    punctual: true,
    gaveFeedback: false,
    note: '',
  });

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .companyExperiences()
      .then((r) => {
        setItems(r.items);
        setCompanies(r.companies);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  // 从面试报告跳转过来时带入公司与岗位，直接打分。
  useEffect(() => {
    const jobId = params.get('jobId');
    const company = params.get('company');
    const job = jobId ? jobs.find((j) => j.id === Number(jobId)) : null;
    if (jobId || company) {
      setForm((f) => ({
        ...f,
        company: company || job?.company || f.company,
        jobId: jobId || (job ? String(job.id) : f.jobId),
      }));
    }
  }, [params, jobs]);

  const submit = async () => {
    if (!form.company.trim()) return toast('请填写公司名称', 'err');
    setSaving(true);
    try {
      await api.createCompanyExperience({
        company: form.company.trim(),
        jobId: form.jobId ? Number(form.jobId) : null,
        interviewId: params.get('interviewId') ? Number(params.get('interviewId')) : null,
        score: form.score,
        rounds: form.rounds,
        waitMinutes: form.waitMinutes,
        punctual: form.punctual,
        gaveFeedback: form.gaveFeedback,
        note: form.note,
      });
      toast('体验记录已保存', 'ok');
      setForm((f) => ({ ...f, note: '' }));
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '保存失败', 'err');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: CompanyExperience) => {
    if (!window.confirm(`删除「${item.company}」这条体验记录？`)) return;
    try {
      await api.deleteCompanyExperience(item.id);
      toast('已删除', 'ok');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '删除失败', 'err');
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="面试之后 · 公司体验"
        title="公司体验记录"
        desc="面完给流程打个分：几轮、等多久、是否守时、有没有反馈。下次遇到同类岗位会提前提醒你。"
      />

      {loading && <PageSkeleton />}
      {error && !loading && <ErrorState message={error} onRetry={load} />}

      {!loading && !error && (
        <>
          <Card title="记录一次面试体验" subtitle="评分越低、坑点越多，同类岗位出现时的提醒越明显">
            <div className="form-row">
              <Field label="公司" required>
                <input
                  className="input"
                  value={form.company}
                  onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
                  placeholder="例如：示例-云海网络"
                />
              </Field>
              <Field label="岗位">
                <select className="input" value={form.jobId} onChange={(e) => setForm((f) => ({ ...f, jobId: e.target.value }))}>
                  <option value="">不关联</option>
                  {jobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.company} · {job.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="form-row">
              <Field label="体验分" hint="1 分最差，5 分最好">
                <select
                  className="input"
                  value={form.score}
                  onChange={(e) => setForm((f) => ({ ...f, score: Number(e.target.value) }))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} 分
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="流程轮次">
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={10}
                  value={form.rounds}
                  onChange={(e) => setForm((f) => ({ ...f, rounds: Number(e.target.value) }))}
                />
              </Field>
              <Field label="等待时长（分钟）">
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={600}
                  value={form.waitMinutes}
                  onChange={(e) => setForm((f) => ({ ...f, waitMinutes: Number(e.target.value) }))}
                />
              </Field>
            </div>
            <div className="row wrap gap-8">
              <label className="row gap-8 small">
                <input
                  type="checkbox"
                  checked={form.punctual}
                  onChange={(e) => setForm((f) => ({ ...f, punctual: e.target.checked }))}
                />
                面试官守时
              </label>
              <label className="row gap-8 small">
                <input
                  type="checkbox"
                  checked={form.gaveFeedback}
                  onChange={(e) => setForm((f) => ({ ...f, gaveFeedback: e.target.checked }))}
                />
                面完给了反馈
              </label>
            </div>
            <Field label="坑点 / 备注">
              <textarea
                className="input"
                rows={3}
                value={form.note}
                onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                placeholder="例如：二面等了 40 分钟；HR 一直不回复结果"
              />
            </Field>
            <Button variant="primary" loading={saving} onClick={() => void submit()}>
              保存体验
            </Button>
          </Card>

          {companies.length > 0 && (
            <Callout tone={companies.some((c) => c.avgScore <= 2.5) ? 'warn' : 'info'}>
              已记录 {companies.length} 家公司。
              {companies
                .slice(0, 3)
                .map((c) => `${c.company} 平均 ${c.avgScore} 分（${c.count} 次）`)
                .join('；')}
              。体验低的公司再次出现时，模拟面试页会提醒你先看坑点。
            </Callout>
          )}

          <Card title="体验记录" subtitle={`共 ${items.length} 条`}>
            {items.length === 0 ? (
              <EmptyState title="还没有体验记录" desc="面完一场后，在上面的表单里打一次分。" />
            ) : (
              <ul className="experience-note-list">
                {items.map((item) => (
                  <li key={item.id}>
                    <div className="row between wrap gap-8">
                      <strong>
                        {item.company}
                        {item.job_title ? ` · ${item.job_title}` : ''}
                      </strong>
                      <span className="row gap-8">
                        <Chip tone={item.score >= 4 ? 'green' : item.score >= 3 ? 'amber' : 'red'}>{item.score} 分</Chip>
                        <span className="muted small">{formatDate(item.created_at)}</span>
                        <Button size="sm" variant="ghost" onClick={() => void remove(item)}>
                          删除
                        </Button>
                      </span>
                    </div>
                    <div className="muted small">
                      {item.rounds} 轮 · 等待 {item.wait_minutes} 分钟 · {item.punctual ? '守时' : '不守时'} ·{' '}
                      {item.gave_feedback ? '有反馈' : '无反馈'}
                    </div>
                    {item.note && <div className="small">{item.note}</div>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
