import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface SpeechAlternative {
  transcript: string;
}
interface SpeechResult {
  isFinal: boolean;
  0: SpeechAlternative;
}
interface SpeechResultList {
  length: number;
  [index: number]: SpeechResult;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechResultList;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
}
type SpeechCtor = new () => SpeechRecognitionLike;

function getCtor(): SpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export interface SpeechStats {
  durationSec: number;
  chars: number;
  charsPerMinute: number;
  pauses: number;
  fillers: number;
  /** 口头语密度，千分比。 */
  fillerRate: number;
}

export interface SpeechState {
  supported: boolean;
  listening: boolean;
  /** 非用户手动停止导致的中断（如静音、网络波动），需要提示用户继续。 */
  paused: boolean;
  interim: string;
  error: string | null;
  stats: SpeechStats | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
}

const FILLER_RE = /(嗯+|啊+|呃+|额+|然后|就是|那个|这个|其实|怎么说)/g;

function spokenChars(text: string): number {
  return (text.match(/[\u4e00-\u9fa5A-Za-z0-9]/g) || []).length;
}

/**
 * 浏览器语音输入（Web Speech API）。
 * 不支持时 supported=false，调用方应降级为纯文字输入并给出明确提示。
 */
export function useSpeech(onFinal: (text: string) => void, lang: 'zh' | 'en' = 'zh'): SpeechState {
  const ctor = useMemo(getCtor, []);
  const [listening, setListening] = useState(false);
  const [paused, setPaused] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<SpeechStats | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const manualStopRef = useRef(false);
  const erroredRef = useRef(false);
  const finalRef = useRef(onFinal);
  finalRef.current = onFinal;
  const startAtRef = useRef(0);
  const lastEventRef = useRef(0);
  const charsRef = useRef(0);
  const fillersRef = useRef(0);
  const pauseRef = useRef(0);

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      try {
        recRef.current?.abort();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const start = useCallback(() => {
    if (!ctor) {
      setError('当前浏览器不支持语音识别，请改用文字作答');
      return;
    }
    if (recRef.current) {
      try {
        recRef.current.abort();
      } catch {
        /* ignore */
      }
    }
    const rec = new ctor();
    rec.lang = lang === 'en' ? 'en-US' : 'zh-CN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let finalText = '';
      let draft = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else draft += r[0].transcript;
      }
      const now = Date.now();
      // 相邻识别结果间隔超过 1.5 秒，记一次停顿。
      if (lastEventRef.current && now - lastEventRef.current > 1500) pauseRef.current += 1;
      lastEventRef.current = now;
      setInterim(draft);
      if (finalText) {
        charsRef.current += spokenChars(finalText);
        fillersRef.current += (finalText.match(FILLER_RE) || []).length;
        setInterim('');
        finalRef.current(finalText);
      }
    };
    rec.onerror = (e) => {
      erroredRef.current = true;
      setPaused(false);
      const msg =
        e.error === 'not-allowed'
          ? '麦克风权限被拒绝，请在浏览器地址栏允许麦克风后重试'
          : e.error === 'no-speech'
            ? '没有听到声音，请靠近麦克风再试一次'
            : `语音识别出错（${e.error || '未知'}），请改用文字作答`;
      setError(msg);
      setListening(false);
    };
    rec.onend = () => {
      // 重启时旧实例的 onend 会晚到，不能把新会话误标为已暂停。
      if (recRef.current !== rec) return;
      setListening(false);
      setInterim('');
      // 手动停止或报错时不提示；其余中断（静音、网络波动）明确告知可继续。
      if (!manualStopRef.current && !erroredRef.current) setPaused(true);
    };
    manualStopRef.current = false;
    erroredRef.current = false;
    startAtRef.current = Date.now();
    lastEventRef.current = 0;
    charsRef.current = 0;
    fillersRef.current = 0;
    pauseRef.current = 0;
    setStats(null);
    setPaused(false);
    try {
      rec.start();
      recRef.current = rec;
      setError(null);
      setListening(true);
    } catch {
      setError('语音识别启动失败，请改用文字作答');
      setListening(false);
    }
  }, [ctor, lang]);

  const stop = useCallback(() => {
    manualStopRef.current = true;
    setPaused(false);
    try {
      recRef.current?.stop();
    } catch {
      /* ignore */
    }
    setListening(false);
    const durationSec = Math.max(1, Math.round((Date.now() - startAtRef.current) / 1000));
    const chars = charsRef.current;
    setStats({
      durationSec,
      chars,
      charsPerMinute: Math.round((chars / durationSec) * 60),
      pauses: pauseRef.current,
      fillers: fillersRef.current,
      fillerRate: chars ? Math.round((fillersRef.current / chars) * 1000) / 10 : 0,
    });
  }, []);

  const reset = useCallback(() => {
    setError(null);
    setPaused(false);
    setStats(null);
  }, []);

  return { supported: !!ctor, listening, paused, interim, error, stats, start, stop, reset };
}
