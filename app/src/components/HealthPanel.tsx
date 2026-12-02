import { useEffect, useState } from 'react';
import { api } from '../api';
import type { HealthData } from '../types';
import { Callout, Card, Chip, Progress } from './ui';

/**
 * 求职健康度仪表盘：投递量 / 回复率 / 面试转化 / 复盘覆盖率 / 题库熟练度。
 * 数据全部由 /stats/health 从既有表聚合，前端只负责展示。
 */
export function HealthPanel() {
  const [data, setData] = useState<HealthData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .healthStats()
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return null;

  const last = data?.trend[data.trend.length - 1];

  return (
    <Card
      className="health-card"
      title="求职健康度"
      subtitle="投递、回复、面试、复盘、题库五项评分，全部来自真实记录"
      extra={
        data ? (
          <Chip tone={data.overall >= 75 ? 'green' : data.overall >= 50 ? 'amber' : 'red'}>
            {data.overall} 分 · {data.grade}
          </Chip>
        ) : undefined
      }
    >
      {!data ? (
        <p className="muted small">正在计算健康度…</p>
      ) : (
        <>
          <div className="health-grid">
            {data.scores.map((item) => (
              <div className="health-score" key={item.key}>
                <div className="row between gap-8">
                  <span>{item.label}</span>
                  <strong>{item.score}</strong>
                </div>
                <Progress value={item.score} />
                <p className="muted small">{item.detail}</p>
              </div>
            ))}
          </div>

          <div className="health-trend">
            <div className="row between wrap gap-8">
              <strong>近四周趋势</strong>
              <span className="muted small">柱高为每周活跃度评分</span>
            </div>
            <div className="trend-bars">
              {data.trend.map((week) => (
                <div
                  className="trend-col"
                  key={week.from}
                  title={`投递 ${week.applications} · 回复 ${week.replies} · 面试 ${week.interviews} · 复盘 ${week.reviews}`}
                >
                  <span className="trend-score">{week.score}</span>
                  <div className="trend-bar">
                    <span style={{ height: `${Math.max(4, week.score)}%` }} />
                  </div>
                  <span className="trend-label">{week.label}</span>
                </div>
              ))}
            </div>
            {last && (
              <p className="muted small">
                最近一周：投递 {last.applications} · 回复 {last.replies} · 面试 {last.interviews} · 复盘 {last.reviews}
              </p>
            )}
          </div>

          <Callout tone={data.overall >= 65 ? 'ok' : 'warn'}>{data.suggestions[0]}</Callout>
        </>
      )}
    </Card>
  );
}
