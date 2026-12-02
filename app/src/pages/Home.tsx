import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useApp } from '../state';
import { ROUND_LABEL, formatDateTime } from '../lib/format';
import { openPrintView } from '../lib/download';
import { Button, Card, Chip, EmptyState, ErrorState, Modal, PageHeader, PageSkeleton, Stat } from '../components/ui';
import { GrowthPanel } from '../components/GrowthPanel';
import { HealthPanel } from '../components/HealthPanel';
import { dismissBackupReminder, getBackupReminder } from '../lib/backup-reminder';
import { SHARE_PRIVACY_CONFIRM, buildDossierShareHtml, downloadShareHtml } from '../lib/share';
import type { DemoStatus, GrowthStats, PlanData } from '../types';

interface Dash {
  counts: {
    resumes: number;
    jobs: number;
    interviews: number;
    finished: number;
    bank: number;
    weak: number;
    reviews: number;
    analyses: number;
  };
  recent: {
    id: number;
    status: string;
    round_key: string;
    started_at: string;
    overall_score: number | null;
    job_title: string | null;
    answered: number;
  }[];
  followUps: {
    id: number;
    company: string;
    title: string;
    stage: string;
    next_action_at: string;
    next_action_note: string;
  }[];
  activeResumeId: number | null;
  activeJobId: number | null;
  aiConfigured: boolean;
}

