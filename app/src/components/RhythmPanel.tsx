import { useEffect, useState } from 'react';
import { api } from '../api';
import type { RhythmData } from '../types';
import { Button, Callout, Card, Chip } from './ui';

/** 求职节奏与状态：每周投递/面试/复盘/准备时长 + 状态打卡 + 连续零回复提醒。 */
export function RhythmPanel({ onSaved }: { onSaved?: () => void }) {
  const [data, setData] = useState<RhythmData | null>(null);
  const [status, setStatus] = useState('');
  const [prepMinutes, setPrepMinutes] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => {
    api
      .rhythm()
      .then((value) => {
        setData(value);
        setStatus(value.checkin?.status || '');
        setPrepMinutes(value.checkin?.prepMinutes || 0);
        setNote(value.checkin?.note || '');
      })
      .catch(() => setData(null));
  };
  useEffect(load, []);

  const save = async () => {
    if (!data) return;
    setSaving(true);
    try {
      await api.rhythmCheckin({ week: data.currentWeek, status, prepMinutes, note });
      load();
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  if (!data) return null;

  return (
    <Card
      className="rhythm-card"
      title="求职节奏与状态"
      subtitle="每周投递量、面试场次、复盘数与准备时长；状态打卡只保存在本机数据库"
      extra={
        <Chip tone={data.alert ? 'amber' : 'green'}>{data.alert ? '需要调整' : '节奏正常'}</Chip>
      }
    >
      {(data.alert || data.advice) && (
        <Callout tone={data.alert ? 'warn' : 'ok'}>
          {data.alert ? `${data.alert}。` : ''}
          {data.advice}
        </Callout>
      )}

      <div className="rhythm-weeks">
        {data.weeks.map((week) => (
          <div className={`rhythm-week ${week.week === data.currentWeek ? 'current' : ''}`} key={week.week}>
            <div className="rhythm-week-label">
              <strong>{week.from.slice(5)}–{week.to.slice(5)}</strong>
              {week.week === data.currentWeek && <span className="muted small">本周</span>}
            </div>
            <div className="rhythm-metrics">
              <span>投递 {week.applications}</span>
              <span>回复 {week.replies}</span>
              <span>面试 {week.interviews}</span>
              <span>复盘 {week.reviews}</span>
              <span>准备 {week.prepMinutes} 分钟</span>
              {week.status && <Chip tone="blue">{week.status}</Chip>}
            </div>
            {week.note && <div className="muted small">{week.note}</div>}
          </div>
        ))}
      </div>

      <div className="rhythm-checkin">
        <strong>本周状态打卡</strong>
        <div className="seg seg-wrap" role="group" aria-label="本周状态">
          {data.statusOptions.map((option) => (
            <button
              key={option}
              className={status === option ? 'on' : ''}
              aria-pressed={status === option}
              onClick={() => setStatus(status === option ? '' : option)}
            >
              {option}
            </button>
          ))}
        </div>
        <div className="row wrap gap-8">
          <label className="row gap-8 small">
            本周准备时长
            <input
              className="input"
              style={{ width: 110 }}
              type="number"
              min={0}
              max={10000}
              value={prepMinutes}
              onChange={(e) => setPrepMinutes(Number(e.target.value))}
            />
            分钟
          </label>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            保存打卡
          </Button>
        </div>
        <input
          className="input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="本周状态或调整计划，例如：投递偏少，下周每天 1 条"
        />
      </div>
    </Card>
  );
}
