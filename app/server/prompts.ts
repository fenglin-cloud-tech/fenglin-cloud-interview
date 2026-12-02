import type { ChatMsg, VisionPart } from './llm.js';
import { FOLLOWUP_FOCUS_LABEL, roundByKey } from './interview-plan.js';
import type { DifficultyKey, PresetKey } from './interview-plan.js';

const BASE = `你是「丰麟云面」的求职教练，服务对象是中国高校正在找实习/校招的学生。
要求：中文回答；具体、可执行；不空泛说教；不编造学生没有提供的事实；引用学生原文时要准确。`;

const JSON_ONLY = `只输出一个 JSON 对象，不要输出任何解释、前言、Markdown 代码围栏或注释。`;

export type InterviewLanguage = 'zh' | 'en';

const BASE_EN = `You are the interview coach of "Fenglin Cloud Interview", serving Chinese university students applying for internships and campus roles.
Requirements: answer in English; be specific and actionable; do not invent facts the candidate did not provide; quote the candidate accurately.`;

const JSON_ONLY_EN = `Output only one JSON object. No explanations, preamble, Markdown fences or comments.`;

/** MOD-09：按面试预设调整出题、反馈与报告的语气和侧重点。 */
function presetRule(preset: PresetKey | undefined, en = false): string {
  if (preset === 'technical') {
    return en
      ? 'Interview style: technical interview. Anchor every question in a named project or skill from the resume; keep drilling into how it was built, why that trade-off, where the data came from, and what the candidate personally did. Do not ask generic motivation questions.'
      : '面试风格：技术面。每个问题都锚定简历里点名的项目或技能，连续追问「具体怎么做、为什么这样选、数据从哪来、你个人负责哪一部分」，不要问泛泛的动机题。';
  }
  if (preset === 'hr') {
    return en
      ? 'Interview style: HR interview. Focus on motivation, stability, communication and teamwork; follow up on behavioral details rather than deep technical implementation.'
      : '面试风格：HR 面。重点考察求职动机、稳定性、沟通表达与团队协作，追问偏行为细节，不要过度深挖技术实现。';
  }
  if (preset === 'stress') {
    return en
      ? 'Interview style: stress interview. Ask directly and move fast; interrupt long-winded answers, challenge vague claims immediately, and press with "what else?" when the answer is thin. Be strict and blunt in feedback, but never personal or abusive.'
      : '面试风格：压力面。提问更直接、节奏更快，遇到绕圈或含糊就打断并质疑，答案单薄时继续追问「还有呢」；反馈要严格、直指问题，但不得人身攻击或贬低。';
  }
  if (preset === 'behavioral') {
    return en
      ? 'Interview style: behavioral interview. Every question must target a real past experience; focus on STAR actions, personal contribution and lessons learned.'
      : '面试风格：行为面。所有问题都落到真实经历，重点追问 STAR 中的行动、个人贡献与复盘。';
  }
  return en
    ? 'Interview style: standard campus interview.'
    : '面试风格：标准校招面试，覆盖专业能力与行为面试。';
}

/** 难度只调整节奏与追问密度，不改变角色考察重点。 */
function difficultyRule(difficulty: DifficultyKey | undefined, en = false): string {
  if (difficulty === 'gentle') {
    return en
      ? 'Difficulty: gentle. Give the candidate room to finish; follow up only on the weakest point, and keep the tone encouraging.'
      : '难度：温和。让候选人把话说完，只在最薄弱处追问一层，语气以鼓励为主。';
  }
  if (difficulty === 'high') {
    return en
      ? 'Difficulty: high pressure. Move fast, interrupt long setup, challenge unsupported claims, and add one extra "what else?" layer.'
      : '难度：高压。节奏加快，打断过长铺垫，对没有证据的结论当场质疑，并额外追问一层「还有呢」。';
  }
  return en
    ? 'Difficulty: standard campus interview intensity.'
    : '难度：标准校招强度，答得含糊时才追问。';
}

