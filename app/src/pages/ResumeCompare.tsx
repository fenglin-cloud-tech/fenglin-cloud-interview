import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import type { Resume, ResumeDiff, ResumeDiffLine } from '../types';
import { diffLines } from '../lib/diff';
import { keywordDiff } from '../lib/keywords';
import { Card, Chip, CopyButton, PageHeader, PageSkeleton, ErrorState, Field } from '../components/ui';

interface SideRow {
  left: ResumeDiffLine | null;
  right: ResumeDiffLine | null;
}

/** 把逐行 diff 重新配成左右两栏：连续的删除/新增按顺序一一对齐。 */
function alignSideBySide(diff: ResumeDiffLine[]): SideRow[] {
  const rows: SideRow[] = [];
  let i = 0;
  while (i < diff.length) {
    if (diff[i].type === 'same') {
      rows.push({ left: diff[i], right: diff[i] });
      i += 1;
      continue;
    }
    const dels: ResumeDiffLine[] = [];
    const adds: ResumeDiffLine[] = [];
    while (i < diff.length && diff[i].type !== 'same') {
      if (diff[i].type === 'del') dels.push(diff[i]);
      else adds.push(diff[i]);
      i += 1;
    }
    const n = Math.max(dels.length, adds.length);
    for (let k = 0; k < n; k += 1) rows.push({ left: dels[k] || null, right: adds[k] || null });
  }
  return rows;
}

function signOf(line: ResumeDiffLine | null): string {
  if (!line) return ' ';
  return line.type === 'add' ? '+ ' : line.type === 'del' ? '- ' : '  ';
}

/**
 * 两版简历对比：复用 lib/diff 的行级 LCS，不改动现有简历编辑页。
 * 入口来自「我的简历」的版本谱系 / 对比父版按钮。
 */
