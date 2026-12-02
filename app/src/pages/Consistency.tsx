import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useApp } from '../state';
import type { ConsistencyData, ConsistencyIssue } from '../types';
import { Button, Callout, Card, Chip, EmptyState, ErrorState, PageHeader, PageSkeleton } from '../components/ui';

/** 数据一致性自检：查出孤儿关联、有面试无投递等问题，可逐条修正或忽略。 */
export function Consistency() {
  const { toast } = useApp();
  const [data, setData] = useState<ConsistencyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState('');

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .consistency()
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const fix = async (issue: ConsistencyIssue) => {
    setBusyKey(issue.key);
    try {
      const result = await api.fixConsistency(issue.key);
      toast(result.message || '已修正', 'ok');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '修正失败', 'err');
    } finally {
      setBusyKey('');
    }
  };

  const ignore = async (issue: ConsistencyIssue) => {
    setBusyKey(issue.key);
    try {
      await api.ignoreConsistency(issue.key);
      toast('已忽略，不再提示这条', 'ok');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '忽略失败', 'err');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="求职管理 · 数据自检"
        title="数据一致性自检"
        desc="检查有面试但没投递、简历版本指向已删除简历、题库关联岗位丢失这类不一致；每条都可以修正或忽略。"
      />

      {loading && <PageSkeleton />}
      {error && !loading && <ErrorState message={error} onRetry={load} />}

      {!loading && !error && data && (
        <>
          <Callout tone={data.total ? (data.errors ? 'warn' : 'info') : 'ok'}>
            {data.total
              ? `发现 ${data.total} 条不一致（${data.errors} 条较严重、${data.warnings} 条提醒）${data.ignored ? `，已忽略 ${data.ignored} 条` : ''}。`
              : `没有发现新的不一致${data.ignored ? `，已忽略 ${data.ignored} 条` : ''}。`}
          </Callout>

          <Card
            title="检查结果"
            subtitle="修正只会动这一条关联，不会删除你的面试、复盘或简历正文"
            extra={
              <div className="row gap-8">
                <Chip tone={data.errors ? 'red' : 'green'}>严重 {data.errors}</Chip>
                <Chip tone="amber">提醒 {data.warnings}</Chip>
                <Button onClick={load}>重新检查</Button>
              </div>
            }
          >
            {data.items.length === 0 ? (
              <EmptyState title="数据是干净的" desc="没有发现新的不一致；被忽略的问题不会再次出现。" />
            ) : (
              <ul className="consistency-issues">
                {data.items.map((issue) => (
                  <li key={issue.key}>
                    <div>
                      <Chip tone={issue.severity === 'error' ? 'red' : 'amber'}>
                        {issue.severity === 'error' ? '严重' : '提醒'}
                      </Chip>
                      <span className="consistency-message">{issue.message}</span>
                    </div>
                    <span className="row gap-8">
                      <Button
                        size="sm"
                        variant="primary"
                        loading={busyKey === issue.key}
                        onClick={() => void fix(issue)}
                      >
                        修正
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busyKey === issue.key} onClick={() => void ignore(issue)}>
                        忽略
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