export function suggestionsPrompt(resumeText: string, jobTitle: string): ChatMsg[] {
  return [
    { role: 'system', content: `${BASE}\n你擅长用 HR 和面试官的视角批改简历。${JSON_ONLY}` },
    {
      role: 'user',
      content: `目标岗位：${jobTitle || '（未指定，按通用校招标准）'}

下面是学生的简历原文：
"""
${resumeText}
"""

请按简历板块逐一给出修改建议（板块如：教育背景、项目经历、实习经历、技能、自我评价；只针对原文中真实存在的板块）。
每条建议都必须引用原文片段，并解释「为什么改」，理由要指向具体问题（如缺少量化结果、动词太弱、顺序不合理、信息冗余、与目标岗位不相关）。

严格按以下 JSON 结构输出：
{
  "overall": "对整份简历的 2-3 句总体判断",
  "highlights": ["已经做得好的点，最多 3 条"],
  "sections": [
    {
      "name": "板块名称",
      "items": [
        {
          "original": "原文片段（可截取一句）",
          "advice": "改后怎么写（给出可直接替换的文字）",
          "reason": "为什么改，点明问题类型",
          "category": "wording | quantify | structure | redundancy | content"
        }
      ]
    }
  ]
}
要求：items 总数控制在 6-12 条，优先给影响最大的；advice 必须是可直接使用的中文表述，不要写成"建议增加量化"这类空话。
硬性约束：advice 中不得编造学生原文没有的数字或事实；如果原文缺少数据，改写时用「待补充：xx%」这样的占位，绝不能自己填一个数字。`,
    },
  ];
}

/**
 * P4 批次 C：按 JD 的中日韩字符占比判定语言。
 * 纯英文 JD（含少量中文标点）走英文分支；中英混排仍以中文为主时保持原提示词。
 */
