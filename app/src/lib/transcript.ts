import type { Session, Turn } from '../types';
import { ROUND_LABEL } from './format';

export interface TranscriptSection {
  key: string;
  title: string;
  turns: Turn[];
}

export type AnswerState = 'answered' | 'skipped' | 'pending';

export function answerState(turn: Turn): AnswerState {
  if (turn.skipped === 1) return 'skipped';
  return turn.answer && turn.answer.trim() ? 'answered' : 'pending';
}

/** 按计划轮次分组；计划外的轮次（旧数据）追加在末尾，保证不丢题。 */
export function transcriptSections(session: Session): TranscriptSection[] {
  const sections: TranscriptSection[] = [];
  for (const round of session.plan) {
    const turns = session.turns.filter((t) => t.round_key === round.key);
    if (turns.length) sections.push({ key: round.key, title: `第 ${round.numeral} 轮 · ${round.name}`, turns });
  }
  const known = new Set(sections.map((s) => s.key));
  for (const key of [...new Set(session.turns.map((t) => t.round_key))]) {
    if (known.has(key)) continue;
    const turns = session.turns.filter((t) => t.round_key === key);
    if (turns.length) sections.push({ key, title: ROUND_LABEL[key] || key, turns });
  }
  return sections;
}

export function transcriptMeta(session: Session): string[] {
  const job = session.job ? `${session.job.title}${session.job.company ? ` · ${session.job.company}` : ''}` : '未关联岗位';
  const resume = session.resume ? session.resume.title : '未关联简历';
  const language = session.interview.language === 'en' ? '英文面试' : '中文面试';
  const time = session.interview.started_at.replace('T', ' ').slice(0, 16);
  return [`岗位：${job}`, `简历：${resume}`, `时间：${time}`, `语言：${language}`];
}

/** 复制用的纯文本：轮次、题目、回答与追问都保留，未作答如实标注。 */
export function transcriptText(session: Session): string {
  const lines: string[] = ['模拟面试逐字稿', ''];
  for (const meta of transcriptMeta(session)) lines.push(meta);
  for (const section of transcriptSections(session)) {
    lines.push('', `【${section.title}】`);
    let base = 0;
    for (const turn of section.turns) {
      const state = answerState(turn);
      if (turn.depth === 0) base += 1;
      const label = turn.depth > 0 ? `追问${turn.focusLabel ? `（${turn.focusLabel}）` : ''}` : `Q${base}`;
      lines.push('', `${label}. ${turn.question}`);
      if (state === 'answered') lines.push(`答：${turn.answer!.trim()}`);
      else if (state === 'skipped') lines.push('答：（已跳过，未作答）');
      else lines.push('答：（未作答）');
    }
  }
  return lines.join('\n');
}