export function Home() {
  const { activeResume, activeJob, aiConfigured, refresh, toast } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [growth, setGrowth] = useState<GrowthStats | null>(null);
  const [demo, setDemo] = useState<DemoStatus | null>(null);
  const [demoBusy, setDemoBusy] = useState<'load' | 'clear' | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [planBusyId, setPlanBusyId] = useState<number | null>(null);
  const [backupNotice, setBackupNotice] = useState(getBackupReminder);
  const [sharingDossier, setSharingDossier] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .dashboard()
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };

  const loadGrowth = () => {
    api
      .growth()
      .then(setGrowth)
      .catch(() => setGrowth(null));
  };

  const loadDemo = () => {
    api
      .demoStatus()
      .then(setDemo)
      .catch(() => setDemo(null));
  };

  const loadPlan = () => {
    api
      .planToday()
      .then(setPlan)
      .catch(() => setPlan(null));
  };

  useEffect(load, []);

  // 成长数据独立加载：即使失败也不影响训练台其它区域
  useEffect(loadGrowth, []);

  useEffect(loadDemo, []);

  useEffect(loadPlan, []);

  const togglePlanTask = async (id: number) => {
    if (planBusyId) return;
    setPlanBusyId(id);
    try {
      const { task } = await api.completePlanTask(id);
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              done: prev.done + (task.status === 'done' ? 1 : -1),
              days: prev.days.map((d) => ({
                ...d,
                done: d.tasks.reduce(
                  (n, t) => n + (t.id === task.id ? (task.status === 'done' ? 1 : 0) : t.status === 'done' ? 1 : 0),
                  0,
                ),
                tasks: d.tasks.map((t) => (t.id === task.id ? task : t)),
              })),
            }
          : prev,
      );
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '更新失败', 'err');
    } finally {
      setPlanBusyId(null);
    }
  };

  const afterDemoChange = async () => {
    await refresh();
    load();
    loadGrowth();
    loadDemo();
    loadPlan();
  };

  const shareDossier = async () => {
    if (sharingDossier) return;
    if (!window.confirm(SHARE_PRIVACY_CONFIRM)) return;
    setSharingDossier(true);
    try {
      const dossier = await api.dossier();
      const date = new Date().toISOString().slice(0, 10);
      downloadShareHtml(`求职档案-${date}.html`, buildDossierShareHtml(dossier));
      toast('分享快照已生成，可离线打开', 'ok');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '生成分享快照失败', 'err');
    } finally {
      setSharingDossier(false);
    }
  };

  const runLoadDemo = async () => {
    setDemoBusy('load');
    try {
      const res = await api.loadDemo();
      setDemo(res);
      await afterDemoChange();
      toast('示例档案已载入，可用于体验成长曲线与求职档案', 'ok');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '示例数据载入失败', 'err');
    } finally {
      setDemoBusy(null);
    }
  };

  const runClearDemo = async () => {
    setDemoBusy('clear');
    try {
      const res = await api.clearDemo();
      setDemo(res);
      setConfirmClear(false);
      await afterDemoChange();
      toast('示例数据已清空，你自己的记录未受影响', 'ok');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '清空示例数据失败', 'err');
    } finally {
      setDemoBusy(null);
    }
  };

  const counts = data?.counts;
  const todayPlan = plan?.days.find((d) => d.isToday) || null;
  const checklist = [
    { key: 'resume', label: '有一份简历', done: (counts?.resumes ?? 0) > 0, to: '/resumes' },
    { key: 'job', label: '有目标岗位', done: (counts?.jobs ?? 0) > 0, to: '/jobs' },
    { key: 'analysis', label: '做过 JD 匹配诊断', done: (counts?.analyses ?? 0) > 0, to: '/optimize' },
    { key: 'interview', label: '跑完一场模拟面试', done: (counts?.finished ?? 0) > 0, to: '/interviews' },
    { key: 'bank', label: '题库里有题', done: (counts?.bank ?? 0) > 0, to: '/bank' },
    { key: 'review', label: '写过复盘', done: (counts?.reviews ?? 0) > 0, to: '/reviews' },
  ];

  return (
    <div className="page">
      <PageHeader
        eyebrow="训练台 · 闭环起点"
        title="把不确定的面试，练成可复现的流程"
        desc="从一份简历出发：诊断差距 → 针对追问 → 模拟面试 → 复盘沉淀 → 再从题库反练。每一步的结果都会喂给下一步。"
      />

      <section className="demo-bar">
        <div className="demo-info">
          <span className="demo-eyebrow">DEMO · 演示数据</span>
          <strong>
            {demo?.present
              ? `已载入示例档案：${demo.counts.interview} 场面试 · ${demo.counts.bank} 道题 · ${demo.counts.review} 条复盘`
              : '空库想先看效果？可以一键载入一份示例档案'}
          </strong>
          <p>
            示例数据统一使用「示例-」前缀，仅用于演示；清空只会删除示例数据，不会动你自己创建的记录。
            {demo?.present && demo.loadedAt ? ` 载入时间 ${formatDateTime(demo.loadedAt)}。` : ''}
          </p>
        </div>
        <div className="row gap-8 wrap">
          <Button variant={demo?.present ? 'ghost' : 'ink'} onClick={() => void runLoadDemo()} loading={demoBusy === 'load'}>
            {demo?.present ? '重新载入示例' : '载入示例档案'}
          </Button>
          <Button onClick={() => window.dispatchEvent(new Event('fenglin:start-tour'))}>演示指引</Button>
          {demo?.present && (
            <Button variant="quiet" onClick={() => setConfirmClear(true)} loading={demoBusy === 'clear'}>
              清空示例数据
            </Button>
          )}
        </div>
      </section>

      {backupNotice.show && (
        <section className="backup-nudge">
          <div>
            <span className="backup-nudge-eyebrow">备份提醒</span>
            <strong>
              {backupNotice.reason === 'never'
                ? `你已经做了一些修改（${backupNotice.writes} 次），但还没有导出过备份`
                : backupNotice.reason === 'days'
                  ? `上次备份在 ${backupNotice.daysSince} 天前`
                  : `自上次备份后已有 ${backupNotice.writes} 次修改`}
            </strong>
            <p>数据只存在当前浏览器对应的本地数据库；线上实例重启或清理后会丢失，建议先导出一份 JSON 备份。</p>
          </div>
          <div className="row gap-8 wrap">
            <Link to="/backup" className="btn btn-ink">
              去备份
            </Link>
            <Button
              variant="quiet"
              onClick={() => {
                dismissBackupReminder();
                setBackupNotice((prev) => ({ ...prev, show: false }));
              }}
            >
              稍后提醒
            </Button>
          </div>
        </section>
      )}

      <section className="hero">
        <div className="hero-main">
          <div className="hero-kicker">
            <span className="kicker-line" />
            简历是入场券，追问才是分水岭
          </div>
          <h2 className="hero-title">
            练一次，
            <br />
            少一次<span className="hero-mark">「回去等通知」</span>
          </h2>
          <p className="hero-desc">
            丰麟云面不改你的经历，只帮你说清楚：这段项目到底做了什么、数据从哪来、你个人贡献了什么。
          </p>
          <div className="hero-actions">
            <Button variant="ink" size="lg" onClick={() => navigate('/interviews')}>
              开始模拟面试
            </Button>
            <Button size="lg" onClick={() => navigate('/templates')}>
              用模板起草简历
            </Button>
          </div>
          <div className="hero-meta">
            <span className={`ai-dot ${aiConfigured ? 'on' : 'off'}`} />
            {aiConfigured ? '智谱模型在线，AI 结果均标注来源' : '模型未配置，当前仅能使用本地降级能力'}
          </div>
        </div>
        <div className="hero-side">
          <div className="chain-label">CHAIN / 五段链路</div>
          <ol className="flow">
            {[
              ['简历', '/resumes'],
              ['岗位 / JD', '/optimize'],
              ['追问', '/interviews'],
              ['复盘', '/reviews'],
              ['题库', '/bank'],
            ].map(([label, to], i) => (
              <li key={label}>
                <Link to={to} className="flow-item">
                  <span className="flow-num">{String(i + 1).padStart(2, '0')}</span>
                  <span>{label}</span>
                </Link>
                {i < 4 && <span className="flow-arrow" aria-hidden>↘</span>}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {error && <ErrorState message={error} onRetry={load} />}

      {loading && !data ? (
        <PageSkeleton variant="home" label="正在读取你的训练数据" />
      ) : (
        <>
          <div className="matrix-head">
            <span className="matrix-label">DATA MATRIX / 训练数据</span>
            <span className="matrix-meta">实时读取本机数据</span>
          </div>
          <div className="stats-row">
            <Stat label="简历" value={counts?.resumes ?? 0} hint="可维护多份，面向不同岗位" />
            <Stat label="目标岗位" value={counts?.jobs ?? 0} hint="关联 JD 与面试出题" />
            <Stat label="完成面试" value={counts?.finished ?? 0} hint={`共 ${counts?.interviews ?? 0} 场会话`} />
            <Stat label="题库沉淀" value={counts?.bank ?? 0} hint={`${counts?.weak ?? 0} 道标记为薄弱`} />
            <Stat label="复盘" value={counts?.reviews ?? 0} hint="可导出 Markdown / Word" />
          </div>

          <HealthPanel />

          <div className="dossier-cta">
            <div className="dossier-cta-info">
              <span className="dossier-cta-eyebrow">DOSSIER · 答辩材料</span>
              <strong>一键合成求职档案</strong>
              <p>
                把简历要点、JD 匹配、面试成绩、复盘与薄弱项、成长趋势合成一份带 LOGO 的 A4 档案，打开后可直接打印或另存为 PDF。
              </p>
            </div>
            <div className="row gap-8 wrap">
              <Button variant="ink" onClick={() => openPrintView('/print/profile')}>
                生成求职档案 PDF
              </Button>
              <Button onClick={() => window.open('/print/profile', '_blank', 'noopener')}>先预览</Button>
              <Button variant="quiet" onClick={() => void shareDossier()} loading={sharingDossier}>
                导出分享快照
              </Button>
            </div>
          </div>

          {growth && <GrowthPanel data={growth} activeJobId={data?.activeJobId ?? activeJob?.id ?? null} />}

          {data?.followUps?.length ? (
            <Card
              title="今日需跟进"
              subtitle="来自投递记录的下次跟进日期，逾期也会显示在这里"
              extra={
                <Link to="/applications" className="link">
                  去投递追踪 →
                </Link>
              }
            >
              <ul className="checklist">
                {data.followUps.map((f) => (
                  <li key={f.id} className="done">
                    <span className="check-mark">!</span>
                    <span>
                      {f.company} · {f.title}
                      {f.next_action_note ? ` · ${f.next_action_note}` : ''}
                    </span>
                    <span className="muted small">{f.next_action_at}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {todayPlan && (
            <Card
              title="今日计划"
              subtitle={
                todayPlan.total
                  ? `今天 ${todayPlan.done}/${todayPlan.total} 已完成 · 本周共 ${plan?.total ?? 0} 条`
                  : '今天暂无任务，完成一场面试报告后会自动生成'
              }
              extra={
                <Link to="/plan" className="link">
                  查看 7 天计划 →
                </Link>
              }
            >
              {todayPlan.tasks.length ? (
                <ul className="checklist plan-home-list">
                  {todayPlan.tasks.map((task) => (
                    <li key={task.id} className={task.status === 'done' ? 'done' : ''}>
                      <button
                        type="button"
                        className="plan-check"
                        aria-pressed={task.status === 'done'}
                        aria-label={task.status === 'done' ? '标记为待办' : '标记为已完成'}
                        disabled={planBusyId === task.id}
                        onClick={() => void togglePlanTask(task.id)}
                      >
                        {task.status === 'done' ? '✓' : '○'}
                      </button>
                      <span>{task.title}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">先完成一场模拟面试并生成报告，系统会把薄弱项拆成未来 7 天的任务。</p>
              )}
            </Card>
          )}

          <div className="grid-2">
            <Card title="闭环清单" subtitle="按顺序点亮，任何一环没数据都会卡住下一步">
              <ul className="checklist">
                {checklist.map((c) => (
                  <li key={c.key} className={c.done ? 'done' : ''}>
                    <span className="check-mark">{c.done ? '✓' : '○'}</span>
                    <span>{c.label}</span>
                    {!c.done && (
                      <Link to={c.to} className="check-link">
                        去完成 →
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
              <div className="context-note">
                当前上下文：
                <strong>{activeResume?.title || '未选择简历'}</strong>
                <span>/</span>
                <strong>{activeJob?.title || '未选择岗位'}</strong>
                <span className="muted">（在顶部切换）</span>
              </div>
            </Card>

            <Card
              title="最近的面试"
              subtitle="点开可以继续作答或查看报告"
              extra={
                <Link to="/interviews" className="link">
                  全部 →
                </Link>
              }
            >
              {data?.recent?.length ? (
                <ul className="recent-list">
                  {data.recent.map((r) => (
                    <li key={r.id}>
                      <Link
                        to={r.status === 'finished' ? `/interviews/${r.id}/report` : `/interviews/${r.id}/session`}
                        className="recent-item"
                      >
                        <div>
                          <div className="recent-title">
                            {r.job_title || '未关联岗位'}
                            <Chip tone={r.status === 'finished' ? 'green' : 'amber'}>
                              {r.status === 'finished' ? '已完成' : ROUND_LABEL[r.round_key] || '进行中'}
                            </Chip>
                          </div>
                          <div className="recent-sub">
                            {formatDateTime(r.started_at)} · 已答 {r.answered} 题
                          </div>
                        </div>
                        <div className="recent-score">
                          {r.status === 'finished' && r.overall_score != null ? `${r.overall_score} 分` : '继续 →'}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  title="还没有面试记录"
                  desc="先补一份简历和目标岗位，再一键开始模拟面试。"
                  action={
                    <Button variant="ink" size="sm" onClick={() => navigate('/interviews')}>
                      去准备面试
                    </Button>
                  }
                />
              )}
            </Card>
          </div>
        </>
      )}

      <Modal
        open={confirmClear}
        title="清空示例数据？"
        onClose={() => setConfirmClear(false)}
        footer={
          <>
            <Button variant="quiet" onClick={() => setConfirmClear(false)}>
              取消
            </Button>
            <Button variant="ink" onClick={() => void runClearDemo()} loading={demoBusy === 'clear'}>
              只清空示例数据
            </Button>
          </>
        }
      >
        <p className="demo-confirm">
          将删除所有以「示例-」开头、由载入功能写入的演示记录（档案信息、岗位、简历、JD 匹配、面试与逐题反馈、复盘、题库示例题）。
          <strong>你自己创建的简历、岗位、面试和复盘不会被删除。</strong>
        </p>
      </Modal>
    </div>
  );
}