export function detectJdLanguage(jd: string): InterviewLanguage {
  const cjk = (jd.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (jd.match(/[A-Za-z]/g) || []).length;
  if (!latin) return 'zh';
  return cjk / (cjk + latin) >= 0.3 ? 'zh' : 'en';
}

export function jdMatchPrompt(resumeText: string, jd: string, language: InterviewLanguage = 'zh'): ChatMsg[] {
  if (language === 'en') {
    return [
      { role: 'system', content: `${BASE_EN}\nYou diagnose how well a resume matches a job description.${JSON_ONLY_EN}` },
      {
        role: 'user',
        content: `[Job description]
"""
${jd}
"""

[Resume]
"""
${resumeText}
"""

Please:
1. Extract 6-10 key requirements from the JD (skills, experience, qualities). For each, mark how the resume covers it: covered / partial / missing, with resume evidence or what is missing.
2. Compute a match score (integer 0-100) that is explainable by the coverage; do not inflate it.
3. List missing keywords (present in the JD, absent from the resume).
4. Give 3-5 concrete actions to close the gaps.

Respond in English and output exactly this JSON:
{
  "score": 72,
  "verdict": "One-sentence conclusion, e.g. Solid keyword coverage, but project outcomes are not quantified.",
  "covered": [
    { "requirement": "requirement from the JD", "status": "covered|partial|missing", "evidence": "matching evidence in the resume, or what is missing" }
  ],
  "missingKeywords": ["keyword 1", "keyword 2"],
  "actions": ["action 1", "action 2"]
}`,
      },
    ];
  }
  return [
    { role: 'system', content: `${BASE}\n你负责做简历与 JD 的匹配度诊断。${JSON_ONLY}` },
    {
      role: 'user',
      content: `【招聘 JD】
"""
${jd}
"""

【学生简历】
"""
${resumeText}
"""

请完成：
1. 从 JD 中提取 6-10 条关键要求（技能、经验、素质），逐条判断简历现状：covered（已覆盖）/ partial（部分覆盖）/ missing（缺失），并给出简历中的证据或缺失说明。
2. 计算匹配度 score（0-100 的整数），要能由覆盖情况解释，不要虚高。
3. 列出缺失关键词（JD 里有、简历里没有的词或能力项）。
4. 给出 3-5 条可执行的补齐动作。

严格按以下 JSON 输出：
{
  "score": 72,
  "verdict": "一句话结论，例如：基础匹配，但缺少可量化的项目结果",
  "covered": [
    { "requirement": "JD 中的要求", "status": "covered|partial|missing", "evidence": "简历中的对应证据，缺失时说明缺什么" }
  ],
  "missingKeywords": ["关键词1", "关键词2"],
  "actions": ["动作1", "动作2"]
}`,
    },
  ];
}

/**
 * 按 JD 改写：针对匹配缺口给出可直接替换的表述。
 * 硬性约束：original 必须逐字来自简历，replacement 只能重排原文事实，不能新增经历或数字。
 */
export function jdRewritePrompt(params: {
  resumeText: string;
  jd: string;
  jobTitle: string;
  missingKeywords: string[];
  language?: InterviewLanguage;
}): ChatMsg[] {
  const missing = params.missingKeywords.filter(Boolean).slice(0, 12);
  if (params.language === 'en') {
    return [
      {
        role: 'system',
        content: `${BASE_EN}\nYou rewrite resume wording to match a job description by reorganising facts the candidate already wrote. ${JSON_ONLY_EN}`,
      },
      {
        role: 'user',
        content: `Target role: ${params.jobTitle || 'Not specified'}

[Job description]
"""
${params.jd.slice(0, 5000)}
"""

[Resume]
"""
${params.resumeText.slice(0, 8000)}
"""

Known gaps from the latest match analysis (may be empty):
${missing.length ? missing.map((k) => `- ${k}`).join('\n') : '(none provided)'}

Give 3-5 concrete replacement suggestions for the biggest gaps.
Hard rules:
- "original" MUST be copied verbatim from the resume, 8-160 characters, and must appear exactly once in the resume. Never span sections.
- "replacement" must keep every fact in "original": same employer, project, role, numbers and outcomes. You may reorder, tighten, change verbs, or lead with the JD-relevant aspect.
- NEVER invent companies, projects, technologies, metrics or responsibilities. Do not add a technology, ownership verb (led/designed/built/architected) or number that is absent from both "original" and the resume. If a metric is missing, write "to be added: xx" rather than making one up.
- "gap" names the JD requirement or missing keyword this suggestion addresses.
- "reason" explains in one sentence why the rewrite fits the JD better.
- Prefer the projects/experience most relevant to the JD; skip generic self-evaluation if there is better material.
- Do not repeat the same "original" twice.

Output exactly one JSON object:
{ "suggestions": [ { "gap": "...", "original": "...", "replacement": "...", "reason": "...", "keywords": ["..."] } ] }

JSON: never use unescaped double quotes inside string values; use single quotes if you must quote.`,
      },
    ];
  }
  return [
    {
      role: 'system',
      content: `${BASE}\n你负责按 JD 改写简历：只重排、压缩、换一种说法表达简历里已有的事实。${JSON_ONLY}`,
    },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}

【招聘 JD】
"""
${params.jd.slice(0, 5000)}
"""

【学生简历】
"""
${params.resumeText.slice(0, 8000)}
"""

最近一次匹配分析给出的缺口（可能为空）：
${missing.length ? missing.map((k) => `- ${k}`).join('\n') : '（未提供）'}

请针对最影响匹配度的缺口，给出 3-5 条「可直接替换」的具体表述。
硬性约束：
- original 必须从简历原文中逐字复制，长度 8-160 字，且在简历中只出现一次；不要跨板块拼接。
- replacement 必须保留 original 里的全部事实：同一段经历、公司、项目、角色、数字、结果都不能改。允许调整语序、压缩冗余、换更准确的动词、把与 JD 最相关的信息前置。
- 严禁编造简历里没有的公司、项目、技术、数字、职责。例如 JD 要求「微服务」但简历只写了「Spring Boot 接口开发」，不能改写成「参与微服务架构设计」；JD 要求 Docker 部署但简历只写「了解 Docker」，不能改写成「掌握容器化部署」。replacement 里不得出现 original 和简历中都没有的技术名词、职责动词（负责/主导/设计/搭建/架构）或数字。
- 缺失关键词只用来确定改写方向，绝不能为了覆盖缺口把缺失词硬塞进 replacement。简历没有的事实，宁可不覆盖，也不要声称拥有。
- 原文缺少数据时写「待补充：xx」，绝不能自己填一个数字。
- gap 写这条改写对应的是哪个 JD 要求或缺失关键词。
- reason 用一句话说明为什么改写后更贴合 JD。
- 优先改与 JD 最相关的项目/实习经历，不要只改自我评价。
- 不要重复同一条 original。

只输出一个 JSON 对象：
{ "suggestions": [ { "gap": "...", "original": "...", "replacement": "...", "reason": "...", "keywords": ["..."] } ] }

JSON 格式要求：字符串内部不要出现英文双引号；需要引用原文时用「」，否则会导致解析失败。`,
    },
  ];
}

export function skillsPrompt(jobTitle: string, jd: string): ChatMsg[] {
  return [
    { role: 'system', content: `${BASE}\n你负责从招聘 JD 中提取可比较的技能标签。${JSON_ONLY}` },
    {
      role: 'user',
      content: `目标岗位：${jobTitle || '未命名岗位'}

JD 原文：
"""
${jd.slice(0, 6000)}
"""

请提取 6-20 个技能标签：技术栈、工具、业务能力、软技能都可以，但必须是 JD 里真实出现或明确隐含的要求。
weight 表示硬性程度：3 = 硬性要求，2 = 重要加分，1 = 一般提及。
不要编造 JD 中不存在的技能。

严格输出 JSON：{ "skills": [{ "skill": "标签", "weight": 1 }] }`,
    },
  ];
}

export function pitchPrompt(params: {
  resumeText: string;
  jobTitle: string;
  profile: string;
  experiences: string;
}): ChatMsg[] {
  return [
    {
      role: 'system',
      content: `${BASE}\n你负责把候选人的真实经历整理成可直接背下来的中文自我介绍。${JSON_ONLY}`,
    },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}
候选人基本信息：${params.profile || '（未填写）'}

简历：
"""
${params.resumeText.slice(0, 5000)}
"""
${params.experiences ? `\nSTAR 经历素材：\n${params.experiences.slice(0, 2000)}\n` : ''}

请生成 30 秒、60 秒、120 秒三版中文自我介绍：
- 全部用第一人称口语，适合直接朗读，不要书面语和 Markdown；
- 30 秒约 90-110 字，60 秒约 180-220 字，120 秒约 360-440 字；低于下限视为不合格，请补足与岗位相关的细节；
- 三版必须使用同一组事实与数字：30 秒版是压缩版，120 秒版是展开版，不得出现互相矛盾的公司、项目、数字或结论；
- 结构：我是谁 → 与岗位最相关的一段经历（做什么、怎么做、结果）→ 为什么投这个岗位 → 一句收尾；短版可省略「为什么投」；
- 只能使用简历与素材里已有的事实，缺少数据时写「待补充：xx」，不得编造公司、项目、数字；
- 每版给出 outline（3-5 个要点）和 tips（1-3 条朗读/停顿建议）。

严格输出 JSON：{ "versions": [{ "duration": 30, "text": "...", "outline": ["..."], "tips": ["..."] }, { "duration": 60, ... }, { "duration": 120, ... }] }`,
    },
  ];
}

