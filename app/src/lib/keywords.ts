/**
 * 简历关键词提取：用浏览器内置的 Intl.Segmenter 做中英文分词，
 * 只用于对比两版简历的「新增 / 移除」关键词，不参与打分或模型调用。
 */

export interface KeywordHit {
  term: string;
  count: number;
}

const STOP = new Set([
  '的', '了', '和', '与', '及', '在', '是', '有', '对', '为', '我', '我们', '他们', '你', '你们',
  '这', '那', '一个', '一些', '以及', '并且', '而且', '或者', '如果', '因为', '所以', '但是',
  '通过', '使用', '利用', '进行', '完成', '负责', '参与', '相关', '工作', '项目', '经历',
  '公司', '团队', '时间', '内容', '方面', '情况', '可以', '能够', '具备', '熟悉', '掌握', '了解',
  '良好', '优秀', '能力', '经验', '要求', '岗位', '职责', '任职', '加分', '优先', '以上',
  '以下', '其他', '包括', '等', '等等', '根据', '主要', '其中', '同时', '已经', '目前', '多',
  '个', '名', '位', '项', '次', '年', '月', '日', '届', '本科', '硕士', '博士', '专业', '课程',
  '姓名', '电话', '邮箱', '地址', '教育', '背景', '技能', '证书', '自我', '评价', '实习',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'has', 'are', 'was', 'were',
  'you', 'your', 'our', 'their', 'will', 'can', 'not', 'but', 'all', 'any', 'use', 'using',
  'used', 'work', 'team', 'project', 'experience', 'ability', 'skills', 'skill', 'related',
  'responsible', 'participated', 'completed', 'including', 'etc', 'other', 'more', 'than',
  'about', 'into', 'over', 'also', 'such', 'per', 'via', 'www', 'com',
]);

interface SegmentLike {
  segment: string;
  isWordLike?: boolean;
}

interface SegmenterLike {
  segment(input: string): Iterable<SegmentLike>;
}

function segmenter(): SegmenterLike | null {
  const ctor = (Intl as unknown as { Segmenter?: new (locale: string, opts: { granularity: string }) => SegmenterLike })
    .Segmenter;
  if (!ctor) return null;
  try {
    return new ctor('zh-CN', { granularity: 'word' });
  } catch {
    return null;
  }
}

const SEG = segmenter();

function rawWords(text: string): string[] {
  if (SEG) {
    const out: string[] = [];
    for (const part of SEG.segment(text)) {
      if (part.isWordLike === false) continue;
      const word = part.segment.trim();
      if (word) out.push(word);
    }
    return out;
  }
  return text.split(/[^\p{L}\p{N}+#.]+/u).filter(Boolean);
}

function keywordKey(word: string): string | null {
  const term = word.trim().replace(/^[-*·•\d.、)）\s]+/, '');
  if (!term) return null;
  if (/^\d+(?:\.\d+)?$/.test(term)) return null;
  const lower = term.toLowerCase();
  if (STOP.has(lower)) return null;
  const cjk = (term.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (term.match(/[A-Za-z]/g) || []).length;
  // 单个汉字信息量太低；纯中文至少 2 字，英文/技术词至少 2 个字符。
  if (cjk && term.length < 2) return null;
  if (!cjk && latin < 2) return null;
  if (term.length > 24) return null;
  return lower;
}

/** 统计一段文字里的关键词出现次数，保留首次出现的原始写法。 */
export function keywordCounts(text: string): Map<string, KeywordHit> {
  const map = new Map<string, KeywordHit>();
  for (const word of rawWords(text)) {
    const key = keywordKey(word);
    if (!key) continue;
    const hit = map.get(key);
    if (hit) hit.count += 1;
    else map.set(key, { term: word.trim(), count: 1 });
  }
  return map;
}

export interface KeywordDiff {
  added: KeywordHit[];
  removed: KeywordHit[];
}

function sortHits(list: KeywordHit[]): KeywordHit[] {
  return [...list].sort((a, b) => b.count - a.count || b.term.length - a.term.length || a.term.localeCompare(b.term));
}

/** A → B 的关键词变化：B 有而 A 没有算新增，A 有而 B 没有算移除。 */
export function keywordDiff(aText: string, bText: string): KeywordDiff {
  const a = keywordCounts(aText);
  const b = keywordCounts(bText);
  const added: KeywordHit[] = [];
  const removed: KeywordHit[] = [];
  for (const [key, hit] of b) if (!a.has(key)) added.push(hit);
  for (const [key, hit] of a) if (!b.has(key)) removed.push(hit);
  return { added: sortHits(added).slice(0, 40), removed: sortHits(removed).slice(0, 40) };
}
