import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, nowIso } from '../db.js';
import { env, hasApiKey } from '../env.js';
import { chatJSON, LlmError, type LlmMeta } from '../llm.js';
import { localJdMatch } from '../fallback.js';
import {
  feedbackSchema,
  iterateSchema,
  jdMatchSchema,
  polishSchema,
  resumeImageSchema,
  rewriteSchema,
  suggestionSchema,
} from '../schemas.js';
import type { JdMatchResult, RewriteResult, SuggestionResult } from '../schemas.js';
import {
  iteratePrompt,
  jdMatchPrompt,
  jdRewritePrompt,
  detectJdLanguage,
  polishPrompt,
  resumeImagePrompt,
  reviewCoachPrompt,
  suggestionsPrompt,
} from '../prompts.js';
import { HttpError, ah, str } from '../util.js';
import { createAiJob, failAiJob, finishAiJob, getAiJob } from '../ai-jobs.js';

export const aiRouter = Router();

function requireText(value: unknown, field: string, min = 20, max = 20000): string {
  const text = str(value, max).trim();
  if (text.length < min) throw new HttpError(400, `${field}太短，至少需要 ${min} 个字，请补充后再试`);
  return text;
}

/** 常见「把做过的事说大」的词：简历原文没有就不允许出现在改写里。 */
const REWRITE_RISKY_TERMS = [
  '微服务', '容器化', '分布式', '高并发', '架构', '主导', '牵头', '搭建', '从0到1', '0到1', '设计',
];

const REWRITE_EN_STOP = new Set([
  'and', 'the', 'for', 'with', 'from', 'that', 'this', 'have', 'has', 'are', 'was', 'were', 'you', 'your',
  'our', 'their', 'will', 'can', 'not', 'but', 'all', 'any', 'use', 'used', 'using', 'more', 'than',
  'into', 'over', 'also', 'such', 'per', 'via', 'to', 'of', 'in', 'on', 'at', 'by', 'as', 'is', 'it',
]);

/**
 * 事实护栏：改写结果不能出现简历里没有的数字，也不能凭空多出英文技术词。
 * 中文新名词很难完全自动识别，因此前端仍要求用户逐条勾选确认。
 */