export function ResumeCompare() {
  const [params, setParams] = useSearchParams();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [serverDiff, setServerDiff] = useState<ResumeDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [view, setView] = useState<'split' | 'unified'>('split');

  useEffect(() => {
    api
      .resumes()
      .then((r) => setResumes(r.resumes))
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  }, []);

  const aId = Number(params.get('a')) || resumes[0]?.id || 0;
  const bId = Number(params.get('b')) || resumes[resumes.length - 1]?.id || 0;
  const a = resumes.find((r) => r.id === aId) ?? null;
  const b = resumes.find((r) => r.id === bId) ?? null;

  useEffect(() => {
    if (!a || !b || a.id === b.id) {
      setServerDiff(null);
      return;
    }
    let cancelled = false;
    setDiffLoading(true);
    api
      .resumeDiff(a.id, b.id)
      .then((r) => !cancelled && setServerDiff(r))
      .catch(() => !cancelled && setServerDiff(null))
      .finally(() => !cancelled && setDiffLoading(false));
    return () => {
      cancelled = true;
    };
  }, [a, b]);

  const diff = useMemo(() => {
    if (serverDiff) return serverDiff.lines;
    return a && b && a.id !== b.id ? diffLines(a.content, b.content) : [];
  }, [serverDiff, a, b]);
  const added = diff.filter((l) => l.type === 'add').length;
  const removed = diff.filter((l) => l.type === 'del').length;
  const diffText = diff
    .map((l) => `${l.type === 'add' ? '+ ' : l.type === 'del' ? '- ' : '  '}${l.text}`)
    .join('\n');
  const sideRows = useMemo(() => alignSideBySide(diff), [diff]);
  const keywords = useMemo(
    () => (a && b && a.id !== b.id ? keywordDiff(a.content, b.content) : { added: [], removed: [] }),
    [a, b],
  );

  const setSide = (key: 'a' | 'b', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="数据 · 简历版本"
        title="两版简历对比"
        desc="并排看两个版本：绿色为新增、红色为删除；下方标出这一版新增和移除了哪些关键词。对比只读，不会修改任何简历。"
      />

      {error && <ErrorState message={error} onRetry={() => location.reload()} />}
      {loading && <PageSkeleton variant="cards" label="正在读取简历版本" />}

      {!loading && resumes.length < 2 && (
        <Card>
          <p className="muted">至少需要两份简历才能对比。可以在「简历优化」里另存新版，系统会自动记录派生关系。</p>
        </Card>
      )}

      {!loading && resumes.length >= 2 && (
        <>
          <Card>
            <div className="form-row">
              <Field label="版本 A（较早）">
                <select className="input" value={aId || ''} onChange={(e) => setSide('a', e.target.value)}>
                  {resumes.map((r) => (
                    <option key={r.id} value={r.id}>
                      #{r.id} {r.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="版本 B（较新）">
                <select className="input" value={bId || ''} onChange={(e) => setSide('b', e.target.value)}>
                  {resumes.map((r) => (
                    <option key={r.id} value={r.id}>
                      #{r.id} {r.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="row between wrap gap-8">
              <p className="muted small">
                {a && b && a.id !== b.id
                  ? `新增 ${added} 行 · 删除 ${removed} 行 · 新增关键词 ${keywords.added.length} 个 · 移除关键词 ${keywords.removed.length} 个${diffLoading ? ' · 正在读取服务端差异…' : ''}`
                  : '请选择两个不同的版本'}
              </p>
              <div className="seg" role="group" aria-label="对比视图">
                <button type="button" className={view === 'split' ? 'on' : ''} aria-pressed={view === 'split'} onClick={() => setView('split')}>
                  并排
                </button>
                <button type="button" className={view === 'unified' ? 'on' : ''} aria-pressed={view === 'unified'} onClick={() => setView('unified')}>
                  通栏
                </button>
              </div>
            </div>
          </Card>

          {a && b && a.id !== b.id && (
            <>
              <Card
                title="关键词变化"
                subtitle="按中英文分词统计，只显示在一版出现、另一版没有的词；用于快速判断这一版补了什么、丢了什么。"
              >
                <div className="kw-diff-block">
                  <div className="kw-diff-side">
                    <div className="kw-diff-label ok">这一版新增（{keywords.added.length}）</div>
                    <div className="chip-row">
                      {keywords.added.length ? (
                        keywords.added.map((k) => (
                          <Chip key={k.term} tone="green" title={`出现 ${k.count} 次`}>
                            + {k.term}
                          </Chip>
                        ))
                      ) : (
                        <span className="muted small">没有新增关键词</span>
                      )}
                    </div>
                  </div>
                  <div className="kw-diff-side">
                    <div className="kw-diff-label danger">这一版移除（{keywords.removed.length}）</div>
                    <div className="chip-row">
                      {keywords.removed.length ? (
                        keywords.removed.map((k) => (
                          <Chip key={k.term} tone="red" title={`原版出现 ${k.count} 次`}>
                            − {k.term}
                          </Chip>
                        ))
                      ) : (
                        <span className="muted small">没有移除关键词</span>
                      )}
                    </div>
                  </div>
                </div>
              </Card>

              <Card
                title="差异"
                subtitle={`${a.title} → ${b.title}`}
                extra={<CopyButton text={diffText} label="复制差异文本" />}
              >
                {view === 'split' ? (
                  <div className="diff-split" role="table" aria-label="并排简历差异">
                    <div className="diff-split-head" role="row">
                      <span>版本 A · {a.title}</span>
                      <span>版本 B · {b.title}</span>
                    </div>
                    <div className="diff-split-body">
                      {sideRows.map((row, i) => (
                        <div className="diff-split-row" role="row" key={i}>
                          <div className={`diff-split-cell ${row.left ? `diff-${row.left.type}` : 'diff-empty'}`}>
                            <span className="diff-sign">{signOf(row.left)}</span>
                            <span className="diff-text">{row.left?.text || ' '}</span>
                          </div>
                          <div className={`diff-split-cell ${row.right ? `diff-${row.right.type}` : 'diff-empty'}`}>
                            <span className="diff-sign">{signOf(row.right)}</span>
                            <span className="diff-text">{row.right?.text || ' '}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <pre className="diff-view">
                    {diff.map((l, i) => (
                      <span key={i} className={`diff-line diff-${l.type}`}>
                        {l.type === 'add' ? '+ ' : l.type === 'del' ? '- ' : '  '}
                        {l.text || ' '}
                        {'\n'}
                      </span>
                    ))}
                  </pre>
                )}
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
