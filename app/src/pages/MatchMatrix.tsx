import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import type { MatchMatrix as MatchMatrixData, Resume } from '../types';
import { openPrintView } from '../lib/download';
import { Button, Card, Chip, Callout, EmptyState, ErrorState, PageHeader, PageSkeleton } from '../components/ui';

const PRIORITY_LABEL: Record<number, string> = { 0: '普通', 1: '高优先', 2: '紧急' };

function scoreTone(score: number): 'green' | 'amber' | 'red' {
  if (score >= 75) return 'green';
  if (score >= 55) return 'amber';
  return 'red';
}

/** P4 批次 A：多岗位匹配排序，只读聚合已有诊断，不触发模型。 */
export function MatchMatrix() {
  const navigate = useNavigate();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [resumeId, setResumeId] = useState<number | null>(null);
  const [data, setData] = useState<MatchMatrixData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'score' | 'deadline' | 'priority'>('score');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    void (async () => {
      try {
        const [r, s] = await Promise.all([api.resumes(), api.state()]);
        setResumes(r.resumes);
        setResumeId(s.activeResumeId || r.resumes[0]?.id || null);
      } catch {
        setResumeId(null);
      }
    })();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .matchMatrix(resumeId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : '匹配矩阵加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [resumeId, reloadKey]);

  const rows = useMemo(() => {
    const list = [...(data?.rows || [])];
    list.sort((a, b) => {
      if (sortBy === 'deadline') {
        if (!a.deadline && !b.deadline) return 0;
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;
        return a.deadline.localeCompare(b.deadline);
      }
      if (sortBy === 'priority') return (b.priority || 0) - (a.priority || 0);
      if (a.score == null && b.score == null) return 0;
      if (a.score == null) return 1;
      if (b.score == null) return -1;
      return b.score - a.score;
    });
    return list;
  }, [data, sortBy]);

  const analyzed = rows.filter((row) => row.score != null).length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="数据 · 多岗位"
        title="匹配矩阵"
        desc="同一份简历看多个岗位的匹配分，按分数、截止或优先级排序，决定先投哪一个。"
        actions={<Button variant="quiet" onClick={() => navigate('/jobs')}>← 返回岗位</Button>}
      />

      {error && <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />}

      <Card
        title="选择简历"
        subtitle="矩阵读取每个岗位最新一次 JD 诊断；不会自动批量调用模型"
        extra={
          <div className="row gap-8 wrap">
            <select
              className="input"
              aria-label="选择简历"
              value={resumeId ?? ''}
              onChange={(e) => setResumeId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">未选择简历</option>
              {resumes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
            <Button variant="quiet" onClick={() => setSortBy('score')} aria-pressed={sortBy === 'score'}>
              按匹配分
            </Button>
            <Button variant="quiet" onClick={() => setSortBy('deadline')} aria-pressed={sortBy === 'deadline'}>
              按截止
            </Button>
            <Button variant="quiet" onClick={() => setSortBy('priority')} aria-pressed={sortBy === 'priority'}>
              按优先级
            </Button>
          </div>
        }
      >
        <p className="muted small">
          {data?.resume ? `当前简历：#${data.resume.id} ${data.resume.title}` : '还没有简历，先去「我的简历」创建一份'}
          {rows.length > 0 ? ` · 已诊断 ${analyzed}/${rows.length} 个岗位` : ''}
        </p>
        {analyzed < rows.length && (
          <Callout tone="info">
            未诊断的岗位不会出现在分数排序前面。点对应行的「去诊断」完成一次匹配，结果会自动进入矩阵。
          </Callout>
        )}
      </Card>

      {loading ? (
        <PageSkeleton variant="cards" label="正在汇总匹配结果" />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon="◎"
            title="还没有可对比的岗位"
            desc="先在「目标岗位」里录入 JD，再回到「简历优化」做一次匹配分析。"
            action={<Button variant="ink" onClick={() => navigate('/jobs')}>去新建岗位</Button>}
          />
        </Card>
      ) : (
        <Card title={`岗位对比（${rows.length}）`} subtitle="分数来自已保存的 JD 诊断，不会因为打开本页而变化">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>岗位</th>
                  <th style={{ width: 96 }}>匹配分</th>
                  <th style={{ width: 190 }}>缺失关键词</th>
                  <th style={{ width: 90 }}>优先级</th>
                  <th style={{ width: 110 }}>截止</th>
                  <th style={{ width: 150 }}>最近诊断</th>
                  <th style={{ width: 190 }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const missing = row.missingKeywords || [];
                  return (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.title}</strong>
                        <div className="muted small">{row.company || '未填写公司'}</div>
                      </td>
                      <td>
                        {row.score == null ? (
                          <Chip>未诊断</Chip>
                        ) : (
                          <Chip tone={scoreTone(row.score)}>{row.score} 分</Chip>
                        )}
                      </td>
                      <td>
                        {row.score == null ? (
                          <span className="muted small">—</span>
                        ) : missing.length ? (
                          <span className="chip-row">
                            {missing.slice(0, 3).map((k) => (
                              <Chip key={k} tone="red">
                                缺 {k}
                              </Chip>
                            ))}
                            {missing.length > 3 && <span className="muted small">+{missing.length - 3}</span>}
                          </span>
                        ) : (
                          <Chip tone="green">无缺失</Chip>
                        )}
                      </td>
                      <td>{PRIORITY_LABEL[row.priority] || '普通'}</td>
                      <td>{row.deadline || <span className="muted small">未填</span>}</td>
                      <td className="muted small">
                        {row.lastAnalyzedAt ? new Date(row.lastAnalyzedAt).toLocaleString('zh-CN', { hour12: false }) : '—'}
                      </td>
                      <td>
                        <div className="row gap-8 wrap">
                          <Button size="sm" variant="ink" onClick={() => navigate(`/optimize?jobId=${row.id}`)}>
                            {row.score == null ? '去诊断' : '重新诊断'}
                          </Button>
                          <Button size="sm" variant="quiet" onClick={() => openPrintView(`/print/brief/${row.id}`)}>
                            速览卡
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
