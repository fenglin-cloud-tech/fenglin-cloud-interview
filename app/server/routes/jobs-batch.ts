import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { db, nowIso } from '../db.js';
import { chatJSON, LlmError } from '../llm.js';
import { localJdMatch } from '../fallback.js';
import { jdMatchSchema } from '../schemas.js';
import { detectJdLanguage, jdMatchPrompt } from '../prompts.js';
import { HttpError, ah, str } from '../util.js';
import { createAiJob, failAiJob, finishAiJob, getAiJob } from '../ai-jobs.js';
import { fingerprint, splitJds } from '../jd-batch.js';

export const jobsBatchRouter = Router();

interface BatchItem {
  jobId: number;
  title: string;
  company: string;
  created: boolean;
  score: number | null;
  source: 'llm' | 'local' | 'none';
  verdict: string;
  missingKeywords: string[];
}

export interface BatchImportResult {
  created: number;
  reused: number;
  duplicates: number;
  skipped: number;
  scored: number;
  truncated: boolean;
  items: BatchItem[];
}

/** 小并发：避免一次批量导入把上游模型打满，也保证 10 分钟内能跑完。 */
async function mapLimit<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      await task(items[index]);
    }
  });
  await Promise.all(workers);
}

/**
 * 一次粘贴多段 JD：服务端切分、规范化去重，逐个建岗位后并发打分。
 * 只发一个 HTTP 请求，模型调用在后台跑，不触发按 IP 的每分钟限流；
 * 返回的 items 已按分数倒序，矩阵刷新后可直接看到排序。
 */
jobsBatchRouter.post(
  '/jobs/batch-import',
  ah(async (req, res) => {
    const text = str(req.body?.text, 60000).trim();
    if (text.length < 30) throw new HttpError(400, '请至少粘贴一段完整的 JD（30 字以上）');
    const resumeId = Number(req.body?.resumeId) || null;

    let resumeText = '';
    if (resumeId) {
      const row = db.prepare('SELECT content FROM resume WHERE id = ?').get(resumeId) as
        | { content: string }
        | undefined;
      if (!row) throw new HttpError(404, '选择的简历不存在');
      resumeText = String(row.content ?? '');
      if (resumeText.trim().length < 20) throw new HttpError(400, '选择的简历内容太短，无法打分');
    }

    const { result, truncated } = splitJds(text, 8);
    if (!result.blocks.length) throw new HttpError(400, '没有识别出有效 JD，请用空行或 --- 分隔多段岗位描述');

    const jobId = randomUUID();
    createAiJob(jobId, 'batch-jd', { count: result.blocks.length, resumeId });
    res.status(202).json({
      jobId,
      status: 'pending',
      detected: result.blocks.length,
      duplicates: result.duplicates,
      truncated,
    });

    void (async () => {
      try {
        const existing = db.prepare('SELECT id, title, company, jd FROM job').all() as {
          id: number;
          title: string;
          company: string;
          jd: string;
        }[];
        const byFingerprint = new Map<string, { id: number; title: string; company: string; jd: string }>();
        for (const row of existing) {
          const fp = fingerprint(row.jd || '');
          if (fp && !byFingerprint.has(fp)) byFingerprint.set(fp, row);
        }

        const items: BatchItem[] = [];
        let created = 0;
        let reused = 0;

        for (const block of result.blocks) {
          const prior = byFingerprint.get(block.fingerprint);
          let jobRow = prior;
          let isNew = false;
          if (!jobRow) {
            const at = nowIso();
            const info = db
              .prepare(
                "INSERT INTO job (title, company, jd, status, created_at, updated_at) VALUES (?, ?, ?, 'open', ?, ?)",
              )
              .run(block.title, block.company, block.jd, at, at);
            jobRow = { id: Number(info.lastInsertRowid), title: block.title, company: block.company, jd: block.jd };
            byFingerprint.set(block.fingerprint, jobRow);
            isNew = true;
            created += 1;
          } else {
            reused += 1;
          }
          items.push({
            jobId: jobRow.id,
            title: jobRow.title,
            company: jobRow.company,
            created: isNew,
            score: null,
            source: 'none',
            verdict: '',
            missingKeywords: [],
          });
        }

        if (resumeText) {
          await mapLimit(items, 2, async (item) => {
            const jdRow = db.prepare('SELECT jd FROM job WHERE id = ?').get(item.jobId) as
              | { jd: string }
              | undefined;
            const jd = String(jdRow?.jd ?? '');
            const language = detectJdLanguage(jd);
            let resultData;
            let source: 'llm' | 'local' = 'llm';
            try {
              const { data } = await chatJSON(jdMatchSchema, jdMatchPrompt(resumeText, jd, language), {
                tag: 'batch-jd-match',
                temperature: 0.3,
                maxTokens: 1800,
              });
              resultData = data;
            } catch {
              // 模型不可用（含未配置 Key）时降级为本地关键词比对，保证 JD 已导入且矩阵有分。
              source = 'local';
              resultData = localJdMatch(resumeText, jd, language);
            }
            item.score = resultData.score;
            item.verdict = resultData.verdict;
            item.missingKeywords = resultData.missingKeywords;
            item.source = source;
            db.prepare(
              'INSERT INTO jd_analysis (resume_id, job_id, jd, score, result_json, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            ).run(resumeId, item.jobId, jd, resultData.score, JSON.stringify(resultData), source, nowIso());
          });
        }

        const scored = items.filter((x) => x.source !== 'none').length;
        const sorted = [...items].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
        const payload: BatchImportResult = {
          created,
          reused,
          duplicates: result.duplicates,
          skipped: result.skipped,
          scored,
          truncated,
          items: sorted,
        };
        finishAiJob(jobId, { result: payload });
      } catch (err) {
        const e = err as LlmError;
        failAiJob(jobId, {
          code: e.code || 'BATCH_FAILED',
          message:
            e.code === 'NO_KEY'
              ? '服务端未配置智谱 API Key，无法批量打分；可以先导入岗位，稍后再逐个匹配'
              : '批量打分中断，请稍后重试',
          detail: e.detail,
        });
      }
    })();
  }),
);

jobsBatchRouter.get(
  '/jobs/batch-import/:jobId',
  ah(async (req, res) => {
    const job = getAiJob<{ result: BatchImportResult }>(String(req.params.jobId));
    if (!job || job.kind !== 'batch-jd') throw new HttpError(404, '批量导入任务不存在或已过期');
    if (job.status === 'pending') {
      res.json({ status: 'pending' });
      return;
    }
    if (job.status === 'error') {
      res.json({ status: 'error', error: job.error });
      return;
    }
    res.json({ status: 'done', result: job.result?.result });
  }),
);
