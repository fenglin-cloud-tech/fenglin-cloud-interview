import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import type { ScorecardData, ScorecardDims } from '../types';
import { formatDate } from '../lib/format';
import { Button, Card, Chip, EmptyState, ErrorState, PageHeader, PageSkeleton } from '../components/ui';

const DIMS = [
  { key: 'structure', label: '结构', color: '#2f8f83', hint: '回答是否有清晰层次与推进顺序' },
  { key: 'evidence', label: '证据', color: '#c08a2e', hint: '是否有具体事实、动作与结果支撑' },
  { key: 'jobFit', label: '岗位贴合', color: '#5b7bd5', hint: '回答对目标岗位 JD 关键词的覆盖' },
  { key: 'expression', label: '表达', color: '#a95fc0', hint: '语言是否简洁、准确、可听懂' },
] as const;

function valueOf(dims: ScorecardDims, key: (typeof DIMS)[number]['key']): number | null {
  return dims[key];
}

function TrendChart({ data }: { data: ScorecardData['interviews'] }) {
  const W = 760;
  const H = 250;
  const pad = { l: 36, r: 16, t: 16, b: 40 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const n = data.length;
  const x = (i: number) => (n <= 1 ? pad.l + plotW / 2 : pad.l + (i * plotW) / (n - 1));
  const y = (value: number) => pad.t + ((100 - value) / 100) * plotH;

  const pathFor = (key: (typeof DIMS)[number]['key']) => {
    let d = '';
    let started = false;
    data.forEach((item, i) => {
      const value = valueOf(item.dims, key);
      if (value === null) {
        started = false;
        return;
      }
      d += `${started ? 'L' : 'M'}${x(i).toFixed(1)} ${y(value).toFixed(1)} `;
      started = true;
    });
    return d.trim();
  };

  return (
    <div className="scorecard-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="四个维度的跨场次折线图">
        {[0, 25, 50, 75, 100].map((tick) => (
          <g key={tick}>
            <line x1={pad.l} y1={y(tick)} x2={W - pad.r} y2={y(tick)} className="scorecard-grid-line" />
            <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end" className="scorecard-axis">
              {tick}
            </text>
          </g>
        ))}
        {DIMS.map((dim) => (
          <path key={dim.key} d={pathFor(dim.key)} fill="none" stroke={dim.color} strokeWidth={2.2} strokeLinejoin="round" />
        ))}
        {DIMS.map((dim) =>
          data.map((item, i) => {
            const value = valueOf(item.dims, dim.key);
            if (value === null) return null;
            return (
              <circle key={`${dim.key}-${item.id}`} cx={x(i)} cy={y(value)} r={3.6} fill={dim.color} stroke="var(--panel)" strokeWidth={1.5}>
                <title>
                  {`${dim.label} ${value} · ${formatDate(item.startedAt)} · ${item.jobTitle}`}
                </title>
              </circle>
            );
          }),
        )}
        {data.map((item, i) => {
          const step = n > 8 ? Math.ceil(n / 8) : 1;
          if (i % step !== 0 && i !== n - 1) return null;
          return (
            <text key={item.id} x={x(i)} y={H - 14} textAnchor="middle" className="scorecard-axis">
              {formatDate(item.startedAt).slice(5)}
            </text>
          );
        })}
      </svg>
      <div className="scorecard-legend">
        {DIMS.map((dim) => (
          <span key={dim.key}>
            <i style={{ background: dim.color }} />
            {dim.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Scorecards() {
  const navigate = useNavigate();
  const [data, setData] = useState<ScorecardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<number | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .scorecards(jobId ? { jobId } : {})
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };

  useEffect(load, [jobId]);

  const interviews = data?.interviews ?? [];
  const latest = interviews[interviews.length - 1] ?? null;
  const first = interviews[0] ?? null;
  const delta =
    latest?.overallScore != null && first?.overallScore != null && interviews.length > 1
      ? latest.overallScore - first.overallScore
      : null;

  return (
    <div className="page">
      <PageHeader
        eyebrow="面试 · 复盘"
        title="面试评分卡"
        desc="按结构、证据、岗位贴合、表达四个维度给每场面试打分，并把同一岗位的场次连成折线，看趋势而不是只看单场。"
        actions={
          <div className="row gap-8 wrap">
            <select
              className="input"
              value={jobId ?? ''}
              onChange={(e) => setJobId(e.target.value ? Number(e.target.value) : null)}
              aria-label="按岗位筛选"
              style={{ minWidth: 180 }}
            >
              <option value="">全部岗位</option>
              {(data?.jobGroups ?? []).map((g) => (
                <option key={g.jobId} value={g.jobId}>
                  {g.title}（{g.count}）
                </option>
              ))}
            </select>
            <Button onClick={() => navigate('/interviews')}>去模拟面试</Button>
          </div>
        }
      />

      {error && <ErrorState message={error} onRetry={load} />}
      {loading && <PageSkeleton variant="cards" label="正在汇总评分卡" />}

      {!loading && !error && interviews.length === 0 && (
        <Card>
          <EmptyState
            icon="◎"
            title="还没有已完成的面试"
            desc="完成一场模拟面试并生成报告后，这里会自动出现四维评分和跨场次折线。"
            action={
              <Button variant="ink" onClick={() => navigate('/interviews')}>
                开始第一场模拟面试
              </Button>
            }
          />
        </Card>
      )}

      {!loading && interviews.length > 0 && data && (
        <>
          <Card
            title="四维平均"
            subtitle={`共 ${interviews.length} 场已完成面试${jobId ? '（当前筛选岗位）' : ''}`}
            extra={
              delta !== null ? (
                <Chip tone={delta >= 0 ? 'green' : 'red'}>
                  {delta >= 0 ? '较首场 +' : '较首场 '}
                  {delta}
                </Chip>
              ) : undefined
            }
          >
            <div className="scorecard-grid">
              {DIMS.map((dim) => {
                const value = data.averages[dim.key];
                return (
                  <div className="scorecard-tile" key={dim.key}>
                    <div className="scorecard-tile-head">
                      <span>{dim.label}</span>
                      <strong style={{ color: dim.color }}>{value ?? '—'}</strong>
                    </div>
                    <div className="scorecard-bar">
                      <i style={{ width: `${value ?? 0}%`, background: dim.color }} />
                    </div>
                    <p className="muted small">{dim.hint}</p>
                  </div>
                );
              })}
            </div>
            {latest && (
              <p className="muted small">
                最近一场：{formatDate(latest.startedAt)} · {latest.jobTitle} · 综合 {latest.overallScore ?? '—'} ·{' '}
                {latest.level}
              </p>
            )}
          </Card>

          <Card title="跨场次趋势" subtitle="每场一个点；同岗位筛选后更容易看出训练是否有效。">
            <TrendChart data={interviews} />
            <p className="muted small" style={{ marginTop: 10 }}>
              {data.notes.join(' ')}
            </p>
          </Card>

          <Card title="场次明细" subtitle="点任意一场查看完整报告与逐轮反馈">
            <div className="scorecard-list">
              {[...interviews].reverse().map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className="scorecard-row"
                  onClick={() => navigate(`/interviews/${item.id}/report`)}
                >
                  <div className="scorecard-row-main">
                    <div className="scorecard-row-title">
                      #{item.id} {item.jobTitle}
                      <Chip tone={item.level === '优秀' ? 'green' : item.level === '需重点练习' ? 'red' : 'ink'}>
                        {item.level}
                      </Chip>
                    </div>
                    <div className="muted small">
                      {formatDate(item.startedAt)} · {item.turns} 轮 · {item.resumeTitle || '未关联简历'}
                    </div>
                  </div>
                  <div className="scorecard-row-dims">
                    {DIMS.map((dim) => (
                      <span key={dim.key} title={dim.label}>
                        <i style={{ background: dim.color }} />
                        {item.dims[dim.key] ?? '—'}
                      </span>
                    ))}
                  </div>
                  <div className="scorecard-row-total">{item.overallScore ?? '—'}</div>
                </button>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