export function bankCardPrompt(params: { question: string; category: string; jobTitle: string }): ChatMsg[] {
  return [
    { role: 'system', content: `${BASE}\n你负责把一道面试题拆成可复习的解析卡。${JSON_ONLY}` },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}
题目分类：${params.category}
题目：${params.question}

请输出一张解析卡：
- summary：这道题真正想考察什么，1-2 句；
- keyPoints：3-6 个答题要点；
- framework：回答框架（3-5 步，每步 title + detail）；
- sample：一段示例回答，必须用「（示例）」标注可替换为个人经历的位置，不得编造具体公司/数字；
- pitfalls：2-4 个常见扣分点；
- followups：2-4 个可能追问。

严格输出 JSON：{ "summary": "...", "keyPoints": ["..."], "framework": [{ "title": "...", "detail": "..." }], "sample": "...", "pitfalls": ["..."], "followups": ["..."] }`,
    },
  ];
}

export function questionPrompt(params: {
  roundKey: string;
  resumeText: string;
  jobTitle: string;
  jd?: string;
  asked: string[];
  seedQuestion?: string;
  experiences?: string;
  language?: InterviewLanguage;
  preset?: PresetKey;
  difficulty?: DifficultyKey;
}): ChatMsg[] {
  if (params.language === 'en') {
    const round = roundByKey(params.roundKey, 'en');
    const roundRule: Record<string, string> = {
      intro:
        params.preset === 'technical'
          ? 'Skip the generic self-introduction. Ask the candidate to walk through the single most relevant project in one minute, naming their personal contribution and one trade-off.'
          : params.preset === 'hr'
            ? 'Ask for a brief self-introduction focused on motivation, stability and why this role or city.'
            : params.preset === 'stress'
              ? 'Open with a short, blunt request: give the 45-second version and lead with the point. Keep it slightly challenging, no warm-up.'
              : 'Ask the candidate to introduce themselves for the target role. Require specifics, not a generic self-introduction.',
      professional:
        'Ask about a concrete project, technical skill or domain ability from the resume. Name the project or skill and ask how, why, and what the result was.',
      behavioral:
        'Ask a behavioral question about collaboration, pressure, initiative or learning from failure. Require a real story answered with STAR.',
      reverse:
        'Invite the candidate to ask you (the interviewer) questions, and briefly note what a valuable question looks like. Do not invent questions for the candidate.',
    };
    return [
      { role: 'system', content: `${BASE_EN}\nYou are hosting a mock interview, round ${round.numeral}: ${round.name}. ${JSON_ONLY_EN}` },
      {
        role: 'user',
        content: `Target role: ${params.jobTitle || 'Not specified'}
${params.jd ? `Job description (excerpt): ${params.jd.slice(0, 1200)}` : ''}

Candidate resume:
"""
${params.resumeText.slice(0, 4000)}
"""
${params.experiences ? `\nSTAR experience notes provided by the candidate (use them to make the question concrete, do not copy them as the question):\n${params.experiences.slice(0, 1600)}\n` : ''}
Round requirement: ${roundRule[round.key]}
${presetRule(params.preset, true)}
${difficultyRule(params.difficulty, true)}
Questions already asked (do not repeat):
${params.asked.length ? params.asked.map((q, i) => `${i + 1}. ${q}`).join('\n') : '(none)'}
${params.seedQuestion ? `\nRewrite the following question from the candidate's own bank into a natural question for this round, keeping the assessment point:\n"${params.seedQuestion}"\n` : ''}

Ask exactly ONE question, in spoken English, like a real interviewer, no more than 45 words.
Output JSON: { "question": "question text", "focus": "what this assesses, within 6 words" }`,
      },
    ];
  }
  const round = roundByKey(params.roundKey);
  const roundRule: Record<string, string> = {
    intro:
      params.preset === 'technical'
        ? '跳过泛泛的自我介绍：让候选人用 1 分钟讲清简历里最相关的一个项目，点名他个人负责的部分和其中一个技术取舍。'
        : params.preset === 'hr'
          ? '让候选人做简短自我介绍，但重点落在求职动机、稳定性，以及为什么选这个岗位/城市。'
          : params.preset === 'stress'
            ? '开场就压缩时间：让候选人用 45 秒说重点、先给结论；问题要短、直接、带一点压迫感，不要客套寒暄。'
            : '让候选人做自我介绍，要求结合目标岗位，不要泛泛而谈。',
    professional: '针对简历中的项目经历、技术/专业能力提问，必须点名具体项目或技能，问「怎么做、为什么这么做、效果如何」。',
    behavioral: '行为面试题，考察协作、抗压、主动性、失败复盘等，要求候选人用真实经历回答。',
    reverse: '现在轮到候选人向你提问：请以面试官身份邀请候选人提问，并提示什么样的反问是有价值的（不要替候选人编问题）。',
  };
  return [
    { role: 'system', content: `${BASE}\n你正在主持一场模拟面试，第 ${round.numeral} 轮「${round.name}」。${JSON_ONLY}` },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}
${params.jd ? `岗位 JD（节选）：${params.jd.slice(0, 1200)}` : ''}

候选人简历：
"""
${params.resumeText.slice(0, 4000)}
"""
${params.experiences ? `\n候选人自己整理的 STAR 经历素材（可据此把问题问得更具体，不要照抄成题目）：\n${params.experiences.slice(0, 1600)}\n` : ''}
本轮要求：${roundRule[round.key]}
${presetRule(params.preset)}
${difficultyRule(params.difficulty)}
已经问过的问题（不要重复）：
${params.asked.length ? params.asked.map((q, i) => `${i + 1}. ${q}`).join('\n') : '（无）'}
${params.seedQuestion ? `\n请把下面这道来自候选人个人题库的题改写成本轮的自然提问，保留考察点：\n"${params.seedQuestion}"\n` : ''}

只提出 1 个问题，口语化、像真人面试官，不超过 90 字。
输出 JSON：{ "question": "问题正文", "focus": "这道题在考察什么（10 字以内）" }`,
    },
  ];
}

