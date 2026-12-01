import type { ApplicationRecord, ApplicationStage } from '../types';

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function dateOf(iso?: string | null): string {
  return iso ? iso.slice(0, 10) : '';
}

function dateTimeOf(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

/**
 * P4 批次 A：投递台账 CSV（UTF-8 BOM + CRLF），Excel 可直接打开。
 * 纯本地生成，不上传；列顺序稳定，便于院系交表。
 */
export function buildLedgerCsv(
  apps: ApplicationRecord[],
  stageLabel: (stage: ApplicationStage) => string,
): string {
  const headers = [
    '公司',
    '岗位',
    '关联岗位',
    '渠道',
    '投递日期',
    '当前阶段',
    '阶段历史',
    '最近阶段变更',
    '下次跟进',
    '跟进备注',
    '备注',
    '关联面试数',
    '关联复盘数',
  ];
  const lines = [headers.map(csvCell).join(',')];
  for (const app of apps) {
    const logs = app.stageLog || [];
    const history = logs
      .map((log) => `${stageLabel(log.toStage)}(${dateOf(log.changedAt)})`)
      .join(' -> ');
    const lastChange = logs.length ? logs[logs.length - 1].changedAt : '';
    lines.push(
      [
        app.company,
        app.title,
        app.jobTitle || '',
        app.channel || '未填',
        app.appliedOn,
        stageLabel(app.stage),
        history,
        lastChange ? dateTimeOf(lastChange) : '',
        app.nextActionAt || '',
        app.nextActionNote,
        app.note,
        (app.links?.interviews || []).length,
        (app.links?.reviews || []).length,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function ledgerFilename(day = new Date()): string {
  return `投递台账-${day.toLocaleDateString('sv-SE')}.csv`;
}
