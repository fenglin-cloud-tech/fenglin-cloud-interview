import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import type { Session } from '../types';
import { answerState, transcriptMeta, transcriptSections, transcriptText } from '../lib/transcript';
import { copyText, openPrintView } from '../lib/download';
import { useApp } from '../state';
import { Button, Card, Chip, ErrorState, PageHeader, PageSkeleton } from '../components/ui';

/**
 * 逐字稿视图：把已入库的题目与回答按轮次拼成一份完整记录。
 * 只读，不涉及音频；跳过与未作答题目标注清楚，复制与打印共用同一份文本结构。
 */
export function Transcript() {
  const { id } = useParams();
  const ivId = Number(id);
  const navigate = useNavigate();
  const { toast } = useApp();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creatingReview, setCreatingReview] = useState(false);

  useEffect(() => {
    let alive = true;
    setSession(null);
    setError(null);
    api
      .session(ivId)
      .then((s) => {
        if (alive) setSession(s);
      })
      .catch((e) => {
        if (alive) setError(e instanceof ApiError ? e.message : '加载面试失败');
      });
    return () => {
      alive = false;
    };
  }, [ivId]);

  const makeReview = async (includeFollowups = false) => {
    setCreatingReview(true);
    try {
      const { created } = await api.reviewFromInterview(ivId, includeFollowups);
      toast(`已生成 ${created} 条复盘草稿${includeFollowups ? '（含追问）' : ''}，去补改进点`, 'ok');
      navigate('/reviews');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '生成失败', 'err');
    } finally {
      setCreatingReview(false);
    }
  };

  const copyAll = async () => {
    if (!session) return;
    const ok = await copyText(transcriptText(session));
    toast(ok ? '逐字稿已复制到剪贴板' : '复制失败，请手动选择文本复制', ok ? 'ok' : 'err');
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="复盘 · 逐字稿"
        title="这一场，你说了什么"
        desc="按轮次还原题目与回答，追问单独标出；跳过或未作答的题目会如实标注。逐字稿只读取已保存的文字，不含音频。"
        actions={
          session ? (
            <>
              <Button onClick={() => void copyAll()}>复制全文</Button>
              <Button onClick={() => openPrintView(`/print/transcript/${ivId}`)}>打印 / 另存为 PDF</Button>
            </>
          ) : undefined
        }
      />

      {error && <ErrorState message={error} onRetry={() => window.location.reload()} />}
      {!error && !session && <PageSkeleton variant="cards" label="正在整理逐字稿" />}

      {session && (
        <>
          <Card paper>
            <div className="row gap-8 wrap">
              {transcriptMeta(session).map((m) => (
                <span key={m} className="muted small">
                  {m}
                </span>
              ))}
            </div>
            <div className="row gap-8 wrap" style={{ marginTop: 12 }}>
              <Button size="sm" variant="ink" onClick={() => void makeReview()} loading={creatingReview}>
                生成复盘草稿
              </Button>
              <Button size="sm" onClick={() => void makeReview(true)} disabled={creatingReview}>
                含追问一起生成
              </Button>
              <Link className="btn btn-ghost" to={`/interviews/${ivId}/report`}>
                查看报告
              </Link>
            </div>
            <p className="muted small" style={{ marginTop: 8 }}>
              复盘会复用现有「生成复盘」流程：把题目、回答与反馈要点写成草稿，补完改进点后进入题库。
            </p>
          </Card>

          {transcriptSections(session).map((section) => {
            let base = 0;
            return (
              <Card key={section.key} title={section.title}>
                {section.turns.map((turn) => {
                  const state = answerState(turn);
                  if (turn.depth === 0) base += 1;
                  return (
                    <div
                      key={turn.id}
                      style={{
                        marginLeft: turn.depth > 0 ? 20 : 0,
                        padding: '12px 0',
                        borderTop: '1px solid var(--line, #e8e2d6)',
                      }}
                    >
                      <div className="row gap-8 wrap">
                        <strong>{turn.depth > 0 ? '追问' : `Q${base}`}</strong>
                        {turn.depth > 0 && <Chip tone="blue">{turn.focusLabel || '追问'}</Chip>}
                        {state === 'skipped' && <Chip tone="amber">已跳过</Chip>}
                        {state === 'pending' && <Chip tone="default">未作答</Chip>}
                        {typeof turn.score === 'number' && <span className="muted small">得分 {turn.score}</span>}
                      </div>
                      <p style={{ margin: '8px 0 6px', fontWeight: 600 }}>{turn.question}</p>
                      {state === 'answered' ? (
                        <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{turn.answer}</p>
                      ) : (
                        <p className="muted small" style={{ margin: 0 }}>
                          {state === 'skipped' ? '这道题已跳过，没有作答记录。' : '这道题还没有作答记录。'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}
