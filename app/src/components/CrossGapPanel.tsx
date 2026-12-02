import { useEffect, useState } from 'react';
import { api } from '../api';
import type { CrossGapData } from '../types';
import { Callout, Card, Chip, Progress } from './ui';

/** 跨岗位共性缺口：把已诊断过的 JD 横向聚合，指出整个方向反复缺的词。 */
export function CrossGapPanel() {
  const [data, setData] = useState<CrossGapData | null>(null);

  useEffect(() => {
    api
      .crossGaps()
      .then(setData)
      .catch(() => setData(null));
  }, []);

  if (!data) return null;
  if (!data.items.length) {
    return (
      <Card title="跨岗位共性缺口" subtitle="把诊断过的 JD 横向聚合">
        <p className="muted small">还没有 JD 诊断记录，先完成一次岗位匹配诊断，这里会自动汇总反复出现的缺口。</p>
      </Card>
    );
  }

  return (
    <Card
      className="cross-gap-card"
      title="跨岗位共性缺口"
      subtitle={`已聚合 ${data.analysisCount} 个岗位的最新诊断`}
      extra={<Chip tone="amber">{data.top[0]?.keyword}</Chip>}
    >
      <Callout tone="info">{data.direction}</Callout>
      <div className="cross-gap-list">
        {data.items.slice(0, 10).map((item) => (
          <div className="cross-gap-row" key={item.keyword}>
            <div className="row between gap-8">
              <strong>{item.keyword}</strong>
              <span className="muted small">
                {item.jobs} 个岗位 · {item.share}% ·{' '}
                <span className={item.covered ? 'gap-covered' : 'gap-open'}>
                  {item.covered ? '当前简历已覆盖' : '仍未覆盖'}
                </span>
              </span>
            </div>
            <Progress value={item.share} />
          </div>
        ))}
      </div>
      <p className="muted small">优先补「出现在最多岗位、且当前简历仍未覆盖」的词，再回头改写简历与自我介绍。</p>
    </Card>
  );
}
