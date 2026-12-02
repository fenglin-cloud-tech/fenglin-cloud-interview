import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { RoundBriefCard } from '../components/RoundBriefCard';
import { useApp } from '../state';
import type { BankItem, CompanyReminder, InterviewListItem } from '../types';
import { ROUND_LABEL, formatDateTime, relativeTime } from '../lib/format';
import { detectTextLanguage } from '../lib/lang';
import {
  Button,
  Callout,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  PageSkeleton,
} from '../components/ui';

const FALLBACK_DIRECTIONS = [
  { key: 'backend', label: '后端开发', desc: '', count: 12 },
  { key: 'frontend', label: '前端开发', desc: '', count: 12 },
  { key: 'data', label: '数据分析', desc: '', count: 12 },
  { key: 'product', label: '产品经理', desc: '', count: 12 },
  { key: 'operations', label: '运营', desc: '', count: 12 },
];

const PRESET_OPTIONS: { key: 'technical' | 'hr' | 'stress'; name: string; desc: string }[] = [
  { key: 'technical', name: '技术面', desc: '追项目细节、技术取舍与数据来源，同一份简历会问得更深。' },
  { key: 'hr', name: 'HR 面', desc: '问动机、稳定性、沟通与团队协作，偏行为细节。' },
  { key: 'stress', name: '压力面', desc: '快节奏打断、质疑含糊表述，追问「还有呢」。' },
];

const DIFFICULTY_OPTIONS: { key: 'gentle' | 'standard' | 'high'; name: string; desc: string }[] = [
  { key: 'gentle', name: '温和', desc: '允许补充和停顿，追问更少。' },
  { key: 'standard', name: '标准', desc: '常规校招强度，含糊才追问。' },
  { key: 'high', name: '高压', desc: '更快打断、更密集追问。' },
];

