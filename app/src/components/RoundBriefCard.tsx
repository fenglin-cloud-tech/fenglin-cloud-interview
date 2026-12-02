import { useEffect, useState } from 'react';
import { api } from '../api';
import type { RoundBrief } from '../types';
import { Callout, Card, Chip } from './ui';

/** 轮次准备包：按这个岗位上一轮的表现与反馈，提示下一轮由谁面、侧重什么。 */
export function RoundBriefCard({ jobId }: { jobId: number | null }) {
  const [data, setData] = useState<RoundBrief | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    api
      .roundBrief(jobId)
      .then((value) => {
        if (alive) setData(value);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [jobId]);

  if (failed || !data) return null;

  return (
    <Card
      className="round-brief-card"
      title={`下一轮准备包 · ${data.round.name}`}
      subtitle={`${data.round.interviewer} · 侧重：${data.round.focus}`}
      extra={<Chip tone="blue">{data.job ? `${data.job.company} · ${data.job.title}` : '全部岗位'}</Chip>}
    >
      {data.basedOn ? (
        <p className="muted small">
          基于你上一轮在这个岗位的模拟面试（{data.basedOn.endedAt?.slice(0, 10) || '已完成'}，
          {data.basedOn.score != null ? ` ${data.basedOn.score} 分` : '暂无总分'}）生成。
        </p>
      ) : (
        <p className="muted small">这个岗位还没有完成的模拟面试，先按通用一轮准备；完成一场后会自动按表现更新。</p>
      )}

      <div className="fb-cols">
        <div>
          <div className="fb-col-title warn">上一轮暴露的问题</div>
          <ul>
            {(data.weaknesses.length ? data.weaknesses : ['还没有上一轮报告，先重点准备项目细节与自我介绍的结论。']).map(
              (item, i) => (
                <li key={`w-${i}`}>{item}</li>
              ),
            )}
          </ul>
        </div>
        <div>
          <div className="fb-col-title ok">这一轮重点准备</div>
          <ul>
            {(data.reviewPoints.length ? data.reviewPoints : data.round.tips).map((item, i) => (
              <li key={`r-${i}`}>{item}</li>
            ))}
          </ul>
        </div>
      </div>

      {data.jdMissing.length > 0 && (
        <div className="row wrap gap-8">
          <span className="muted small">岗位缺口：</span>
          {data.jdMissing.map((keyword) => (
            <Chip key={keyword} tone="amber">
              {keyword}
            </Chip>
          ))}
        </div>
      )}

      {data.lastQuestions.length > 0 && (
        <div>
          <strong className="small">上一轮问过（不要重复准备同一层回答）</strong>
          <ul className="small muted">
            {data.lastQuestions.slice(0, 4).map((question, i) => (
              <li key={`q-${i}`}>{question}</li>
            ))}
          </ul>
        </div>
      )}

      <Callout tone="info">{data.round.tips[0]}</Callout>
    </Card>
  );
}
