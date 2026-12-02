export interface RoundDef {
  key: 'intro' | 'professional' | 'behavioral' | 'reverse';
  name: string;
  numeral: string;
  desc: string;
  count: number;
}

export type InterviewLanguage = 'zh' | 'en';

export const ROUNDS: RoundDef[] = [
  { key: 'intro', name: '自我介绍', numeral: '壹', desc: '一段 1～2 分钟、有记忆点的自我介绍', count: 1 },
  { key: 'professional', name: '专业能力', numeral: '贰', desc: '围绕简历里的项目、技能与目标岗位发问', count: 3 },
  { key: 'behavioral', name: '行为面试', numeral: '叁', desc: '用 STAR 讲清一段真实经历', count: 2 },
  { key: 'reverse', name: '反问环节', numeral: '肆', desc: '向面试官提问，展示你的判断力', count: 1 },
];

const EN_ROUNDS: Record<RoundDef['key'], { name: string; numeral: string; desc: string }> = {
  intro: { name: 'Self-introduction', numeral: 'I', desc: 'A 1-2 minute introduction with a clear hook' },
  professional: { name: 'Professional', numeral: 'II', desc: 'Questions about projects, skills and the target role' },
  behavioral: { name: 'Behavioral', numeral: 'III', desc: 'Tell one real story with STAR' },
  reverse: { name: 'Reverse questions', numeral: 'IV', desc: 'Ask the interviewer questions that show judgment' },
};

export function roundsFor(language: InterviewLanguage = 'zh'): RoundDef[] {
  if (language !== 'en') return ROUNDS;
  return ROUNDS.map((r) => ({ ...r, ...EN_ROUNDS[r.key] }));
}

export function roundByKey(key: string, language: InterviewLanguage = 'zh'): RoundDef {
  const base = ROUNDS.find((r) => r.key === key) || ROUNDS[0];
  return language === 'en' ? { ...base, ...EN_ROUNDS[base.key] } : base;
}

export const TOTAL_BASE_QUESTIONS = ROUNDS.reduce((s, r) => s + r.count, 0);

/* ---------------- MOD-09：面试预设 ---------------- */

export type PresetKey = 'technical' | 'standard' | 'hr' | 'stress' | 'behavioral';

export interface PresetDef {
  key: PresetKey;
  name: string;
  desc: string;
  rounds: RoundDef['key'][];
  counts: Partial<Record<RoundDef['key'], number>>;
  /** 低于该分数触发追问（标准面沿用全局 72 分阈值）。 */
  followupThreshold: number;
  /** 追问最大层数。 */
  maxDepth: number;
  /** 反馈与报告的语气侧重。 */
  tone: PresetKey;
}

export const PRESETS: PresetDef[] = [
  {
    key: 'technical',
    name: '技术面',
    desc: '围绕简历项目连续追细节：怎么做的、为什么这么做、数据从哪来',
    rounds: ['intro', 'professional', 'behavioral', 'reverse'],
    counts: { professional: 4, behavioral: 1 },
    followupThreshold: 75,
    maxDepth: 3,
    tone: 'technical',
  },
  {
    key: 'standard',
    name: '标准面',
    desc: '自我介绍 → 专业 → 行为 → 反问，最接近常规校招流程',
    rounds: ['intro', 'professional', 'behavioral', 'reverse'],
    counts: {},
    followupThreshold: 72,
    maxDepth: 2,
    tone: 'standard',
  },
  {
    key: 'hr',
    name: 'HR 面',
    desc: '重点考察动机、稳定性、沟通与团队协作，追问更偏行为细节',
    rounds: ['intro', 'behavioral', 'reverse'],
    counts: { behavioral: 3 },
    followupThreshold: 78,
    maxDepth: 1,
    tone: 'hr',
  },
  {
    key: 'stress',
    name: '压力面',
    desc: '高压追问，几乎每个回答都会被继续深挖，评分更严格',
    rounds: ['intro', 'professional', 'behavioral'],
    counts: { professional: 4, behavioral: 2 },
    followupThreshold: 88,
    maxDepth: 2,
    tone: 'stress',
  },
  {
    key: 'behavioral',
    name: '行为面',
    desc: '全行为题，重点看 STAR 完整度、复盘深度与个人贡献',
    rounds: ['intro', 'behavioral', 'reverse'],
    counts: { behavioral: 4 },
    followupThreshold: 80,
    maxDepth: 2,
    tone: 'behavioral',
  },
];

