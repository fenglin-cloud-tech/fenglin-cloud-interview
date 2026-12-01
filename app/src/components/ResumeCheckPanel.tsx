import { useMemo } from 'react';
import { Callout } from './ui';
import { checkResume, type ResumeCheckItem } from '../lib/resume-check';

function CheckList({ items, mark }: { items: ResumeCheckItem[]; mark: string }) {
  return (
    <ul className="checklist">
      {items.map((item) => (
        <li key={item.id} style={{ alignItems: 'flex-start' }}>
          <span className="check-mark" aria-hidden>
            {mark}
          </span>
          <span style={{ display: 'grid', gap: 2 }}>
            <strong>{item.title}</strong>
            <span className="muted small">{item.detail}</span>
            {item.fragment && <span className="mono small muted">…{item.fragment}…</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** P4 批次 A：投递前自检面板，只读检查当前文本，不修改简历。 */
export function ResumeCheckPanel({ content, missingKeywords }: { content: string; missingKeywords?: string[] }) {
  const result = useMemo(() => checkResume(content, { missingKeywords }), [content, missingKeywords]);
  const blocks = result.items.filter((item) => item.level === 'block');
  const warns = result.items.filter((item) => item.level === 'warn');

  return (
    <div className="stack">
      <div className="resume-stats">
        <span>正文 {result.stats.chars} 字</span>
        <span>{result.stats.bullets} 条经历</span>
        <span>
          带数字 {result.stats.quantified} 条
          {result.stats.bullets ? `（${Math.round(result.stats.quantRatio * 100)}%）` : ''}
        </span>
        <span>
          通过 {result.passed}/{result.total} 项
        </span>
      </div>

      {blocks.length === 0 && warns.length === 0 && (
        <Callout tone="info">自检没有发现明显硬伤。提交前再人工通读一遍标点与联系方式即可。</Callout>
      )}

      {blocks.length > 0 && (
        <div>
          <p className="muted small">必须处理</p>
          <CheckList items={blocks} mark="!" />
        </div>
      )}

      {warns.length > 0 && (
        <div>
          <p className="muted small">建议修改</p>
          <CheckList items={warns} mark="·" />
        </div>
      )}

      <Callout tone="info">
        自检只做规则级检查（联系方式、篇幅、量化、标点等），不判断经历真假；错别字与措辞仍建议用「生成修改建议」复查。
      </Callout>
    </div>
  );
}
