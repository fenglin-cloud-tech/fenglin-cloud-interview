import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import type { JobBrief } from '../types';
import { formatDateTime } from '../lib/format';

const COVER_LABEL: Record<string, string> = {
  covered: '已覆盖',
  partial: '部分覆盖',
  missing: '缺失',
};

const PRIORITY_LABEL: Record<number, string> = { 0: '普通', 1: '高优先', 2: '紧急' };

/** P4 批次 A：面试前速览卡，一页 A4，只读聚合，无外链与脚本。 */
export function PrintBrief() {
  const { id } = useParams();
  const jobId = Number(id);
  const [params] = useSearchParams();
  const [data, setData] = useState<JobBrief | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .jobBrief(jobId)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setLoaded(true);
      })
      .catch(() => {
        if (!alive) return;
        setError('加载速览卡失败，请确认岗位仍然存在');
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [jobId]);

  useEffect(() => {
    if (!loaded || error || params.get('auto') !== '1') return;
    const timer = setTimeout(() => window.print(), 600);
    return () => clearTimeout(timer);
  }, [loaded, error, params]);

  const job = data?.job;

  return (
    <div className="print-page">
      <div className="print-actions">
        <button type="button" className="btn btn-ink" onClick={() => window.print()}>
          打印 / 另存为 PDF
        </button>
        <a className="btn btn-ghost" href={`/jobs/${jobId}/skills`}>
          返回技能图谱
        </a>
      </div>

      {error && <p className="muted">{error}</p>}
      {!loaded && !error && <p className="muted">正在汇总岗位数据…</p>}

      {data && job && (
        <article className="print-sheet">
          <header>
            <h1>面试前速览卡</h1>
            <p className="muted">
              {job.company || '未填写公司'} · {job.title} · 生成于 {formatDateTime(data.generatedAt)}
            </p>
          </header>

          <section>
            <h2>岗位速览</h2>
            <p>
              地点：{job.location || '未填'}　薪资：{job.salary_range || '未填'}　截止：{job.deadline || '未填'}　
              优先级：{PRIORITY_LABEL[job.priority] || '普通'}　状态：
              {job.status === 'open' ? '开放中' : job.status === 'paused' ? '已暂停' : '已关闭'}
            </p>
            {data.resume && <p className="muted">对照简历：#{data.resume.id} {data.resume.title}</p>}
            {data.jdAnalysis ? (
              <p>
                JD 匹配度：<strong>{data.jdAnalysis.score}</strong> 分
                {data.jdAnalysis.verdict ? ` — ${data.jdAnalysis.verdict}` : ''}
                {data.jdAnalysis.missingKeywords.length
                  ? `；缺失关键词：${data.jdAnalysis.missingKeywords.join('、')}`
                  : '；关键词无缺失'}
              </p>
            ) : (
              <p className="muted">还没有这份简历对该岗位的 JD 诊断，可以先去「简历优化」做一次匹配。</p>
            )}
          </section>

          <section>
            <h2>硬技能与简历覆盖</h2>
            {data.coverage.items.length ? (
              <table>
                <thead>
                  <tr>
                    <th>技能</th>
                    <th>权重</th>
                    <th>覆盖</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {data.coverage.items.slice(0, 8).map((item) => (
                    <tr key={item.skill}>
                      <td>{item.skill}</td>
                      <td>{item.weight}</td>
                      <td>{COVER_LABEL[item.status] || item.status}</td>
                      <td>{item.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted">还没有技能标签。到「技能图谱」提取一次，就能在这里看到硬要求与覆盖情况。</p>
            )}
            {data.coverage.items.length > 0 && <p className="muted">加权覆盖率：{data.coverage.percent}%</p>}
          </section>

          <section>
            <h2>我的高频薄弱题</h2>
            {data.weakBank.length ? (
              <ul>
                {data.weakBank.map((item) => (
                  <li key={item.id}>
                    [{item.category}] {item.question}
                    {item.last_score != null ? `（上次 ${item.last_score} 分）` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">题库里还没有该岗位的薄弱题；面试后把答不好的题加入题库即可沉淀。</p>
            )}
          </section>

          <section>
            <h2>上一场报告的改进点</h2>
            {data.latestReport ? (
              <>
                <p className="muted">
                  最近一场：{formatDateTime(data.latestReport.startedAt)} · 总分 {data.latestReport.overallScore ?? '—'}
                </p>
                {data.latestReport.weaknesses.length > 0 && (
                  <ul>
                    {data.latestReport.weaknesses.slice(0, 4).map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
                {data.latestReport.reviewPoints.length > 0 && (
                  <>
                    <h3>建议复习点</h3>
                    <ul>
                      {data.latestReport.reviewPoints.slice(0, 4).map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            ) : (
              <p className="muted">这个岗位还没有已完成的面试报告。先练一场，速览卡会自动带上改进点。</p>
            )}
          </section>

          <section>
            <h2>30 秒开场提纲</h2>
            <ul>
              {data.intro.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {data.experiences.length > 0 && (
              <p className="muted">
                可用素材：{data.experiences.map((e) => e.title).join('、')}（完整自我介绍请到「自我介绍」生成）
              </p>
            )}
          </section>

          <footer className="muted">
            本页由「丰麟云面」根据当前实例数据在本机生成，不包含外部链接与脚本。
          </footer>
        </article>
      )}
    </div>
  );
}