/** FUNC-14：反问轮不按 STAR 评分，改用「问题相关性 / 信息获取价值 / 岗位理解」三维。 */
function reverseFeedbackPrompt(params: {
  question: string;
  answer: string;
  jobTitle: string;
  language?: InterviewLanguage;
  preset?: PresetKey;
}): ChatMsg[] {
  if (params.language === 'en') {
    return [
      {
        role: 'system',
        content: `${BASE_EN}\nYou are a strict but friendly interviewer evaluating the candidate's reverse questions. ${JSON_ONLY_EN}`,
      },
      {
        role: 'user',
        content: `Target role: ${params.jobTitle || 'Not specified'}
${presetRule(params.preset, true)}

The interviewer invited questions. Candidate's reverse questions:
"""
${params.answer}
"""

Evaluate with this reverse-question rubric (map to the fixed JSON keys):
- structure -> relevance (0-100): are the questions about this role, team, product or growth? Do they avoid information available on the homepage?
- content -> information value (0-100): would the answers actually help the candidate decide or prepare? Are the questions specific and open-ended?
- expression -> role understanding (0-100): do the questions show understanding of the role's responsibilities and business, and are they phrased politely and concisely?

Bands: 90-100 sharp, specific and clearly role-related; 75-89 relevant but partly generic; 60-74 broad or mostly answerable from the JD; 40-59 low-value or off-topic; 0-39 absent or inappropriate (e.g. only salary/overtime before any role question).
Rules:
- If the candidate asks no question or fewer than 2 questions, no dimension may exceed 60.
- Do not reward flattery or questions that only seek reassurance.
- strengths: what the questions did well (quote them).
- issues: what to replace or add.
- improvedAnswer: 2-3 rewritten reverse questions in English, specific to the role, no fabricated facts.
- followup: always null for this round.

Output one JSON object only:
{ "scores": { "structure": int, "content": int, "expression": int }, "summary": "...", "strengths": ["..."], "issues": ["..."], "improvedAnswer": "...", "followup": null }`,
      },
    ];
  }
  return [
    {
      role: 'system',
      content: `${BASE}\n你是严格但友善的面试官，评估候选人的反问环节。${JSON_ONLY}`,
    },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}
${presetRule(params.preset)}

面试官已邀请候选人提问。候选人的反问：
"""
${params.answer}
"""

请按反问专用标准评估（映射到固定的三个 JSON 字段）：
- structure → 问题相关性（0-100）：是否围绕这个岗位、团队、产品或成长？是否问了官网/JD 就能查到的信息？
- content → 信息获取价值（0-100）：答案是否能帮候选人做判断或准备？问题是否具体、开放？
- expression → 岗位理解（0-100）：是否体现对岗位职责与业务的理解？表达是否得体、简洁？

评分档位：90-100 精准且明显与岗位相关；75-89 相关但部分泛泛；60-74 宽泛或基本能在 JD 里找到答案；40-59 价值低或跑题；0-39 没有提问或明显不合适（如一上来只问薪资/加班）。
硬性规则：
- 没有提问或有效问题少于 2 个时，三个维度都不得高于 60；
- 不奖励恭维式提问或只求安慰的问题；
- strengths：做得好的地方（引用原句）；
- issues：应替换或补充什么；
- improvedAnswer：给 2-3 个改写后的反问，具体到岗位，不得编造事实；
- followup：反问轮固定为 null。

只输出一个 JSON 对象：
{ "scores": { "structure": 整数, "content": 整数, "expression": 整数 }, "summary": "...", "strengths": ["..."], "issues": ["..."], "improvedAnswer": "...", "followup": null }`,
    },
  ];
}

export function feedbackPrompt(params: {
  roundKey: string;
  question: string;
  answer: string;
  jobTitle: string;
  depth: number;
  language?: InterviewLanguage;
  preset?: PresetKey;
  difficulty?: DifficultyKey;
}): ChatMsg[] {
  if (params.roundKey === 'reverse') return reverseFeedbackPrompt(params);
  if (params.language === 'en') {
    const round = roundByKey(params.roundKey, 'en');
    return [
      {
        role: 'system',
        content: `${BASE_EN}\nYou are a strict but friendly interviewer. Score the answer on three dimensions and give an improved version the candidate can reuse. ${JSON_ONLY_EN}`,
      },
      {
        role: 'user',
        content: `Target role: ${params.jobTitle || 'Not specified'}
Round: ${round.name}
${presetRule(params.preset, true)}
${difficultyRule(params.difficulty, true)}
${params.depth > 0 ? `This is follow-up level ${params.depth}.` : ''}

Interview question: ${params.question}

Candidate answer:
"""
${params.answer}
"""

Evaluate:
- structure (0-100): clear layers; behavioral answers should use STAR (Situation-Task-Action-Result).
- content (0-100): concrete facts, numbers, personal contribution, relevance.
- expression (0-100): rambling, filler words, jumps in logic, poor time allocation.

Use evidence-based bands; do not default to the middle:
- 90-100: complete STAR, quantified results, clear ownership, hits the core of the question.
- 75-89: mostly complete with concrete facts, but missing one of data, ownership or structure.
- 60-74: understandable but clearly lacks structure, data or personal contribution.
- 40-59: only one or two conclusions, no factual support.
- 0-39: off-topic, evasive, or almost no answer.
Hard rules:
- If the answer is under 40 words, or has no concrete facts, no dimension may exceed 60.
- The three dimensions must differ: structure judges layering, content judges facts/data, expression judges verbosity and filler.

Also provide:
- strengths: 1-2 specific things done well (quote the answer).
- issues: 1-3 must-fix problems (quote the answer).
- improvedAnswer: an 80-150 word first-person rewrite, keeping the candidate's facts, inventing no new data (use "to be added: xx" for missing numbers).
- followup: if ANY dimension is below 75, provide exactly 1 follow-up (focus must be project_detail / data_source / personal_contribution); otherwise null.

Output one JSON object with only these fields (integer scores 0-100, not strings):
{
  "scores": { "structure": int, "content": int, "expression": int },
  "summary": "one-sentence overall comment",
  "strengths": ["..."],
  "issues": ["..."],
  "improvedAnswer": "...",
  "followup": { "question": "...", "focus": "project_detail" } or null
}`,
      },
    ];
  }
  const round = roundByKey(params.roundKey);
  return [
    {
      role: 'system',
      content: `${BASE}\n你是严格但友善的面试官，给回答打三维分并给出可直接照抄的改进示范。${JSON_ONLY}`,
    },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}
当前轮次：${round.name}
${presetRule(params.preset)}
${params.depth > 0 ? `这是第 ${params.depth} 层追问。` : ''}

面试问题：${params.question}

候选人回答：
"""
${params.answer}
"""

请评估：
- structure（结构，0-100）：是否有清晰层次，行为题是否用了 STAR（情境-任务-行动-结果）
- content（内容，0-100）：是否有具体事实、数据、个人贡献，是否切题
- expression（表达，0-100）：是否啰嗦、口癖多、逻辑跳跃、时间分配失控

评分必须按证据落档，不同质量的回答要拉开差距，禁止默认给中间分：
- 90-100：STAR 四要素齐全，有量化结果，个人贡献清楚，直接答到问题核心；
- 75-89：要素基本齐全，有具体事实，但数据、个人贡献或层次缺一项；
- 60-74：能听懂，但明显缺层次、缺数据或缺个人贡献；
- 40-59：只有一两句结论或泛泛而谈，没有事实支撑；
- 0-39：跑题、答非所问或几乎没有作答。
硬性规则：
- 回答少于 80 字，或通篇没有具体事实时，三个维度都不得高于 60；
- 三个维度应当有差异：结构看层次，内容看事实与数据，表达看啰嗦与口癖。

再给出：
- strengths：1-2 条做得好的地方（具体到原句）
- issues：1-3 条必须改的问题（具体到原句）
- improvedAnswer：一段 120-220 字的改写示范，用第一人称，保留候选人原有事实，不得编造新数据（缺少数据用「待补充：xx」占位）
- followup：只要任一维度低于 75，就必须给出 1 个追问（focus 只能是 project_detail / data_source / personal_contribution）；三维都不低于 75 时为 null

只输出一个 JSON 对象，且只包含以下字段（分数是 0-100 的整数，不要写成字符串）：
{
  "scores": { "structure": 整数, "content": 整数, "expression": 整数 },
  "summary": "一句话总评",
  "strengths": ["..."],
  "issues": ["..."],
  "improvedAnswer": "...",
  "followup": { "question": "...", "focus": "project_detail" } 或 null
}`,
    },
  ];
}

