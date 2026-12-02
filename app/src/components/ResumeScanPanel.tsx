import { useMemo } from 'react';
import { keywordCounts } from '../lib/keywords';
import { Callout, Card, Chip, Progress } from './ui';

/**
 * 简历 6 秒扫描模拟。
 *
 * 纯前端、确定性规则：把第一屏约 6 行 / 420 字当作 HR 六秒内看到的范围，
 * 对比 JD 关键词、联系方式与量化结果，指出「第一眼看到什么」和「什么没进视野」。
 * 不调用模型、不落库，结果可复现。
 */

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE_RE = /(?:\+?86[-\s]?)?1[3-9]\d{9}|\b\d{3,4}[-\s]\d{7,8}\b/;
const QUANT_RE = /\d|%|％/;
const ROLE_RE = /实习|项目|开发|工程师|后端|前端|数据|产品|设计|算法|测试|运营/;

function clip(text: string, max = 54): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function hasKeyword(map: Map<string, unknown>, term: string): boolean {
  return map.has(term.trim().toLowerCase());
}

export function ResumeScanPanel({
  resumeText,
  jd,
  jobTitle,
  missingKeywords = [],
}: {
  resumeText: string;
  jd: string;
  jobTitle?: string;
  missingKeywords?: string[];
}) {
  const scan = useMemo(() => {
    const raw = (resumeText || '').trim();
    const lines = raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const visibleLines: string[] = [];
    let chars = 0;
    for (const line of lines) {
      if (visibleLines.length >= 6 || chars >= 420) break;
      visibleLines.push(line);
      chars += line.replace(/\s/g, '').length;
    }
    const visibleText = visibleLines.join('\n');
    const restText = lines.slice(visibleLines.length).join('\n');

    const jdHits = [...keywordCounts(jd || '').values()]
      .filter((hit) => hit.term.replace(/\s/g, '').length >= 2)
      .sort((a, b) => b.count - a.count || b.term.length - a.term.length)
      .slice(0, 12);
    const visibleKeys = keywordCounts(visibleText);
    const restKeys = keywordCounts(restText);
    const missed = jdHits.filter((hit) => !hasKeyword(visibleKeys, hit.term));
    const belowFold = missed.filter((hit) => hasKeyword(restKeys, hit.term));
    const absent = missed.filter((hit) => !hasKeyword(restKeys, hit.term));

    const extraMissing = (missingKeywords || [])
      .map((key) => String(key || '').trim())
      .filter(Boolean)
      .filter((key) => !visibleText.toLowerCase().includes(key.toLowerCase()))
      .slice(0, 5);

    const contactVisible = EMAIL_RE.test(visibleText) || PHONE_RE.test(visibleText);
    const quantVisible = QUANT_RE.test(visibleText);
    const quantAnywhere = QUANT_RE.test(raw);
    const roleVisible = ROLE_RE.test(visibleText);

    const visibleHits = jdHits.length - missed.length;
    let score = 32;
    score += Math.round((visibleHits / Math.max(1, jdHits.length)) * 36);
    if (contactVisible) score += 10;
    if (quantVisible) score += 10;
    if (roleVisible) score += 8;
    if (visibleLines.length < 3) score -= 10;
    score = Math.max(0, Math.min(100, score));

    const verdict =
      score >= 80
        ? '第一眼就能看出你和岗位相关'
        : score >= 60
          ? '有亮点，但关键信息埋得偏深'
          : '六秒内很难判断你匹配这个岗位';

    const issues: string[] = [];
    if (!contactVisible) issues.push('联系方式不在第一屏，HR 想联系你要往下找。');
    if (!quantVisible && quantAnywhere) issues.push('量化结果都在后半屏，第一眼看不到你的产出。');
    if (!quantVisible && !quantAnywhere) issues.push('第一屏没有任何数字，结果难以判断。');
    if (!roleVisible) issues.push('第一屏没出现岗位相关角色或项目动作。');
    if (extraMissing.length) issues.push(`JD 缺失关键词：${extraMissing.join('、')}。`);

    return {
      empty: !raw || !jd.trim(),
      visibleLines: visibleLines.slice(0, 6),
      score,
      verdict,
      visibleHits,
      jdTotal: jdHits.length,
      belowFold: belowFold.map((hit) => hit.term).slice(0, 6),
      absent: absent.map((hit) => hit.term).slice(0, 6),
      extraMissing,
      issues,
    };
  }, [resumeText, jd, missingKeywords]);

  if (scan.empty) {
    return (
      <Card title="HR 6 秒初筛模拟" subtitle="模拟 HR 只看六秒时的第一屏视野">
        <p className="muted small">先在左侧填写 JD、在中间准备简历文本，这里会自动给出六秒初筛结果。</p>
      </Card>
    );
  }

  return (
    <Card
      className="resume-scan-card"
      title="HR 6 秒初筛模拟"
      subtitle={`模拟第一屏约 6 行 / 420 字${jobTitle ? ` · 目标岗位：${jobTitle}` : ''}`}
      extra={<Chip tone={scan.score >= 80 ? 'green' : scan.score >= 60 ? 'amber' : 'red'}>{scan.score} 分</Chip>}
    >
      <Progress value={scan.score} label={scan.verdict} />
      <div className="scan-cols">
        <div>
          <div className="fb-col-title ok">第一眼看到</div>
          <ul>
            {scan.visibleLines.map((line, i) => (
              <li key={i}>{clip(line)}</li>
            ))}
          </ul>
        </div>
        <div>
          <div className="fb-col-title warn">没进视野</div>
          <ul>
            {scan.belowFold.length > 0 && (
              <li>在简历里但太靠下：{scan.belowFold.join('、')}</li>
            )}
            {scan.absent.length > 0 && <li>简历里没找到：{scan.absent.join('、')}</li>}
            {scan.extraMissing.length > 0 && <li>JD 缺口：{scan.extraMissing.join('、')}</li>}
            {scan.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
            {!scan.belowFold.length && !scan.absent.length && !scan.extraMissing.length && scan.issues.length === 0 && (
              <li>关键信息都在第一屏，保持这个排版。</li>
            )}
          </ul>
        </div>
      </div>
      <Callout tone={scan.score >= 80 ? 'ok' : 'warn'}>
        六秒内只够扫「姓名 / 最近一段经历 / 与岗位相关的关键词 / 一个数字」。把最相关的经历和结果提到第一屏，比润色长句更有效。
      </Callout>
    </Card>
  );
}
