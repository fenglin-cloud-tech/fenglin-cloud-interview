import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import type { Session } from '../types';
import { answerState, transcriptMeta, transcriptSections } from '../lib/transcript';

/** 逐字稿打印视图：沿用现有 A4 打印样式，只读已入库的文字问答。 */
export function PrintTranscript() {
  const { id } = useParams();
  const ivId = Number(id);
  const [params] = useSearchParams();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .session(ivId)
      .then((s) => {
        if (!alive) return;
        setSession(s);
        setLoaded(true);
      })
      .catch(() => {
        if (!alive) return;
        setError('加载逐字稿失败');
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [ivId]);

  useEffect(() => {
    if (!loaded || error || params.get('auto') !== '1') return;
    const timer = setTimeout(() => window.print(), 600);
    return () => clearTimeout(timer);
  }, [loaded, error, params]);

  return (
    <div className="print-page">
      <div className="print-actions">
        <button type="button" className="btn btn-ink" onClick={() => window.print()}>
          打印 / 另存为 PDF
        </button>
        <a className="btn btn-ghost" href={`/interviews/${ivId}/transcript`}>
          返回逐字稿
        </a>
      </div>

      {error && <p className="muted">{error}</p>}
      {!loaded && !error && <p className="muted">正在生成打印视图…</p>}

      {session && (
        <article className="print-sheet">
          <header>
            <h1>模拟面试逐字稿</h1>
            <p className="muted">{transcriptMeta(session).join(' · ')}</p>
          </header>

          {transcriptSections(session).map((section) => {
            let base = 0;
            return (
              <section key={section.key}>
                <h2>{section.title}</h2>
                {section.turns.map((turn) => {
                  const state = answerState(turn);
                  if (turn.depth === 0) base += 1;
                  return (
                    <div key={turn.id} className="print-qa">
                      <h3>
                        {turn.depth > 0 ? `追问（${turn.focusLabel || '追问'}）` : `Q${base}`}. {turn.question}
                      </h3>
                      {state === 'answered' ? (
                        <p style={{ whiteSpace: 'pre-wrap' }}>
                          <strong>我的回答：</strong>
                          {turn.answer}
                        </p>
                      ) : (
                        <p className="muted">
                          <strong>我的回答：</strong>
                          {state === 'skipped' ? '（已跳过，未作答）' : '（未作答）'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </article>
      )}
    </div>
  );
}
