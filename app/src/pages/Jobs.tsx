import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useApp } from '../state';
import type { BatchImportResult, Job } from '../types';
import { formatDateTime } from '../lib/format';
import { openPrintView } from '../lib/download';
import {
  Button,
  BusyProgress,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  PageSkeleton,
} from '../components/ui';

const PRIORITY_LABEL: Record<number, string> = { 0: '普通', 1: '高优先', 2: '紧急' };
const STATUS_LABEL: Record<string, string> = { open: '开放中', paused: '已暂停', closed: '已关闭' };

export function Jobs() {
  const navigate = useNavigate();
  const { jobs, refreshJobs, setActiveJob, activeJob, resumes, activeResume, toast } = useApp();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Job | null>(null);
  const [confirming, setConfirming] = useState<Job | null>(null);
  const [form, setForm] = useState({
    title: '',
    company: '',
    jd: '',
    location: '',
    salaryRange: '',
    deadline: '',
    priority: 0,
    sourceUrl: '',
    status: 'open',
  });
  const [saving, setSaving] = useState(false);
  const [jdUrl, setJdUrl] = useState('');
  const [jdFetching, setJdFetching] = useState(false);
  const [jdMsg, setJdMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [jdUndo, setJdUndo] = useState<string | null>(null);

  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchResumeId, setBatchResumeId] = useState<number | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchStart, setBatchStart] = useState(0);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<BatchImportResult | null>(null);
  const [batchDetected, setBatchDetected] = useState<number | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    refreshJobs()
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const openCreate = () => {
    setForm({
      title: '',
      company: '',
      jd: '',
      location: '',
      salaryRange: '',
      deadline: '',
      priority: 0,
      sourceUrl: '',
      status: 'open',
    });
    setEditing(null);
    setJdUrl('');
    setJdMsg(null);
    setJdUndo(null);
    setOpen(true);
  };
  const openEdit = (j: Job) => {
    setForm({
      title: j.title,
      company: j.company,
      jd: j.jd,
      location: j.location || '',
      salaryRange: j.salary_range || '',
      deadline: j.deadline || '',
      priority: j.priority ?? 0,
      sourceUrl: j.source_url || '',
      status: j.status || 'open',
    });
    setEditing(j);
    setJdUrl('');
    setJdMsg(null);
    setJdUndo(null);
    setOpen(true);
  };

  const fetchJd = async () => {
    const raw = jdUrl.trim();
    if (!raw) return toast('请先粘贴招聘页面链接', 'err');
    setJdFetching(true);
    setJdMsg(null);
    const prev = form.jd;
    try {
      const r = await api.fetchJd(raw);
      if (!r.ok) {
        setJdMsg({ tone: 'err', text: r.message });
        return;
      }
      setForm((f) => ({ ...f, jd: r.jd }));
      setJdUndo(prev.trim() ? prev : null);
      const label = r.title ? `《${r.title.slice(0, 36)}》` : '';
      setJdMsg({
        tone: 'ok',
        text: `已抓取${label} ${r.chars} 字${r.truncated ? '（超长部分已截断）' : ''}，请核对后再保存，未写入数据库。`,
      });
    } catch (e) {
      setJdMsg({ tone: 'err', text: e instanceof ApiError ? e.message : '抓取失败，请直接粘贴 JD' });
    } finally {
      setJdFetching(false);
    }
  };

  const save = async () => {
    if (!form.title.trim()) return toast('请填写岗位名称', 'err');
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        company: form.company,
        jd: form.jd,
        location: form.location,
        salaryRange: form.salaryRange,
        deadline: form.deadline || null,
        priority: form.priority,
        sourceUrl: form.sourceUrl,
        status: form.status,
      };
      if (editing) {
        await api.updateJob(editing.id, payload);
        toast('岗位已更新', 'ok');
      } else {
        await api.createJob(payload);
        toast('岗位已创建', 'ok');
      }
      await refreshJobs();
      setOpen(false);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '保存失败', 'err');
    } finally {
      setSaving(false);
    }
  };

  const openBatch = () => {
    setBatchOpen(true);
    setBatchText('');
    setBatchResumeId(activeResume?.id ?? resumes[0]?.id ?? null);
    setBatchError(null);
    setBatchResult(null);
    setBatchDetected(null);
  };

  const pollBatch = async (jobId: string) => {
    let delay = 1200;
    let failures = 0;
    for (let i = 0; i < 150; i += 1) {
      await new Promise((r) => window.setTimeout(r, delay));
      try {
        const job = await api.batchImportJob(jobId);
        failures = 0;
        if (job.status === 'done' && job.result) {
          setBatchResult(job.result);
          await refreshJobs();
          toast(
            `批量导入完成：新增 ${job.result.created} 个、复用 ${job.result.reused} 个${
              job.result.scored ? `，已打分 ${job.result.scored} 个` : ''
            }`,
            'ok',
          );
          return;
        }
        if (job.status === 'error') {
          setBatchError(job.error?.message || '批量导入失败');
          return;
        }
      } catch (e) {
        const transient = e instanceof ApiError && (e.code === 'TIMEOUT' || e.code === 'NETWORK');
        if (!transient || failures >= 2) throw e;
        failures += 1;
      }
      delay = Math.min(Math.round(delay * 1.3), 5000);
    }
    setBatchError('批量导入超时，请关闭后查看岗位列表是否已导入');
  };

  const runBatch = async () => {
    if (batchText.trim().length < 30) return toast('请至少粘贴一段完整 JD（30 字以上）', 'err');
    setBatchLoading(true);
    setBatchStart(Date.now());
    setBatchError(null);
    setBatchResult(null);
    setBatchDetected(null);
    try {
      const r = await api.batchImportJds({ text: batchText, resumeId: batchResumeId });
      setBatchDetected(r.detected);
      await pollBatch(r.jobId);
    } catch (e) {
      setBatchError(e instanceof ApiError ? e.message : '批量导入失败');
    } finally {
      setBatchLoading(false);
    }
  };

  const remove = async () => {
    if (!confirming) return;
    try {
      await api.deleteJob(confirming.id);
      await refreshJobs();
      toast('已删除', 'ok');
      setConfirming(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '删除失败', 'err');
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="数据 · 多岗位"
        title="目标岗位"
        desc="一个岗位配一份 JD。JD 用于匹配度诊断，也用于模拟面试的出题方向。"
        actions={
          <div className="row gap-8 wrap">
            <Button onClick={() => navigate('/jobs/match')}>匹配矩阵</Button>
            <Button onClick={openBatch}>批量导入 JD</Button>
            <Button variant="ink" onClick={openCreate}>
              新建岗位
            </Button>
          </div>
        }
      />

      {error && <ErrorState message={error} onRetry={load} />}
      {loading && <PageSkeleton variant="cards" label="正在读取岗位" />}

      {!loading && jobs.length === 0 && (
        <Card>
          <EmptyState
            icon="◎"
            title="还没有目标岗位"
            desc="把招聘启事里的「岗位职责 + 任职要求」整段粘进来，后面的匹配分析和面试出题都靠它。"
            action={
              <Button variant="ink" onClick={openCreate}>
                粘贴第一份 JD
              </Button>
            }
          />
        </Card>
      )}

      <div className="job-grid">
        {jobs.map((j) => (
          <Card key={j.id} className={`job-card ${activeJob?.id === j.id ? 'is-active' : ''}`}>
            <div className="job-head">
              <div>
                <h3>{j.title}</h3>
                <div className="job-company">{j.company || '未填写公司'}</div>
              </div>
              <div className="chip-row">
                {activeJob?.id === j.id && <Chip tone="green">当前</Chip>}
                <Chip tone={j.status === 'closed' ? 'red' : j.status === 'paused' ? 'amber' : 'green'}>
                  {STATUS_LABEL[j.status] || '开放中'}
                </Chip>
                {j.priority > 0 && <Chip tone={j.priority === 2 ? 'red' : 'amber'}>{PRIORITY_LABEL[j.priority]}</Chip>}
                <Chip tone="ink">{j.jd ? `${j.jd.replace(/\s/g, '').length} 字 JD` : '暂无 JD'}</Chip>
              </div>
            </div>
            <div className="chip-row">
              {j.location && <Chip>{j.location}</Chip>}
              {j.salary_range && <Chip tone="blue">{j.salary_range}</Chip>}
              {j.deadline && <Chip tone="amber">截止 {j.deadline}</Chip>}
            </div>
            <p className="job-jd">{j.jd ? j.jd.slice(0, 150) : '还没有粘贴 JD，匹配分析会不准确。'}</p>
            <div className="job-foot">
              <span className="muted small">
                {j.resume_count ?? 0} 份简历 · {j.interview_count ?? 0} 场面试 · {formatDateTime(j.updated_at)}
              </span>
            </div>
            <div className="row gap-8 wrap">
              <Button size="sm" variant="ink" onClick={() => navigate(`/optimize?jobId=${j.id}`)}>
                做匹配分析
              </Button>
              <Button size="sm" onClick={() => navigate(`/jobs/${j.id}/skills`)}>
                技能图谱
              </Button>
              <Button size="sm" onClick={() => openPrintView(`/print/brief/${j.id}`)}>
                速览卡
              </Button>
              <Button size="sm" onClick={() => openEdit(j)}>
                编辑
              </Button>
              {activeJob?.id !== j.id && (
                <Button size="sm" variant="quiet" onClick={() => void setActiveJob(j.id).then(() => toast('已设为当前岗位', 'ok'))}>
                  设为当前
                </Button>
              )}
              <button className="danger-link" onClick={() => setConfirming(j)}>
                删除
              </button>
            </div>
          </Card>
        ))}
      </div>

      <Modal
        open={open}
        title={editing ? '编辑岗位' : '新建岗位'}
        onClose={() => setOpen(false)}
        wide
        footer={
          <>
            <Button variant="quiet" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button variant="ink" onClick={() => void save()} loading={saving}>
              保存
            </Button>
          </>
        }
      >
        <div className="form-row">
          <Field label="岗位名称" required hint="例如：Java 后端实习、新媒体运营校招">
            <input className="input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </Field>
          <Field label="公司 / 来源">
            <input
              className="input"
              value={form.company}
              onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
              placeholder="可选"
            />
          </Field>
        </div>
        <div className="form-row">
          <Field label="工作地点">
            <input
              className="input"
              value={form.location}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              placeholder="例如：上海 / 远程"
            />
          </Field>
          <Field label="薪资范围">
            <input
              className="input"
              value={form.salaryRange}
              onChange={(e) => setForm((f) => ({ ...f, salaryRange: e.target.value }))}
              placeholder="例如：200-300 元/天"
            />
          </Field>
        </div>
        <div className="form-row">
          <Field label="投递截止">
            <input
              className="input"
              type="date"
              value={form.deadline}
              onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))}
            />
          </Field>
          <Field label="优先级">
            <select
              className="input"
              value={form.priority}
              onChange={(e) => setForm((f) => ({ ...f, priority: Number(e.target.value) }))}
            >
              <option value={0}>普通</option>
              <option value={1}>高优先</option>
              <option value={2}>紧急</option>
            </select>
          </Field>
          <Field label="状态">
            <select className="input" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
              <option value="open">开放中</option>
              <option value="paused">已暂停</option>
              <option value="closed">已关闭</option>
            </select>
          </Field>
        </div>
        <Field label="岗位原链接">
          <input
            className="input"
            value={form.sourceUrl}
            onChange={(e) => setForm((f) => ({ ...f, sourceUrl: e.target.value }))}
            placeholder="可选，记录招聘页地址便于回看"
          />
        </Field>
        <div className="jd-import">
          <div className="jd-import-head">
            <span className="jd-import-label">从招聘页面抓取</span>
            <span className="jd-import-note">可选 · 抓取后仍可编辑</span>
          </div>
          <div className="jd-import-row">
            <input
              className="input"
              value={jdUrl}
              onChange={(e) => setJdUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void fetchJd();
                }
              }}
              placeholder="粘贴招聘页面链接，例如 https://jobs.xxx.com/..."
              aria-label="招聘页面链接"
            />
            <Button size="sm" variant="ghost" onClick={() => void fetchJd()} loading={jdFetching}>
              解析链接
            </Button>
          </div>
          <p className="jd-import-hint">
            由服务端抓取公开页面正文：仅支持 http/https、10 秒超时、1.5 MB 上限；内网与登录页会被拒绝。抓取结果先填入下方，确认后再保存。
          </p>
          {jdMsg && (
            <div className={`jd-import-msg ${jdMsg.tone}`} role="status">
              <span>{jdMsg.text}</span>
              {jdMsg.tone === 'ok' && jdUndo !== null && (
                <button
                  type="button"
                  className="jd-undo"
                  onClick={() => {
                    setForm((f) => ({ ...f, jd: jdUndo }));
                    setJdUndo(null);
                    setJdMsg(null);
                  }}
                >
                  撤销替换
                </button>
              )}
            </div>
          )}
        </div>
        <Field label="JD 原文" hint="建议把「岗位职责」「任职要求」都粘进来，至少 50 字">
          <textarea
            className="textarea"
            rows={14}
            value={form.jd}
            onChange={(e) => setForm((f) => ({ ...f, jd: e.target.value }))}
            placeholder={'岗位职责：\n1. ...\n任职要求：\n1. ...'}
          />
        </Field>
      </Modal>

      <Modal
        open={batchOpen}
        title="批量导入 JD"
        onClose={() => !batchLoading && setBatchOpen(false)}
        wide
        footer={
          <>
            <Button variant="quiet" onClick={() => setBatchOpen(false)} disabled={batchLoading}>
              关闭
            </Button>
            <Button
              variant="ink"
              onClick={() => void runBatch()}
              loading={batchLoading}
              disabled={batchLoading || batchText.trim().length < 30}
            >
              切分并打分
            </Button>
          </>
        }
      >
        <Field
          label="粘贴多段 JD"
          hint="用空行、--- 或「岗位二/职位2」分隔；会自动去重，最多处理 8 段。"
        >
          <textarea
            className="textarea"
            rows={12}
            value={batchText}
            onChange={(e) => setBatchText(e.target.value)}
            placeholder={'岗位一：Java 后端实习\n岗位职责：...\n任职要求：...\n\n---\n\n岗位二：数据分析实习\n岗位职责：...\n任职要求：...'}
            disabled={batchLoading}
          />
        </Field>
        <Field label="用哪份简历打分" hint="不选也可以只导入岗位，稍后再逐个匹配">
          <select
            className="input"
            value={batchResumeId ?? ''}
            onChange={(e) => setBatchResumeId(e.target.value ? Number(e.target.value) : null)}
            disabled={batchLoading}
          >
            <option value="">暂不打分</option>
            {resumes.map((r) => (
              <option key={r.id} value={r.id}>
                #{r.id} {r.title}
              </option>
            ))}
          </select>
        </Field>

        {batchDetected !== null && <p className="muted small">已识别 {batchDetected} 段 JD，正在建岗位并打分…</p>}
        {batchLoading && (
          <BusyProgress
            label="正在切分、去重并逐个打分"
            start={batchStart}
            note="多段 JD 会依次调用现有 AI 通道；模型不可用时自动降级为本地关键词比对"
          />
        )}
        {batchError && <ErrorState message={batchError} onRetry={() => void runBatch()} />}
        {batchResult && (
          <div className="batch-result">
            <div className="row gap-8 wrap">
              <Chip tone="green">新增 {batchResult.created}</Chip>
              <Chip tone="blue">复用 {batchResult.reused}</Chip>
              <Chip tone="amber">去重 {batchResult.duplicates}</Chip>
              <Chip tone="ink">已打分 {batchResult.scored}</Chip>
              {batchResult.truncated && <Chip tone="red">超过 8 段，已截断</Chip>}
            </div>
            <div className="batch-result-list">
              {batchResult.items.map((it) => (
                <div className="batch-result-row" key={it.jobId}>
                  <div className="batch-score">{it.score ?? '—'}</div>
                  <div className="batch-main">
                    <div className="batch-title">
                      {it.title}
                      {it.company && <span className="muted"> · {it.company}</span>}
                    </div>
                    <div className="muted small">
                      {it.created ? '新建岗位' : '复用已有岗位'}
                      {it.source === 'local' ? ' · 本地降级' : it.source === 'llm' ? ' · AI 打分' : ' · 未打分'}
                    </div>
                    {it.missingKeywords.length > 0 && (
                      <div className="chip-row" style={{ marginTop: 6 }}>
                        {it.missingKeywords.slice(0, 5).map((k) => (
                          <Chip key={k} tone="amber">
                            缺 {k}
                          </Chip>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <Button variant="ink" onClick={() => navigate('/jobs/match')}>
              去匹配矩阵看排序
            </Button>
          </div>
        )}
      </Modal>

      <Modal
        open={!!confirming}
        title="删除岗位"
        onClose={() => setConfirming(null)}
        footer={
          <>
            <Button variant="quiet" onClick={() => setConfirming(null)}>
              再想想
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              确认删除
            </Button>
          </>
        }
      >
        <p>确定删除「{confirming?.title}」吗？关联简历会解除绑定，历史面试记录仍保留。</p>
      </Modal>
    </div>
  );
}