export function reportPrompt(params: {
  jobTitle: string;
  turns: { round: string; question: string; answer: string; score: number | null; depth: number }[];
  language?: InterviewLanguage;
  preset?: PresetKey;
  difficulty?: DifficultyKey;
}): ChatMsg[] {
  if (params.language === 'en') {
    const lines = params.turns
      .map(
        (t, i) =>
          `${i + 1}. [${t.round}${t.depth ? ` · follow-up ${t.depth}` : ''}] Q: ${t.question}\n   A: ${t.answer.slice(0, 600)}`,
      )
      .join('\n');
    return [
      { role: 'system', content: `${BASE_EN}\nYou write the debrief report after a mock interview. ${JSON_ONLY_EN}` },
      {
        role: 'user',
        content: `Target role: ${params.jobTitle || 'Not specified'}
${presetRule(params.preset, true)}
${difficultyRule(params.difficulty, true)}

Full interview transcript:
${lines}

Produce the report in English:
- overallScore: integer 0-100 for the whole interview. Base it on the average of per-question scores, then adjust slightly for round coverage and weaknesses. Do not output a fixed score.
- roundScores: score and one-sentence comment per round (use English round names: Self-introduction / Professional / Behavioral / Reverse questions; only include rounds that actually happened)
- weaknesses: 3-5 specific weak points (e.g. "only described what was built, never the result or data")
- reviewPoints: 4-6 actionable review items
- summary: 2-3 sentences of overall feedback and next steps

Output exactly this JSON (the 0 is a placeholder; recompute from the actual transcript, do not copy):
{ "overallScore": 0, "roundScores": [{"round":"Self-introduction","score":0,"comment":"..."}], "weaknesses": ["..."], "reviewPoints": ["..."], "summary": "..." }`,
      },
    ];
  }
  const lines = params.turns
    .map((t, i) => `${i + 1}. [${t.round}${t.depth ? `·追问${t.depth}` : ''}] 问：${t.question}\n   答：${t.answer.slice(0, 500)}`)
    .join('\n');
  return [
    { role: 'system', content: `${BASE}\n你负责在模拟面试结束后出具复盘报告。${JSON_ONLY}` },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}
${presetRule(params.preset)}
${difficultyRule(params.difficulty)}

整场问答记录：
${lines}

请出具报告：
- overallScore：整场 0-100 的整数评分。必须以逐题得分的平均值为基准，再按轮次覆盖度与薄弱项微调，不同质量的场次必须拉开差距，禁止给出固定分数
- roundScores：每一轮的得分与一句点评（轮次名用：自我介绍 / 专业能力 / 行为面试 / 反问环节，只包含实际发生的轮次）
- weaknesses：3-5 条薄弱环节，要具体（如「讲项目时只说做了什么，没说结果数据」）
- reviewPoints：4-6 个建议复习点，可执行（如「把项目 X 的 QPS 从多少提升到多少补进答案」）
- summary：2-3 句总评与下一步建议

严格按以下 JSON 输出（示例里的 0 只是占位，必须按实际问答质量重新计算，禁止照抄）：
{ "overallScore": 0, "roundScores": [{"round":"自我介绍","score":0,"comment":"..."}], "weaknesses": ["..."], "reviewPoints": ["..."], "summary": "..." }`,
    },
  ];
}

export function iteratePrompt(params: {
  resumeText: string;
  currentResume: string;
  jobTitle: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}): ChatMsg[] {
  return [
    { role: 'system', content: `${BASE}\n你在和学生一起迭代简历，每轮都要给出可直接使用的改后版本。${JSON_ONLY}` },
    {
      role: 'user',
      content: `目标岗位：${params.jobTitle || '未指定'}

简历的初始版本：
"""
${params.resumeText}
"""

当前最新版本：
"""
${params.currentResume}
"""

对话记录（最近 8 条）：
${params.messages.slice(-8).map((m) => `${m.role === 'user' ? '学生' : '你'}：${m.content}`).join('\n')}

请回应当前这条消息：解释你改了什么、为什么改；如果学生要求修改，输出完整的最新简历全文（保留未改动部分的原文，不要缩写、不要省略号）。
如果没有新的改动需求（例如只是提问），revisedResume 可以为 null。

严格按以下 JSON 输出：
{ "reply": "给学生的回复，说明改动点与理由", "revisedResume": "完整简历全文或 null", "changes": ["改动点1", "改动点2"] }`,
    },
  ];
}

export function polishPrompt(guidedMarkdown: string, jobTitle: string): ChatMsg[] {
  return [
    { role: 'system', content: `${BASE}\n你负责把新手按模板填写的初稿润色成可投递版本，但不得编造原文没有的经历或数据。${JSON_ONLY}` },
    {
      role: 'user',
      content: `目标岗位：${jobTitle || '未指定'}

新手初稿：
"""
${guidedMarkdown}
"""

请润色：动词更有力、结果更具体（只能使用初稿已有的信息，缺数据就保留缺口并写成「待补充：xx%」，不要编造）、去掉空话、统一时态与格式。
输出 JSON：{ "resume": "润色后的完整简历 Markdown", "notes": ["改动说明1", "改动说明2"] }`,
    },
  ];
}

export function reviewCoachPrompt(params: { question: string; answer: string; performance: string }): ChatMsg[] {
  return [
    { role: 'system', content: `${BASE}\n你在帮学生把一次面试失败沉淀成可复习的经验。${JSON_ONLY}` },
    {
      role: 'user',
      content: `题目：${params.question}
我的回答：${params.answer || '（未填写）'}
我的实际表现：${params.performance || '（未填写）'}

请给出：improvement（可执行的改进点，2-3 句）、tags（2-4 个标签，如「STAR」「量化」「项目细节」）。
输出 JSON：{ "improvement": "...", "tags": ["..."] }`,
    },
  ];
}

/** 简历图片（扫描件/照片）结构化：固定五个字符串字段。 */
export function resumeImagePrompt(
  images: { mimeType: string; base64: string }[],
  fileName: string,
): ChatMsg[] {
  const parts: VisionPart[] = images.map((img) => ({
    type: 'image_url' as const,
    image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
  }));
  parts.push({
    type: 'text',
    text: `这是学生上传的简历图片（文件名：${fileName || '未命名'}，共 ${images.length} 页）。请识别并结构化，保留中文原文，不要编造图片里没有的信息。

输出要求：
1. basic：姓名、联系方式、求职意向等基本信息，用换行分隔；
2. education：教育背景（学校、专业、学历、时间、GPA、主修课程等）；
3. projects：项目经历（项目名、角色、做法、量化结果），保留分点换行；
4. skills：技能与证书；
5. rawText：你在图片中看到的全部文字（尽量按原顺序），控制在 500 字以内，用于用户对照校对。

某一部分确实没有内容时，输出空字符串 ""。所有字段都必须是字符串，不要使用数组或嵌套对象。
JSON 结构：{ "basic": "", "education": "", "projects": "", "skills": "", "rawText": "" }`,
  });
  return [
    {
      role: 'system',
      content: `${BASE}\n你擅长把扫描件/照片里的简历准确转成结构清晰的文字，识别不清楚的内容宁可留空也不猜测。${JSON_ONLY}`,
    },
    { role: 'user', content: parts },
  ];
}
