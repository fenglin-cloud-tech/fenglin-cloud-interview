/**
 * P4 批次 A：简历投递前自检。
 *
 * 纯前端规则，不调用模型、不落库；只做可解释、可复现的硬伤检查，
 * 错别字与措辞润色仍交给现有「修改建议」。
 */
export type ResumeCheckLevel = 'block' | 'warn';

export interface ResumeCheckItem {
  id: string;
  level: ResumeCheckLevel;
  title: string;
  detail: string;
  fragment?: string;
}

export interface ResumeCheckStats {
  chars: number;
  bullets: number;
  quantified: number;
  quantRatio: number;
}

export interface ResumeCheckResult {
  items: ResumeCheckItem[];
  stats: ResumeCheckStats;
  passed: number;
  total: number;
}

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE_RE = /(?:\+?86[-\s]?)?1[3-9]\d{9}|\b\d{3,4}[-\s]\d{7,8}\b/;
const BULLET_RE = /^\s*(?:[-*•·]|\d+[.、)])\s+/;
const DATE_RE = /(?:19|20)\d{2}\s*([.\-/年])\s*\d{1,2}/g;

function clip(text: string, max = 46): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export function checkResume(content: string, opts: { missingKeywords?: string[] } = {}): ResumeCheckResult {
  const raw = content || '';
  const chars = raw.replace(/\s/g, '').length;
  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const bullets = lines.filter((line) => BULLET_RE.test(line));
  const quantifiedBullets = bullets.filter((line) => /\d|%|％/.test(line));
  const quantRatio = bullets.length ? quantifiedBullets.length / bullets.length : 0;
  const items: ResumeCheckItem[] = [];

  const push = (item: ResumeCheckItem) => items.push(item);

  if (!raw.trim()) {
    push({ id: 'empty', level: 'block', title: '简历内容为空', detail: '先粘贴或导入一份简历，再做自检。' });
  } else {
    // 1. 联系方式
    const email = raw.match(EMAIL_RE)?.[0];
    const phone = raw.match(PHONE_RE)?.[0];
    if (!email && !phone) {
      push({
        id: 'contact',
        level: 'block',
        title: '没有找到邮箱或手机号',
        detail: '简历顶部至少留一种联系方式，否则 HR 无法联系你。',
        fragment: clip(lines[0] || ''),
      });
    }

    // 2. 篇幅
    if (chars > 0 && chars < 300) {
      push({
        id: 'length-short',
        level: 'warn',
        title: `正文只有 ${chars} 字，可能撑不起一页`,
        detail: '校招简历常见 800–1500 字；先把项目与结果补具体，不要靠形容词凑。',
      });
    } else if (chars > 2600) {
      push({
        id: 'length-long',
        level: 'warn',
        title: `正文约 ${chars} 字，可能超过一页`,
        detail: '删掉重复职责与无关课程，把版面留给能证明能力的经历。',
      });
    }

    // 3. 经历条目
    if (bullets.length === 0) {
      push({
        id: 'bullets',
        level: 'warn',
        title: '没有识别到以「-」「•」或数字开头的经历条目',
        detail: '把项目/实习拆成条目，每条写「做了什么 + 结果」，会比整段文字更容易扫读。',
      });
    }

    // 4. 量化
    if (bullets.length >= 4 && quantRatio < 0.3) {
      push({
        id: 'quantify',
        level: 'warn',
        title: `带数字的经历只占 ${Math.round(quantRatio * 100)}%`,
        detail: '优先给结果补数字（提升比例、耗时、规模）；没有精确数据时写「待补充」也别编造。',
        fragment: clip(bullets.find((line) => !/\d|%|％/.test(line)) || ''),
      });
    }

    // 5. 弱动词且无结果
    const weakBullets = bullets.filter((line) => /(负责|参与|协助)/.test(line) && !/\d|%|％/.test(line));
    if (weakBullets.length >= 2) {
      push({
        id: 'weak-verb',
        level: 'warn',
        title: `有 ${weakBullets.length} 条经历只写了「负责/参与/协助」且没有结果`,
        detail: '换成具体动作与产出，例如「主导 X，把 Y 从 A 降到 B」。',
        fragment: clip(weakBullets[0]),
      });
    }

    // 6. 时间格式
    const separators = new Set<string>();
    let match: RegExpExecArray | null;
    DATE_RE.lastIndex = 0;
    while ((match = DATE_RE.exec(raw)) !== null) separators.add(match[1]);
    if (separators.size > 1) {
      push({
        id: 'date-format',
        level: 'warn',
        title: '时间格式混用',
        detail: `同一份简历里出现了 ${[...separators].join(' / ')} 等写法，统一成一种（推荐 2024.07）。`,
      });
    }

    // 7. 标点
    const punctHint = raw.match(/[，。；：、,;]{2,}|[（(]\s*[）)]/);
    if (punctHint) {
      push({
        id: 'punctuation',
        level: 'warn',
        title: '发现连续标点或空括号',
        detail: '逐处清理，避免「，，」「。。」「（）」这类排版硬伤。',
        fragment: clip(punctHint[0]),
      });
    }
    if (raw.length > 80 && raw.includes('，') && /[a-zA-Z0-9]\s*,/.test(raw)) {
      push({
        id: 'mixed-punct',
        level: 'warn',
        title: '中英文标点混用',
        detail: '中文句子用「，。；：」，英文单词之间才用半角符号。',
      });
    }

    // 8. 重复行
    const seen = new Map<string, number>();
    for (const line of lines) {
      if (line.length < 6) continue;
      const key = line.replace(/\s+/g, '');
      seen.set(key, (seen.get(key) || 0) + 1);
    }
    const duplicated = [...seen.entries()].find(([, count]) => count > 1);
    if (duplicated) {
      push({
        id: 'duplicate',
        level: 'warn',
        title: '有重复出现的条目',
        detail: '同一句话重复出现会显得没整理过，保留信息量最大的一条。',
        fragment: clip(duplicated[0]),
      });
    }

    // 9. 第一人称
    const firstPerson = (raw.match(/我/g) || []).length;
    if (firstPerson > 10) {
      push({
        id: 'first-person',
        level: 'warn',
        title: `「我」出现了 ${firstPerson} 次`,
        detail: '简历默认主语是本人，删掉多余的「我」，把空间留给动作和结果。',
      });
    }

    // 10. 缺失关键词（来自最近的 JD 诊断）
    const missing = (opts.missingKeywords || []).filter(Boolean).slice(0, 5);
    if (missing.length) {
      push({
        id: 'keywords',
        level: 'warn',
        title: `目标 JD 还缺 ${missing.length} 个关键词`,
        detail: `缺失：${missing.join('、')}。只补真实做过的，不要直接堆词。`,
      });
    }
  }

  items.sort((a, b) => (a.level === b.level ? 0 : a.level === 'block' ? -1 : 1));

  const total = 11;
  return {
    items,
    stats: { chars, bullets: bullets.length, quantified: quantifiedBullets.length, quantRatio },
    passed: Math.max(0, total - new Set(items.map((item) => item.id)).size),
    total,
  };
}