export function isPresetKey(value: unknown): value is PresetKey {
  return (
    value === 'technical' ||
    value === 'standard' ||
    value === 'hr' ||
    value === 'stress' ||
    value === 'behavioral'
  );
}

/* ---------------- 难度：温和 / 标准 / 高压 ---------------- */

export type DifficultyKey = 'gentle' | 'standard' | 'high';

export interface DifficultyDef {
  key: DifficultyKey;
  name: string;
  desc: string;
  thresholdDelta: number;
  depthDelta: number;
}

export const DIFFICULTIES: DifficultyDef[] = [
  { key: 'gentle', name: '温和', desc: '允许补充和停顿，追问更少，先建立表达信心', thresholdDelta: 8, depthDelta: -1 },
  { key: 'standard', name: '标准', desc: '常规校招强度，答得含糊才会追问', thresholdDelta: 0, depthDelta: 0 },
  { key: 'high', name: '高压', desc: '更快打断、更密集追问，适合冲刺真实高压场', thresholdDelta: -8, depthDelta: 1 },
];

export function isDifficultyKey(value: unknown): value is DifficultyKey {
  return value === 'gentle' || value === 'standard' || value === 'high';
}

export function difficultyByKey(key: string | undefined): DifficultyDef {
  return DIFFICULTIES.find((d) => d.key === key) || DIFFICULTIES[1];
}

/** 角色阈值 + 难度偏移，限制在 20-100、追问 0-4 层。 */
export function effectiveThreshold(preset: PresetKey, difficulty: DifficultyKey): number {
  const def = presetByKey(preset);
  const delta = difficultyByKey(difficulty).thresholdDelta;
  return Math.max(20, Math.min(100, def.followupThreshold + delta));
}

export function effectiveMaxDepth(preset: PresetKey, difficulty: DifficultyKey): number {
  const def = presetByKey(preset);
  const delta = difficultyByKey(difficulty).depthDelta;
  return Math.max(0, Math.min(4, def.maxDepth + delta));
}

/**
 * 自适应难度：手动三档作为上下限，当前难度随最近作答质量浮动。
 * 质量分高且有结构/数据支撑 → 升一档；空泛 → 退回更具体的场景。
 */
export function adaptDifficulty(
  base: DifficultyKey,
  recentScores: number[],
  evidenceBonus = 0,
): { effective: DifficultyKey; avg: number | null; reason: string } {
  const order: DifficultyKey[] = ['gentle', 'standard', 'high'];
  const baseIndex = order.indexOf(base);
  const range: [number, number] = base === 'gentle' ? [0, 1] : base === 'high' ? [1, 2] : [0, 2];
  if (!recentScores.length) {
    return { effective: base, avg: null, reason: '还没有足够作答，先按手动难度' };
  }
  const avg = Math.round(
    recentScores.reduce((sum, score) => sum + score, 0) / recentScores.length + evidenceBonus,
  );
  let next = baseIndex;
  if (avg >= 82) next = Math.min(range[1], baseIndex + 1);
  else if (avg < 55) next = Math.max(range[0], baseIndex - 1);
  const reason =
    next > baseIndex
      ? `最近回答平均 ${avg} 分，自动加深一档追问`
      : next < baseIndex
        ? `最近回答平均 ${avg} 分，自动退回更具体的场景`
        : `最近回答平均 ${avg} 分，维持当前难度`;
  return { effective: order[next], avg, reason };
}

export function presetByKey(key: string | undefined): PresetDef {
  return PRESETS.find((p) => p.key === key) || PRESETS[0];
}

export function roundsForPreset(preset: PresetKey, language: InterviewLanguage = 'zh'): RoundDef[] {
  const def = presetByKey(preset);
  return def.rounds.map((key) => {
    const base = roundByKey(key, language);
    return { ...base, count: def.counts[key] ?? base.count };
  });
}

export const FOLLOWUP_FOCUS_LABEL: Record<string, string> = {
  project_detail: '项目细节',
  data_source: '数据来源',
  personal_contribution: '个人贡献',
};
