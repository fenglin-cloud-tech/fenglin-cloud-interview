import { db, parseJson } from './db.js';

/**
 * 求职档案离线包：把简历版本、投递台账、复盘摘要、题库渲染成单个自包含 HTML。
 * 不引用任何外部 CSS / JS / 图片，下载后断网也能打开和打印。
 */

const STAGE_LABELS: Record<string, string> = {
  applied: '已投递',
  written: '笔试',
  interview1: '一面',
  interview2: '二面',
  hr: 'HR 面',
  offer: 'Offer',
  rejected: '未通过',
  withdrawn: '已撤回',
};

const SOURCE_LABELS: Record<string, string> = {
  manual: '手动创建',
  ai: 'AI 生成',
  import: '导入',
  template: '模板生成',
};

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function tagsOf(value: string): string[] {
  return String(value || '')
    .split(/[,，;；\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function dt(value: unknown): string {
  const text = String(value || '');
  if (!text) return '—';
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
  return text;
}

interface ReportLike {
  overallScore?: number;
  summary?: string;
  weaknesses?: string[];
  reviewPoints?: string[];
  roundScores?: { round?: string; score?: number; comment?: string }[];
}

export function buildDossierHtml(): string {
  const profile = db.prepare('SELECT * FROM profile WHERE id = 1').get() as
    | { nickname: string; school: string; major: string; grade: string; updated_at: string }
    | undefined;

  const resumes = db
    .prepare(
      `SELECT r.*, j.title AS job_title
       FROM resume r LEFT JOIN job j ON j.id = r.job_id
       ORDER BY r.id DESC`,
    )
    .all() as {
    id: number;
    title: string;
    content: string;
    source: string;
    parent_id: number | null;
    job_title: string | null;
    created_at: string;
    updated_at: string;
  }[];

  const applications = db
    .prepare(
      `SELECT a.*, j.title AS job_title, r.title AS resume_title
       FROM application a
       LEFT JOIN job j ON j.id = a.job_id
       LEFT JOIN resume r ON r.id = a.resume_id
       ORDER BY a.applied_on DESC, a.id DESC`,
    )
    .all() as {
    id: number;
    company: string;
    title: string;
    job_id: number | null;
    resume_id: number | null;
    applied_on: string;
    stage: string;
    channel: string;
    note: string;
    next_action_at: string | null;
    next_action_note: string;
    updated_at: string;
    job_title: string | null;
    resume_title: string | null;
  }[];

  const logs = db
    .prepare('SELECT * FROM application_stage_log ORDER BY application_id ASC, changed_at ASC, id ASC')
    .all() as {
    id: number;
    application_id: number;
    from_stage: string | null;
    to_stage: string;
    note: string;
    changed_at: string;
  }[];
  const logsByApp = new Map<number, typeof logs>();
  for (const log of logs) {
    const list = logsByApp.get(log.application_id) || [];
    list.push(log);
    logsByApp.set(log.application_id, list);
  }

  const interviews = db
    .prepare(
      `SELECT i.id, i.started_at, i.ended_at, i.overall_score, i.report_json,
              j.title AS job_title, r.title AS resume_title
       FROM interview i
       LEFT JOIN job j ON j.id = i.job_id
       LEFT JOIN resume r ON r.id = i.resume_id
       WHERE i.status = 'finished'
       ORDER BY i.started_at DESC, i.id DESC`,
    )
    .all() as {
    id: number;
    started_at: string;
    ended_at: string | null;
    overall_score: number | null;
    report_json: string | null;
    job_title: string | null;
    resume_title: string | null;
  }[];

  const reviews = db.prepare('SELECT * FROM review ORDER BY created_at DESC, id DESC').all() as {
    id: number;
    question: string;
    my_answer: string;
    performance: string;
    improvement: string;
    rating: number;
    tags: string;
    created_at: string;
  }[];

  const bank = db.prepare('SELECT * FROM bank_item ORDER BY category ASC, weak DESC, id DESC').all() as {
    id: number;
    question: string;
    category: string;
    weak: number;
    ask_count: number;
    last_score: number | null;
    created_at: string;
  }[];
  const bankByCategory = new Map<string, typeof bank>();
  for (const item of bank) {
    const key = item.category || '未分类';
    const list = bankByCategory.get(key) || [];
    list.push(item);
    bankByCategory.set(key, list);
  }

  const name = profile?.nickname?.trim() || '未填写姓名';
  const generated = new Date().toLocaleString('zh-CN', { hour12: false });

  const resumeSection = resumes.length
    ? resumes
        .map(
          (r) => `<article class="card">
  <div class="card-head">
    <h3>#${r.id} ${esc(r.title)}</h3>
    <span class="badge">${esc(SOURCE_LABELS[r.source] || r.source || '手动')}</span>
  </div>
  <p class="meta">${esc(r.job_title ? `关联岗位：${r.job_title}` : '未关联岗位')} · 创建 ${esc(dt(r.created_at))} · 更新 ${esc(dt(r.updated_at))}${
            r.parent_id ? ` · 父版本 #${r.parent_id}` : ''
          }</p>
  <pre class="resume-content">${esc(r.content)}</pre>
</article>`,
        )
        .join('\n')
    : '<p class="empty">还没有简历版本。</p>';

  const applicationSection = applications.length
    ? `<table class="table">
<thead><tr><th>公司 / 岗位</th><th>投递日</th><th>阶段</th><th>渠道</th><th>下一步</th><th>备注</th></tr></thead>
<tbody>
${applications
  .map((a) => {
    const history = (logsByApp.get(a.id) || [])
      .map(
        (log) =>
          `<li><span class="muted">${esc(dt(log.changed_at))}</span> ${esc(
            log.from_stage ? STAGE_LABELS[log.from_stage] || log.from_stage : '开始',
          )} → <strong>${esc(STAGE_LABELS[log.to_stage] || log.to_stage)}</strong>${
            log.note ? ` · ${esc(log.note)}` : ''
          }</li>`,
      )
      .join('');
    return `<tr>
  <td><strong>${esc(a.company)}</strong><br><span class="muted">${esc(a.title)}</span>${
      a.resume_title ? `<br><span class="muted small">简历：${esc(a.resume_title)}</span>` : ''
    }</td>
  <td class="nowrap">${esc(a.applied_on)}</td>
  <td><span class="badge stage-${esc(a.stage)}">${esc(STAGE_LABELS[a.stage] || a.stage)}</span>${
      history ? `<details><summary>阶段历史</summary><ul class="timeline">${history}</ul></details>` : ''
    }</td>
  <td>${esc(a.channel || '未填')}</td>
  <td>${a.next_action_at ? `${esc(a.next_action_at)}<br><span class="muted small">${esc(a.next_action_note)}</span>` : '—'}</td>
  <td class="note">${esc(a.note || '—')}</td>
</tr>`;
  })
  .join('\n')}
</tbody></table>`
    : '<p class="empty">还没有投递记录。</p>';

  const interviewSection = interviews.length
    ? interviews
        .map((iv) => {
          const report = parseJson<ReportLike | null>(iv.report_json, null);
          const rounds = (report?.roundScores || [])
            .map(
              (r) =>
                `<li><strong>${esc(r.round || '轮次')}</strong> <span class="mono">${esc(
                  r.score ?? '—',
                )}</span> ${esc(r.comment || '')}</li>`,
            )
            .join('');
          return `<article class="card">
  <div class="card-head">
    <h3>#${iv.id} ${esc(iv.job_title || '未关联岗位')}</h3>
    <span class="score">${esc(iv.overall_score ?? report?.overallScore ?? '—')}</span>
  </div>
  <p class="meta">${esc(dt(iv.started_at))} · 简历：${esc(iv.resume_title || '未关联')}</p>
  ${report?.summary ? `<p class="summary">${esc(report.summary)}</p>` : ''}
  ${report?.weaknesses?.length ? `<p><strong>薄弱环节：</strong></p><ul>${report.weaknesses.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
  ${report?.reviewPoints?.length ? `<p><strong>建议复习点：</strong></p><ul>${report.reviewPoints.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
  ${rounds ? `<details><summary>各轮得分</summary><ul>${rounds}</ul></details>` : ''}
</article>`;
        })
        .join('\n')
    : '<p class="empty">还没有已完成的面试报告。</p>';

  const reviewSection = reviews.length
    ? `<table class="table">
<thead><tr><th>题目</th><th>我的回答</th><th>表现 / 改进</th><th>评分</th><th>标签</th></tr></thead>
<tbody>
${reviews
  .map(
    (r) => `<tr>
  <td>${esc(r.question)}<br><span class="muted small">${esc(dt(r.created_at))}</span></td>
  <td class="note">${esc(r.my_answer || '—')}</td>
  <td class="note">${r.performance ? `<p>${esc(r.performance)}</p>` : ''}${
      r.improvement ? `<p class="muted">改进：${esc(r.improvement)}</p>` : ''
    }</td>
  <td class="mono nowrap">${esc(r.rating)}/5</td>
  <td>${tagsOf(r.tags)
    .map((t) => `<span class="badge">${esc(t)}</span>`)
    .join(' ')}</td>
</tr>`,
  )
  .join('\n')}
</tbody></table>`
    : '<p class="empty">还没有复盘记录。</p>';

  const bankSection = bank.length
    ? [...bankByCategory.entries()]
        .map(
          ([category, items]) => `<h3 class="bank-category">${esc(category)}（${items.length}）</h3>
<ul class="bank-list">
${items
  .map(
    (item) => `<li>
  <span class="badge${item.weak ? ' weak' : ''}">${item.weak ? '薄弱' : '常规'}</span>
  <span class="bank-question">${esc(item.question)}</span>
  <span class="muted small">练过 ${esc(item.ask_count)} 次${item.last_score != null ? ` · 最近 ${esc(item.last_score)} 分` : ''}</span>
</li>`,
  )
  .join('\n')}
</ul>`,
        )
        .join('\n')
    : '<p class="empty">题库还是空的。</p>';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>求职档案 · ${esc(name)}</title>
<style>
:root{--ink:#1e232b;--ink-2:#4b5563;--muted:#8b95a5;--line:#e3e7ee;--panel:#f7f9fc;--green:#2f8f83;--amber:#c08a2e;--blue:#5b7bd5;--red:#b64c4c}
*{box-sizing:border-box}
body{margin:0;padding:32px 20px 64px;background:#eef1f6;color:var(--ink);font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:1040px;margin:0 auto}
.cover{background:linear-gradient(135deg,#1f2b38,#31465b);color:#fff;padding:34px 32px;margin-bottom:20px}
.cover h1{margin:0 0 6px;font-size:28px;letter-spacing:.02em}
.cover p{margin:2px 0;color:#cfd9e6}
.cover .stats{display:flex;flex-wrap:wrap;gap:22px;margin-top:20px}
.cover .stat strong{display:block;font-size:22px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.cover .stat span{font-size:12px;color:#aebccd}
nav.toc{background:#fff;border:1px solid var(--line);padding:14px 18px;margin-bottom:20px;display:flex;flex-wrap:wrap;gap:8px 18px}
nav.toc a{color:var(--blue);text-decoration:none;font-weight:600}
section{margin:28px 0 0}
section>h2{font-size:19px;margin:0 0 4px;padding-bottom:8px;border-bottom:2px solid var(--ink)}
section>.section-note{color:var(--muted);font-size:12.5px;margin:0 0 14px}
.card{background:#fff;border:1px solid var(--line);padding:18px;margin-bottom:14px}
.card-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.card-head h3{margin:0;font-size:15.5px}
.meta{color:var(--muted);font-size:12.5px;margin:4px 0 10px}
.summary{margin:8px 0;padding:10px 12px;background:var(--panel);border-left:3px solid var(--green)}
.resume-content{white-space:pre-wrap;word-break:break-word;background:var(--panel);border:1px solid var(--line);padding:14px;font:12.5px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace;margin:0}
.badge{display:inline-block;padding:1px 7px;border:1px solid var(--line);border-radius:999px;font-size:11.5px;color:var(--ink-2);background:#fff;white-space:nowrap}
.badge.weak{color:var(--red);border-color:#e8c4c4;background:#fdf3f3}
.stage-offer{color:var(--green);border-color:#bfe0da;background:#f0faf8}
.stage-rejected,.stage-withdrawn{color:var(--red);border-color:#e8c4c4;background:#fdf3f3}
.score{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:24px;font-weight:700;color:var(--green)}
.table{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line)}
.table th{background:var(--panel);text-align:left;font-size:12px;color:var(--ink-2);padding:9px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
.table td{padding:10px;border-bottom:1px solid var(--line);vertical-align:top}
.table tr:last-child td{border-bottom:0}
.note{white-space:pre-wrap;word-break:break-word;max-width:320px}
.small{font-size:11.5px}
.muted{color:var(--muted)}
.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.nowrap{white-space:nowrap}
.timeline{margin:6px 0 0;padding-left:18px;color:var(--ink-2);font-size:12px}
.bank-category{margin:18px 0 6px;font-size:14px}
.bank-list{list-style:none;margin:0;padding:0;background:#fff;border:1px solid var(--line)}
.bank-list li{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-bottom:1px solid var(--line)}
.bank-list li:last-child{border-bottom:0}
.bank-question{flex:1;min-width:0;word-break:break-word}
.empty{color:var(--muted);background:#fff;border:1px dashed var(--line);padding:18px;text-align:center}
details summary{cursor:pointer;color:var(--blue);font-size:12px;margin-top:4px}
footer{margin-top:34px;color:var(--muted);font-size:12px;text-align:center}
@media print{body{background:#fff;padding:0}.cover{background:#fff;color:#000;border-bottom:2px solid #000}.cover p,.cover .stat span{color:#444}nav.toc{display:none}.card,.table,.bank-list{break-inside:avoid}section{break-before:auto}}
</style>
</head>
<body>
<div class="wrap">
<header class="cover">
  <h1>求职档案</h1>
  <p>${esc(name)}${profile?.school ? ` · ${esc(profile.school)}` : ''}${profile?.major ? ` · ${esc(profile.major)}` : ''}${
    profile?.grade ? ` · ${esc(profile.grade)}` : ''
  }</p>
  <p>离线档案 · 生成于 ${esc(generated)} · 共 ${resumes.length} 个简历版本、${applications.length} 条投递、${interviews.length} 份面试报告、${reviews.length} 条复盘、${bank.length} 道题</p>
  <div class="stats">
    <div class="stat"><strong>${resumes.length}</strong><span>简历版本</span></div>
    <div class="stat"><strong>${applications.length}</strong><span>投递记录</span></div>
    <div class="stat"><strong>${interviews.length}</strong><span>面试报告</span></div>
    <div class="stat"><strong>${reviews.length}</strong><span>复盘记录</span></div>
    <div class="stat"><strong>${bank.length}</strong><span>题库题目</span></div>
  </div>
</header>

<nav class="toc">
  <a href="#resumes">简历版本</a>
  <a href="#applications">投递台账</a>
  <a href="#interviews">面试复盘摘要</a>
  <a href="#reviews">复盘记录</a>
  <a href="#bank">题库</a>
</nav>

<section id="resumes">
  <h2>一、简历版本</h2>
  <p class="section-note">包含全部历史版本与改写前快照，按版本号从新到旧排列。</p>
  ${resumeSection}
</section>

<section id="applications">
  <h2>二、投递台账</h2>
  <p class="section-note">每条投递的阶段、渠道、下一步与完整阶段历史。</p>
  ${applicationSection}
</section>

<section id="interviews">
  <h2>三、面试复盘摘要</h2>
  <p class="section-note">已完成面试的总分、总结、薄弱环节与建议复习点。</p>
  ${interviewSection}
</section>

<section id="reviews">
  <h2>四、复盘记录</h2>
  <p class="section-note">手工整理的逐题复盘与改进点。</p>
  ${reviewSection}
</section>

<section id="bank">
  <h2>五、个人题库</h2>
  <p class="section-note">按分类整理，薄弱题目标记在题目前。</p>
  ${bankSection}
</section>

<footer>枫林云面 · 求职档案离线包。此文件不包含任何外部依赖，可直接归档、打印或离线浏览。</footer>
</div>
</body>
</html>`;
}
