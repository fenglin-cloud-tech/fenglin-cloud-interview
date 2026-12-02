import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { TimelineData, TimelineEvent } from '../types';
import { Button, Card, Chip, EmptyState, ErrorState, PageHeader, PageSkeleton } from '../components/ui';

const KIND_META: Record<TimelineEvent['kind'], { label: string; color: string; tone: 'green' | 'blue' | 'amber' | 'red' }> = {
  application: { label: '投递', color: '#4b6f8a', tone: 'blue' },
  stage: { label: '阶段推进', color: '#8a6a3c', tone: 'amber' },
  interview: { label: '面试', color: '#2f6a4f', tone: 'green' },
  review: { label: '复盘', color: '#7a5a86', tone: 'blue' },
  offer: { label: 'Offer', color: '#a23c2e', tone: 'red' },
};

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 生成一张纵向长图并下载，不依赖第三方截图库。 */
function exportTimelineImage(data: TimelineData): void {
  const width = 900;
  const rowH = 64;
  const top = 124;
  const height = top + data.events.length * rowH + 60;
  const lines = data.events
    .map((event, index) => {
      const y = top + index * rowH;
      const meta = KIND_META[event.kind];
      return `
        <line x1="150" y1="${y}" x2="150" y2="${y + rowH}" stroke="#ddd6c8" stroke-width="2" />
        <circle cx="150" cy="${y + 20}" r="7" fill="${meta.color}" />
        <text x="56" y="${y + 24}" font-size="13" fill="#6b655c">${esc(event.date)}</text>
        <text x="172" y="${y + 18}" font-size="16" font-weight="600" fill="#1f1c18">${esc(event.title)}</text>
        <text x="172" y="${y + 39}" font-size="13" fill="#6b655c">${esc(meta.label)} · ${esc(event.detail)}</text>
        ${event.score != null ? `<text x="${width - 56}" y="${y + 26}" text-anchor="end" font-size="18" font-weight="700" fill="${meta.color}">${event.score} 分</text>` : ''}
      `;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#f7f4ec" />
    <text x="56" y="56" font-size="26" font-weight="700" fill="#1f1c18">求职时间线</text>
    <text x="56" y="84" font-size="14" fill="#6b655c">投递 ${data.summary.applications} · 面试 ${data.summary.interviews} · 复盘 ${data.summary.reviews} · Offer ${data.summary.offers}</text>
    <line x1="56" y1="100" x2="${width - 56}" y2="100" stroke="#ddd6c8" />
    ${lines}
    <text x="56" y="${height - 26}" font-size="12" fill="#9a9388">丰麟云面 · 导出于 ${new Date().toLocaleString('zh-CN')}</text>
  </svg>`;
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((png) => {
        if (!png) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(png);
        link.download = `求职时间线-${new Date().toISOString().slice(0, 10)}.png`;
        link.click();
        URL.revokeObjectURL(link.href);
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

export function Timeline() {
  const [data, setData] = useState<TimelineData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .timeline()
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  return (
    <div className="page">
      <PageHeader
        eyebrow="求职管理 · 时间线"
        title="求职时间线"
        desc="把投递、阶段推进、面试、复盘和 Offer 按时间铺成一条线，标出关键节点与面试分数变化。"
      />

      {loading && <PageSkeleton />}
      {error && !loading && <ErrorState message={error} onRetry={load} />}

      {!loading && !error && data && (
        <>
          <Card
            title="总览"
            subtitle="导出的长图只包含下方事件，不包含任何隐私字段之外的内容"
            extra={
              <Button variant="primary" disabled={!data.events.length} onClick={() => exportTimelineImage(data)}>
                导出长图
              </Button>
            }
          >
            <div className="row wrap gap-8">
              <Chip tone="blue">投递 {data.summary.applications}</Chip>
              <Chip tone="green">面试 {data.summary.interviews}</Chip>
              <Chip tone="amber">复盘 {data.summary.reviews}</Chip>
              <Chip tone="red">Offer {data.summary.offers}</Chip>
            </div>
            {data.scorePoints.length > 0 && (
              <div className="timeline-scores">
                {data.scorePoints.map((point) => (
                  <span key={`${point.date}-${point.title}`}>
                    {point.date.slice(5)} · {point.score} 分
                  </span>
                ))}
              </div>
            )}
          </Card>

          <Card title="时间线" subtitle={`共 ${data.events.length} 个节点`}>
            {data.events.length === 0 ? (
              <EmptyState title="还没有时间线节点" desc="先记一条投递或完成一场模拟面试。" />
            ) : (
              <ul className="timeline-list">
                {data.events.map((event) => {
                  const meta = KIND_META[event.kind];
                  return (
                    <li key={event.id}>
                      <span className="timeline-dot" style={{ background: meta.color }} />
                      <div className="timeline-date">{event.date}</div>
                      <div className="timeline-body">
                        <strong>{event.title}</strong>
                        <span className="muted small">
                          {meta.label} · {event.detail}
                        </span>
                      </div>
                      {event.score != null && <span className="timeline-score">{event.score} 分</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