export function Interviews() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { resumes, jobs, activeResume, activeJob, toast } = useApp();

  const [list, setList] = useState<InterviewListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('');
  const [filterMode, setFilterMode] = useState('');
  const [filterJobId, setFilterJobId] = useState<number | null>(null);

  const [resumeId, setResumeId] = useState<number | null>(null);
  const [jobId, setJobId] = useState<number | null>(null);
  const [mode, setMode] = useState<'resume' | 'bank' | 'common' | 'mixed'>('resume');
  // 从英文简历进入（?lang=en）时直接选中英文面试；用户手动切换后不再自动改。
  const [language, setLanguage] = useState<'zh' | 'en'>(params.get('lang') === 'en' ? 'en' : 'zh');
  const [languageTouched, setLanguageTouched] = useState(false);
  const [preset, setPreset] = useState<'technical' | 'hr' | 'stress'>('technical');
  const [difficulty, setDifficulty] = useState<'gentle' | 'standard' | 'high'>('standard');
  const [direction, setDirection] = useState('backend');
  const [common, setCommon] = useState<Awaited<ReturnType<typeof api.commonQuestions>> | null>(null);
  const [bankItems, setBankItems] = useState<BankItem[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [starting, setStarting] = useState(false);
  const [confirmDel, setConfirmDel] = useState<InterviewListItem | null>(null);
  const [reminder, setReminder] = useState<CompanyReminder | null>(null);

  const load = (cursor?: number | null) => {
    const appending = !!cursor;
    if (appending) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    api
      .interviews({
        status: filterStatus || undefined,
        mode: filterMode || undefined,
        jobId: filterJobId,
        cursor,
        limit: 20,
      })
      .then((r) => {
        setList((prev) => (appending ? [...prev, ...r.interviews] : r.interviews));
        setNextCursor(r.nextCursor);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => {
        setLoading(false);
        setLoadingMore(false);
      });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, filterStatus, filterMode, filterJobId]);

  // 上下文是异步加载的：等简历/岗位到齐后再补默认值，避免一进来就点「开始」却提示未选简历
  useEffect(() => {
    if (resumeId !== null || resumes.length === 0) return;
    const rid = params.get('resumeId');
    const r = (rid ? resumes.find((x) => x.id === Number(rid)) : null) || activeResume || resumes[0];
    if (r) {
      setResumeId(r.id);
      if (!languageTouched) {
        const forced = params.get('lang');
        setLanguage(forced === 'en' || forced === 'zh' ? forced : detectTextLanguage(r.content));
      }
    }
  }, [resumes, activeResume, params, resumeId, languageTouched]);

  /** 换简历时，未手动选过语言就跟简历语言走。 */
  const pickResume = (id: number | null) => {
    setResumeId(id);
    if (!languageTouched) {
      const r = resumes.find((x) => x.id === id);
      if (r) setLanguage(detectTextLanguage(r.content));
    }
  };

  useEffect(() => {
    if (jobId !== null || jobs.length === 0) return;
    const j = activeJob || jobs[0];
    if (j) setJobId(j.id);
  }, [jobs, activeJob, jobId]);

  useEffect(() => {
    api.commonQuestions().then(setCommon).catch(() => setCommon(null));
  }, []);

  // 同类岗位再出现时，提醒之前的公司体验与坑点。
  useEffect(() => {
    const job = jobId ? jobs.find((j) => j.id === jobId) : null;
    if (!job) {
      setReminder(null);
      return;
    }
    api
      .companyReminder(job.company, job.title)
      .then((r) => setReminder(r.matched ? r : null))
      .catch(() => setReminder(null));
  }, [jobId, jobs]);

  useEffect(() => {
    if (mode !== 'bank') return;
    api
      .bank()
      .then((r) => {
        setBankItems(r.items);
        // 复盘新题优先：先选来源为 review 的题，其余用薄弱题补齐。
        const preferred = [...r.items]
          .sort((a, b) => Number(b.source === 'review') - Number(a.source === 'review') || b.weak - a.weak)
          .filter((item) => item.source === 'review' || item.weak === 1)
          .slice(0, 5);
        setSelected(preferred.map((i) => i.id));
      })
      .catch(() => setBankItems([]));
  }, [mode]);

  const start = async () => {
    if ((mode === 'resume' || mode === 'mixed') && !resumeId) return toast('请先选择一份简历', 'err');
    if (mode === 'bank' && selected.length === 0) return toast('请至少勾选 1 道题', 'err');
    if ((mode === 'common' || mode === 'mixed') && !direction) return toast('请选择一个常见题方向', 'err');
    setStarting(true);
    try {
      const session = await api.createInterview({
        mode,
        direction: mode === 'common' || mode === 'mixed' ? direction : undefined,
        resumeId,
        jobId,
        language,
        preset,
        difficulty,
        bankIds: mode === 'bank' ? selected : undefined,
      });
      navigate(`/interviews/${session.interview.id}/session`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '创建面试失败', 'err');
    } finally {
      setStarting(false);
    }
  };

  const remove = async () => {
    if (!confirmDel) return;
    try {
      await api.deleteInterview(confirmDel.id);
      toast('已删除该场面试', 'ok');
      setConfirmDel(null);
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '删除失败', 'err');
    }
  };

  const canResume = resumeId && resumes.find((r) => r.id === resumeId)?.content.trim();
  const dirs = common?.directions ?? FALLBACK_DIRECTIONS;
  const dirLabel = dirs.find((d) => d.key === direction)?.label ?? '后端开发';
  const samples = common?.questions.filter((q) => q.direction === direction).slice(0, 3) ?? [];
  const commonSource = common?.source ?? '社区常见题型整理 / 通用高频题';

  return (
    <div className="page">
      <PageHeader
        eyebrow="模块 2 · 模拟面试"
        title="开一场针对你简历的面试"
        desc="先选角色与难度，再开一场针对简历的面试；四轮推进，答完逐题给三维反馈，并生成下一轮准备包。"
      />

      <RoundBriefCard jobId={jobId} />

      {reminder && (
        <Callout tone={reminder.avgScore != null && reminder.avgScore <= 2.5 ? 'warn' : 'info'}>
          {reminder.message}
          {reminder.pitfalls?.length ? ` 历史坑点：${reminder.pitfalls.join('；')}。` : ''}
        </Callout>
      )}

      <div className="interview-top">
        <Card className="setup-card" title="新建面试" subtitle="选简历 → 选岗位 → 开始。岗位可留空，题目会更通用。">
          <div className="form-row">
            <Field label="使用简历" required>
              <select className="input" value={resumeId ?? ''} onChange={(e) => pickResume(e.target.value ? Number(e.target.value) : null)}>
                <option value="">请选择</option>
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="目标岗位">
              <select className="input" value={jobId ?? ''} onChange={(e) => setJobId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">不关联</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="seg seg-wrap" role="group" aria-label="面试语言">
            <button
              className={language === 'zh' ? 'on' : ''}
              aria-pressed={language === 'zh'}
              onClick={() => {
                setLanguage('zh');
                setLanguageTouched(true);
              }}
            >
              中文面试
            </button>
            <button
              className={language === 'en' ? 'on' : ''}
              aria-pressed={language === 'en'}
              onClick={() => {
                setLanguage('en');
                setLanguageTouched(true);
                if (mode !== 'resume') setMode('resume');
              }}
            >
              English
            </button>
          </div>
          {language === 'en' && (
            <p className="muted small">英文面试按简历出题，题目、逐题反馈与报告均使用英文；朗读与语音识别切换为英文。</p>
          )}

          <div className="seg seg-wrap" role="group" aria-label="面试类型">
            {PRESET_OPTIONS.map((p) => (
              <button
                key={p.key}
                className={preset === p.key ? 'on' : ''}
                aria-pressed={preset === p.key}
                onClick={() => setPreset(p.key)}
              >
                {p.name}
              </button>
            ))}
          </div>
          <p className="muted small">{PRESET_OPTIONS.find((p) => p.key === preset)?.desc}</p>

          <div className="row between wrap gap-8">
            <span className="muted small">面试难度</span>
            <div className="seg seg-wrap" role="group" aria-label="面试难度">
              {DIFFICULTY_OPTIONS.map((d) => (
                <button
                  key={d.key}
                  className={difficulty === d.key ? 'on' : ''}
                  aria-pressed={difficulty === d.key}
                  onClick={() => setDifficulty(d.key)}
                >
                  {d.name}
                </button>
              ))}
            </div>
          </div>
          <p className="muted small">{DIFFICULTY_OPTIONS.find((d) => d.key === difficulty)?.desc}</p>

          <div className="seg seg-wrap" role="group" aria-label="出题方式">
            <button className={mode === 'resume' ? 'on' : ''} aria-pressed={mode === 'resume'} onClick={() => setMode('resume')}>
              只用简历题
            </button>
            <button
              className={mode === 'mixed' ? 'on' : ''}
              aria-pressed={mode === 'mixed'}
              disabled={language === 'en'}
              title={language === 'en' ? '英文面试暂只支持按简历出题' : undefined}
              onClick={() => setMode('mixed')}
            >
              简历 + 常见题
            </button>
            <button
              className={mode === 'common' ? 'on' : ''}
              aria-pressed={mode === 'common'}
              disabled={language === 'en'}
              title={language === 'en' ? '英文面试暂只支持按简历出题' : undefined}
              onClick={() => setMode('common')}
            >
              只用常见题
            </button>
            <button
              className={mode === 'bank' ? 'on' : ''}
              aria-pressed={mode === 'bank'}
              disabled={language === 'en'}
              title={language === 'en' ? '题库题目为中文，英文面试暂不支持' : undefined}
              onClick={() => setMode('bank')}
            >
              从题库再练
            </button>
          </div>

          {(mode === 'common' || mode === 'mixed') && (
            <div className="common-panel">
              <div className="common-panel-head">
                <span className="common-panel-title">常见面试题 · 按岗位方向</span>
                <span className="common-panel-count">
                  {commonSource} · 共 {common?.total ?? 60} 题
                </span>
              </div>
              <p className="common-panel-note">
                来源性质：社区常见题型整理 / 通用高频题，由本项目人工整理；不是任何公司的官方真题，也不含「公司名 + 年份」的出处标签。
              </p>
              <Field label="岗位方向" required hint="按方向抽取技术基础、项目深挖与行为面试题">
                <select className="input" value={direction} onChange={(e) => setDirection(e.target.value)}>
                  {dirs.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}（{d.count} 题）
                    </option>
                  ))}
                </select>
              </Field>
              {samples.length > 0 && (
                <ul className="common-samples" aria-label={`${dirLabel}常见题示例`}>
                  {samples.map((q) => (
                    <li key={q.id}>
                      <span className="common-kind">
                        {q.kind === 'technical' ? '技术基础' : q.kind === 'project' ? '项目深挖' : '行为面试'}
                      </span>
                      <span>{q.question}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {mode === 'bank' && (
            <div className="bank-picker">
              {bankItems.length === 0 ? (
                <Callout tone="warn">
                  题库还是空的。先跑一场按简历出题的面试，结束后题目会自动沉淀到题库。
                </Callout>
              ) : (
                <>
                  <div className="muted small">勾选要练的题（默认选中薄弱项，最多建议 5 道）</div>
                  <div className="pick-list">
                    {bankItems.slice(0, 20).map((b) => (
                      <label key={b.id} className={`pick ${selected.includes(b.id) ? 'on' : ''}`}>
                        <input
                          type="checkbox"
                          checked={selected.includes(b.id)}
                          onChange={(e) =>
                            setSelected((prev) => (e.target.checked ? [...prev, b.id] : prev.filter((x) => x !== b.id)))
                          }
                        />
                        <span className="pick-q">{b.question}</span>
                        <span className="pick-meta">
                          {b.weak === 1 && <Chip tone="red">薄弱</Chip>}
                          <span className="muted small">{b.category}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="setup-foot">
            <div className="rounds-preview">
              {['自我介绍', '专业能力', '行为面试', '反问环节'].map((r, i) => (
                <span key={r} className="round-pill">
                  <i>{['壹', '貳', '參', '肆'][i]}</i>
                  {r}
                </span>
              ))}
            </div>
            <Button variant="ink" size="lg" onClick={() => void start()} loading={starting}>
              开始面试
            </Button>
          </div>
          {(mode === 'resume' || mode === 'mixed') && !canResume && (
            <Callout tone="warn">所选简历内容为空，先去「我的简历」补全。</Callout>
          )}
          {mode === 'common' && (
            <p className="common-foot">常见题专项不需要简历，会按所选方向抽题；答完可在反馈区一键加入个人题库。</p>
          )}
        </Card>

        <Card title="面试记录" subtitle="未完成的可以继续作答；列表按筛选分页加载" className="history-card">
          <div className="row gap-8 wrap">
            <select
              className="input"
              aria-label="按状态筛选面试"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="">全部状态</option>
              <option value="active">进行中</option>
              <option value="finished">已完成</option>
            </select>
            <select
              className="input"
              aria-label="按出题方式筛选面试"
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value)}
            >
              <option value="">全部方式</option>
              <option value="resume">只用简历题</option>
              <option value="mixed">简历 + 常见题</option>
              <option value="common">只用常见题</option>
              <option value="bank">题库再练</option>
            </select>
            <select
              className="input"
              aria-label="按岗位筛选面试"
              value={filterJobId ?? ''}
              onChange={(e) => setFilterJobId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">全部岗位</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>
          </div>
          {error && <ErrorState message={error} onRetry={() => load()} />}
          {loading && <PageSkeleton variant="cards" label="正在读取面试记录" />}
          {!loading && list.length === 0 && (
            <EmptyState icon="◷" title="还没有面试记录" desc="左边选好简历，点「开始面试」即可。" />
          )}
          <ul className="interview-list">
            {list.map((iv) => (
              <li key={iv.id}>
                <div className="iv-main">
                  <div className="iv-title">
                    {iv.job_title || iv.resume_title || '未命名面试'}
                    <Chip tone={iv.status === 'finished' ? 'green' : 'amber'}>
                      {iv.status === 'finished' ? '已完成' : '进行中'}
                    </Chip>
                  </div>
                  <div className="iv-sub">
                    {formatDateTime(iv.started_at)} · {relativeTime(iv.started_at)} · 已答 {iv.answered} 题 ·{' '}
                    {iv.mode === 'bank'
                      ? '题库再练'
                      : iv.mode === 'common'
                        ? '常见题专项'
                        : iv.mode === 'mixed'
                          ? '简历 + 常见题'
                          : ROUND_LABEL[iv.round_key] || '面试'}
                  </div>
                </div>
                <div className="iv-actions">
                  {iv.status === 'finished' ? (
                    <>
                      <span className="iv-score">{iv.overall_score ?? '—'} 分</span>
                      <Button size="sm" onClick={() => navigate(`/interviews/${iv.id}/report`)}>
                        报告
                      </Button>
                      <Button size="sm" variant="quiet" onClick={() => navigate(`/interviews/${iv.id}/transcript`)}>
                        逐字稿
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ink" onClick={() => navigate(`/interviews/${iv.id}/session`)}>
                      继续
                    </Button>
                  )}
                  <button className="danger-link" onClick={() => setConfirmDel(iv)}>
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {nextCursor && (
            <div className="row gap-8" style={{ justifyContent: 'center', marginTop: 12 }}>
              <Button size="sm" variant="quiet" loading={loadingMore} onClick={() => load(nextCursor)}>
                加载更多
              </Button>
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={!!confirmDel}
        title="删除面试"
        onClose={() => setConfirmDel(null)}
        footer={
          <>
            <Button variant="quiet" onClick={() => setConfirmDel(null)}>
              取消
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              确认删除
            </Button>
          </>
        }
      >
        <p>删除后本场问答与反馈不可恢复，已沉淀到题库的题目会保留。</p>
      </Modal>
    </div>
  );
}