function introducesNewFacts(original: string, replacement: string, resumeText: string, language: 'zh' | 'en'): boolean {
  const numbers = replacement.match(/\d+(?:\.\d+)?/g) || [];
  for (const n of numbers) {
    if (!resumeText.includes(n) && !original.includes(n)) return true;
  }
  if (language === 'zh') {
    for (const term of REWRITE_RISKY_TERMS) {
      if (replacement.includes(term) && !resumeText.includes(term) && !original.includes(term)) return true;
    }
    const haystack = resumeText.toLowerCase();
    const latin = replacement.match(/[A-Za-z][A-Za-z0-9+#.\-]{1,}/g) || [];
    for (const word of latin) {
      const key = word.toLowerCase();
      if (!REWRITE_EN_STOP.has(key) && !haystack.includes(key)) return true;
    }
  }
  return false;
}

function cleanRewriteSuggestions(
  list: RewriteResult['suggestions'],
  resumeText: string,
  language: 'zh' | 'en',
): RewriteResult['suggestions'] {
  const seen = new Set<string>();
  return list
    .map((s) => ({ ...s, original: s.original.trim(), replacement: s.replacement.trim() }))
    .filter((s) => {
      if (!s.original || !s.replacement) return false;
      if (s.original === s.replacement) return false;
      if (!resumeText.includes(s.original)) return false;
      if (seen.has(s.original)) return false;
      if (introducesNewFacts(s.original, s.replacement, resumeText, language)) return false;
      seen.add(s.original);
      return true;
    });
}

aiRouter.get('/ai/status', (_req, res) => {
  res.json({ configured: hasApiKey() });
});

/* 简历优化建议：模型调用通常 30-45s，超过平台网关 30s 上限，改为异步任务 + 轮询 */
aiRouter.post(
  '/ai/suggestions',
  ah(async (req, res) => {
    const resumeText = requireText(req.body?.resumeText, '简历内容');
    const jobTitle = str(req.body?.jobTitle, 120).trim();
    const jobId = randomUUID();
    createAiJob(jobId, 'suggestion', { jobTitle });

    // 先回 202，让每个 HTTP 请求都远低于网关 30s 上限；模型在后台继续跑
    res.status(202).json({ jobId, status: 'pending' });

    void (async () => {
      try {
        const { data, meta } = await chatJSON(suggestionSchema, suggestionsPrompt(resumeText, jobTitle), {
          tag: 'suggestions',
          temperature: 0.4,
          maxTokens: 2600,
        });
        finishAiJob(jobId, { result: data, meta });
      } catch (err) {
        const e = err as LlmError;
        failAiJob(jobId, {
          code: e.code || 'LLM_FAILED',
          message: e.code === 'NO_KEY' ? '服务端未配置智谱 API Key，暂时无法生成建议' : 'AI 暂时无法给出建议，请稍后重试',
          detail: e.detail,
        });
      }
    })();
  }),
);

aiRouter.get(
  '/ai/suggestions/:jobId',
  ah(async (req, res) => {
    const job = getAiJob<{ result: SuggestionResult; meta: LlmMeta }>(String(req.params.jobId));
    if (!job || job.kind !== 'suggestion') throw new HttpError(404, '建议任务不存在或已过期，请重新生成');
    if (job.status === 'pending') {
      res.json({ status: 'pending' });
      return;
    }
    if (job.status === 'error') {
      res.json({ status: 'error', error: job.error });
      return;
    }
    res.json({ status: 'done', result: job.result?.result, meta: job.result?.meta });
  }),
);

/* 按 JD 改写：异步任务；模型只重排简历已有事实，original 必须能在简历中逐字定位。 */
aiRouter.post(
  '/ai/jd-rewrite',
  ah(async (req, res) => {
    const resumeText = requireText(req.body?.resumeText, '简历内容');
    const jd = requireText(req.body?.jd, 'JD 内容', 30);
    const jobTitle = str(req.body?.jobTitle, 120).trim();
    const rawMissing = Array.isArray(req.body?.missingKeywords) ? req.body.missingKeywords : [];
    const missingKeywords = rawMissing
      .map((k: unknown) => str(k, 60).trim())
      .filter(Boolean)
      .slice(0, 12);
    const language: 'zh' | 'en' =
      req.body?.language === 'en' ? 'en' : req.body?.language === 'zh' ? 'zh' : detectJdLanguage(jd);
    const jobId = randomUUID();
    createAiJob(jobId, 'jd-rewrite', { jobTitle, language });
    res.status(202).json({ jobId, status: 'pending' });

    void (async () => {
      try {
        const basePrompt = jdRewritePrompt({ resumeText, jd, jobTitle, missingKeywords, language });
        const { data, meta } = await chatJSON(rewriteSchema, basePrompt, {
          tag: 'jd-rewrite',
          temperature: 0.2,
          maxTokens: 3200,
        });
        let suggestions = cleanRewriteSuggestions(data.suggestions, resumeText, language).slice(0, 5);

        // 模型偶尔只给 1-2 条。补一次「只补不重复」的请求，尽量凑到 3 条以上。
        if (suggestions.length > 0 && suggestions.length < 3) {
          try {
            const more = await chatJSON(
              rewriteSchema,
              [
                ...basePrompt,
                { role: 'assistant', content: JSON.stringify({ suggestions }) },
                {
                  role: 'user',
                  content: `以上 ${suggestions.length} 条已通过校验。请再补充 ${
                    3 - suggestions.length
                  } 条不同的改写，不要重复这些 original：${suggestions
                    .map((s) => `「${s.original}」`)
                    .join('、')}。同样只能重排简历已有事实，并只输出 JSON 对象。`,
                },
              ],
              { tag: 'jd-rewrite-fill', temperature: 0.25, maxTokens: 2200 },
            );
            suggestions = cleanRewriteSuggestions([...suggestions, ...more.data.suggestions], resumeText, language).slice(0, 5);
          } catch {
            // 补充失败不阻塞，已通过的条目仍然可用。
          }
        }

        if (!suggestions.length) {
          throw new LlmError('SCHEMA', '模型没有给出能在简历中逐字定位的原文片段');
        }
        const result: RewriteResult = { suggestions };
        finishAiJob(jobId, { result, meta });
      } catch (err) {
        const e = err as LlmError;
        failAiJob(jobId, {
          code: e.code || 'LLM_FAILED',
          message:
            e.code === 'NO_KEY'
              ? '服务端未配置智谱 API Key，暂时无法按 JD 改写'
              : e.code === 'SCHEMA'
                ? '生成的改写没有通过事实校验（可能包含简历中没有的经历、技术或数字），已全部拦截。请补充原文或重试'
                : 'AI 暂时无法生成改写方案，请稍后重试',
          detail: e.detail,
        });
      }
    })();
  }),
);

aiRouter.get(
  '/ai/jd-rewrite/:jobId',
  ah(async (req, res) => {
    const job = getAiJob<{ result: RewriteResult; meta: LlmMeta }>(String(req.params.jobId));
    if (!job || job.kind !== 'jd-rewrite') throw new HttpError(404, '改写任务不存在或已过期，请重新生成');
    if (job.status === 'pending') {
      res.json({ status: 'pending' });
      return;
    }
    if (job.status === 'error') {
      res.json({ status: 'error', error: job.error });
      return;
    }
    res.json({ status: 'done', result: job.result?.result, meta: job.result?.meta });
  }),
);

/* JD 匹配：失败时降级为本地关键词比对，并明确标注 */
aiRouter.post(
  '/ai/jd-match',
  ah(async (req, res) => {
    const resumeText = requireText(req.body?.resumeText, '简历内容');
    const jd = requireText(req.body?.jd, 'JD 内容', 30);
    // P4 批次 C：显式传 language 时以用户选择为准，否则按 JD 语言自动判定。
    const language: 'zh' | 'en' =
      req.body?.language === 'en' ? 'en' : req.body?.language === 'zh' ? 'zh' : detectJdLanguage(jd);
    let result: JdMatchResult;
    let meta: LlmMeta;
    try {
      const out = await chatJSON(jdMatchSchema, jdMatchPrompt(resumeText, jd, language), {
        tag: 'jd-match',
        temperature: 0.3,
        maxTokens: 2200,
      });
      result = out.data;
      meta = out.meta;
    } catch (err) {
      const e = err as LlmError;
      const local = localJdMatch(resumeText, jd, language);
      result = local;
      meta = { source: 'local', note: `模型不可用（${e.code || 'ERROR'}），已改用本地关键词比对` };
    }
    let savedId: number | null = null;
    const resumeId = req.body?.resumeId ? Number(req.body.resumeId) : null;
    if (resumeId) {
      const info = db
        .prepare('INSERT INTO jd_analysis (resume_id, job_id, jd, score, result_json, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(
          resumeId,
          req.body?.jobId ? Number(req.body.jobId) : null,
          jd,
          Math.round(result.score),
          JSON.stringify(result),
          meta.source === 'local' ? 'local' : 'llm',
          nowIso(),
        );
      savedId = Number(info.lastInsertRowid);
    }
    res.json({ result, meta, savedId });
  }),
);

aiRouter.get('/jd-analyses', (req, res) => {
  const resumeId = req.query.resumeId ? Number(req.query.resumeId) : null;
  const cursor = req.query.cursor ? Number(req.query.cursor) : null;
  const limitRaw = req.query.limit ? Number(req.query.limit) : 20;
  const limit = Number.isInteger(limitRaw) ? Math.min(100, Math.max(1, limitRaw)) : 20;
  const conds: string[] = [];
  const params: unknown[] = [];
  if (resumeId) {
    conds.push('resume_id = ?');
    params.push(resumeId);
  }
  if (cursor) {
    conds.push('id < ?');
    params.push(cursor);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM jd_analysis ${where} ORDER BY id DESC LIMIT ?`).all(...params, limit);
  const nextCursor = rows.length === limit ? (rows[rows.length - 1] as { id: number }).id : null;
  res.json({
    nextCursor,
    analyses: (rows as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      resume_id: r.resume_id,
      job_id: r.job_id,
      jd: r.jd,
      score: r.score,
      source: r.source,
      created_at: r.created_at,
      result: JSON.parse(String(r.result_json)),
    })),
  });
});

/* 对话式迭代 */
aiRouter.post(
  '/ai/iterate',
  ah(async (req, res) => {
    const resumeText = requireText(req.body?.resumeText, '简历内容');
    const currentResume = str(req.body?.currentResume, 20000).trim() || resumeText;
    const jobTitle = str(req.body?.jobTitle, 120).trim();
    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const messages = rawMessages
      .filter((m: unknown): m is { role: string; content: string } => {
        const mm = m as { role?: unknown; content?: unknown };
        return !!mm && typeof mm.content === 'string' && (mm.role === 'user' || mm.role === 'assistant');
      })
      .slice(-8)
      .map((m: { role: string; content: string }) => ({
        role: m.role as 'user' | 'assistant',
        content: str(m.content, 6000),
      }));
    if (!messages.length) throw new HttpError(400, '请先输入你的修改要求');
    try {
      const { data, meta } = await chatJSON(
        iterateSchema,
        iteratePrompt({ resumeText, currentResume, jobTitle, messages }),
        { tag: 'iterate', temperature: 0.5, maxTokens: 3000 },
      );
      res.json({ result: data, meta });
    } catch (err) {
      const e = err as LlmError;
      throw new HttpError(
        503,
        e.code === 'NO_KEY' ? '服务端未配置智谱 API Key，暂时无法迭代' : 'AI 迭代暂时不可用，请稍后重试',
        e.code || 'LLM_FAILED',
        e.detail,
      );
    }
  }),
);

/* 新手初稿润色 */
aiRouter.post(
  '/ai/polish',
  ah(async (req, res) => {
    const markdown = requireText(req.body?.markdown, '初稿内容');
    const jobTitle = str(req.body?.jobTitle, 120).trim();
    try {
      const { data, meta } = await chatJSON(polishSchema, polishPrompt(markdown, jobTitle), {
        tag: 'polish',
        temperature: 0.4,
        maxTokens: 3000,
      });
      res.json({ result: data, meta });
    } catch (err) {
      const e = err as LlmError;
      const fallback = { resume: markdown, notes: ['AI 润色不可用，已保留你的初稿；可直接继续人工修改。'] };
      res.json({
        result: fallback,
        meta: { source: 'local', note: `模型不可用（${e.code || 'ERROR'}），已保留初稿` },
      });
    }
  }),
);

/* 复盘改进点建议 */
aiRouter.post(
  '/ai/review-coach',
  ah(async (req, res) => {
    const question = requireText(req.body?.question, '问题', 4);
    const answer = str(req.body?.answer, 8000);
    const performance = str(req.body?.performance, 4000);
    const schema = z.object({
      improvement: z.string().min(1),
      tags: z.array(z.string()).catch([]),
    });
    try {
      const { data, meta } = await chatJSON(schema, reviewCoachPrompt({ question, answer, performance }), {
        tag: 'review-coach',
        temperature: 0.4,
        maxTokens: 900,
      });
      res.json({ result: data, meta });
    } catch (err) {
      const e = err as LlmError;
      throw new HttpError(503, 'AI 暂时无法给出改进建议，请稍后重试', e.code || 'LLM_FAILED');
    }
  }),
);

const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** 简历图片（扫描件/照片）结构化：图片只在内存中转发给视觉模型，不落盘。 */
aiRouter.post(
  '/ai/parse-resume-image',
  ah(async (req, res) => {
    const body = req.body ?? {};
    const fileName = str(body.fileName, 200);
    const raw = Array.isArray(body.images) ? body.images : [];
    if (!raw.length) throw new HttpError(400, '没有收到图片，请重新选择文件');
    if (raw.length > 3) throw new HttpError(400, '最多支持 3 页图片，请拆分后再试');

    let total = 0;
    const images = raw.map((item: unknown, index: number) => {
      const img = (item ?? {}) as { mimeType?: unknown; base64?: unknown };
      const mimeType = str(img.mimeType, 40);
      if (!IMAGE_MIME.has(mimeType)) {
        throw new HttpError(415, `第 ${index + 1} 张图片格式不支持，仅支持 PNG / JPG / WEBP`);
      }
      const base64 = String(img.base64 ?? '').replace(/\s+/g, '');
      if (base64.length < 100) throw new HttpError(400, `第 ${index + 1} 张图片内容为空`);
      const bytes = Buffer.from(base64, 'base64').length;
      if (bytes > MAX_IMAGE_BYTES) throw new HttpError(413, `第 ${index + 1} 张图片超过 10MB`);
      total += bytes;
      return { mimeType, base64 };
    });
    if (total > MAX_IMAGE_BYTES) throw new HttpError(413, '图片总大小超过 10MB，请压缩或减少页数');

    if (!hasApiKey()) {
      throw new HttpError(503, '服务端未配置模型密钥，暂不能解析图片，请改用粘贴文本', 'NO_KEY');
    }

    try {
      const { data, meta } = await chatJSON(resumeImageSchema, resumeImagePrompt(images, fileName), {
        model: env.zhipuVisionModel,
        tag: 'resume-image',
        temperature: 0.2,
        maxTokens: 1000,
      });
      res.json({ result: data, meta, fallback: false });
    } catch (err) {
      const e = err as LlmError;
      const detail = String(e.detail ?? '').trim();
      if (detail) {
        // 结构化失败但拿到了模型原始输出：交给前端当底稿，用户可手工整理，不白屏。
        res.json({
          result: { basic: '', education: '', projects: '', skills: '', rawText: detail.slice(0, 12000) },
          meta: { source: 'llm', model: env.zhipuVisionModel, attempts: 3, ms: 0 },
          fallback: true,
          note: '模型输出未能通过结构校验，已把原始识别内容作为底稿，请手工整理后保存',
        });
        return;
      }
      throw new HttpError(
        503,
        '图片解析暂时不可用（模型超时或网络异常），可以重试，或先手动填写',
        e.code || 'VISION_FAILED',
      );
    }
  }),
);
