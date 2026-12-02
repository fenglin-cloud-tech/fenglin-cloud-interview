/**
 * 批量 JD 导入：把一段粘贴文本切成多份 JD，做规范化去重与标题/公司推断。
 * 纯规则实现，不调用模型；切分结果只用于建岗位，质量由后续匹配打分体现。
 */

export interface ParsedJd {
  title: string;
  company: string;
  jd: string;
  fingerprint: string;
}

export interface SplitResult {
  blocks: ParsedJd[];
  duplicates: number;
  skipped: number;
}

const SECTION_RE = /(岗位职责|职位描述|工作职责|岗位描述|任职要求|岗位要求|职位要求|工作内容|你将负责|我们希望|responsibilities|requirements|qualifications|what you.{0,8}do)/i;
const TITLE_MARKER_RE = /^(?:#{1,3}\s*)?(?:JD|岗位|职位)\s*[一二三四五六七八九十\d]+\s*[:：.、]?/i;
const SEPARATOR_RE = /^\s*(?:-{3,}|={3,}|\*{3,})\s*$/;

export function fingerprint(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[，。；：、,.!?！？;:()（）[\]【】<>《》"'“”‘’]/g, '');
}

function isTitleCandidate(line: string): boolean {
  const text = line.trim();
  if (!text || text.length > 48) return false;
  if (SECTION_RE.test(text)) return false;
  if (/^[-*•·\d]/.test(text) && !TITLE_MARKER_RE.test(text)) return false;
  return true;
}

function looksLikeJdStart(lines: string[], index: number): boolean {
  const line = lines[index];
  if (!isTitleCandidate(line)) return false;
  const window = lines.slice(index + 1, index + 8).join('\n');
  return SECTION_RE.test(window);
}

function flush(buffer: string[], out: string[]): void {
  const text = buffer.join('\n').trim();
  if (text.length >= 30) out.push(text);
  buffer.length = 0;
}

function splitByRules(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const lines = normalized.split('\n');
  const out: string[] = [];
  let buffer: string[] = [];
  let seenSection = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (SEPARATOR_RE.test(trimmed)) {
      flush(buffer, out);
      seenSection = 0;
      continue;
    }

    const marker = TITLE_MARKER_RE.test(trimmed);
    const current = buffer.join('\n').trim();
    const titleBoundary =
      marker && current.length > 0 && (current.length >= 60 || seenSection >= 1);
    const heuristicBoundary =
      !marker &&
      current.length >= 120 &&
      seenSection >= 2 &&
      looksLikeJdStart(lines, i);
    if (titleBoundary || heuristicBoundary) {
      flush(buffer, out);
      seenSection = 0;
    }

    buffer.push(line);
    if (SECTION_RE.test(trimmed)) seenSection += 1;
  }
  flush(buffer, out);
  return out;
}

/** 无显式分隔时，用 2 个以上空行作为强分隔；单空行仍视为 JD 内部段落。 */
function splitByBlankBlocks(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n\s*\n+/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 30);
}

function parseTitleAndCompany(block: string, index: number): { title: string; company: string } {
  const lines = block
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const first = lines[0] || '';
  let title = first
    .replace(/^#{1,6}\s*/, '')
    .replace(/^\d+[.、)]\s*/, '')
    .replace(TITLE_MARKER_RE, '')
    .replace(/^[【\[（(]\s*|\s*[】\]）)]$/g, '')
    .trim();
  if (!title) title = `未命名岗位 ${index + 1}`;
  if (title.length > 80) title = `${title.slice(0, 78)}…`;

  const companyMatch = block.match(/(?:公司|企业|单位)\s*[:：]\s*([^\n]{2,40})/);
  let company = companyMatch ? companyMatch[1].trim() : '';
  // 「腾讯 - Java 后端实习」这类首行：左侧短且不像职责句，右侧像岗位名时拆出公司。
  if (!company) {
    const m = title.match(/^(.{2,20}?)\s*[-–—|｜]\s*(.{2,60})$/);
    if (m && !SECTION_RE.test(m[1])) {
      company = m[1].trim();
      title = m[2].trim();
    }
  }
  return { title, company };
}

export function splitJds(text: string, max = 8): { result: SplitResult; truncated: boolean } {
  let blocks = splitByRules(text);
  if (blocks.length <= 1) {
    const byBlank = splitByBlankBlocks(text);
    if (byBlank.length > blocks.length) blocks = byBlank;
  }

  const seen = new Set<string>();
  const parsed: ParsedJd[] = [];
  let duplicates = 0;
  let skipped = 0;
  let truncated = false;

  for (const block of blocks) {
    const fp = fingerprint(block);
    if (!fp || fp.length < 20) {
      skipped += 1;
      continue;
    }
    if (seen.has(fp)) {
      duplicates += 1;
      continue;
    }
    seen.add(fp);
    if (parsed.length >= max) {
      truncated = true;
      break;
    }
    const { title, company } = parseTitleAndCompany(block, parsed.length);
    parsed.push({ title, company, jd: block, fingerprint: fp });
  }

  return { result: { blocks: parsed, duplicates, skipped }, truncated };
}
