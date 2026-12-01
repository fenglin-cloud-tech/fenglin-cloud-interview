import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useApp } from '../state';
import type { Resume } from '../types';
import { formatDateTime } from '../lib/format';
import { detectTextLanguage, isEnglishText } from '../lib/lang';
import { ResumeCheckPanel } from '../components/ResumeCheckPanel';
import { Button, Card, Chip, EmptyState, ErrorState, Field, Modal, PageHeader, PageSkeleton } from '../components/ui';

const SOURCE_LABEL: Record<string, string> = {
  manual: '手动创建',
  template: '模板生成',
  ai: 'AI 修改',
};

/** 英文简历骨架：只在正文为空时写入，不覆盖已有内容。 */
const EN_TEMPLATE = `# Your Name

## Contact
- Email · Phone · City
- LinkedIn / GitHub (optional)

## Education
- University · Major · Degree · Graduation year

## Projects
### Project Name (Role)
- What you built, how you built it, and the measurable result.

## Skills
- Java / Spring Boot / MySQL / Redis
`;

export function Resumes() {
  const navigate = useNavigate();
  const { resumes, jobs, refreshResumes, setActiveResume, activeResume, toast } = useApp();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Resume | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState<Resume | null>(null);
  const [checking, setChecking] = useState<Resume | null>(null);
  const [form, setForm] = useState({ title: '', content: '', jobId: '' });
  const [formLang, setFormLang] = useState<'zh' | 'en'>('zh');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const byId = useMemo(() => new Map(resumes.map((r) => [r.id, r])), [resumes]);
  const chains = useMemo(() => {
    const rootOf = (r: Resume): Resume => {
      let cur = r;
      for (let guard = 0; cur.parent_id && byId.get(cur.parent_id) && guard < 20; guard += 1) {
        cur = byId.get(cur.parent_id)!;
      }
      return cur;
    };
    const map = new Map<number, Resume[]>();
    for (const r of resumes) {
      const root = rootOf(r);
      const list = map.get(root.id) || [];
      list.push(r);
      map.set(root.id, list);
    }
    return [...map.values()]
      .map((list) => [...list].sort((a, b) => a.id - b.id))
      .filter((list) => list.length > 1)
      .sort((a, b) => b.length - a.length);
  }, [resumes, byId]);

  const load = () => {
    setLoading(true);
    setError(null);
    refreshResumes()
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const openCreate = () => {
    setForm({ title: '', content: '', jobId: '' });
    setFormLang('zh');
    setEditing(null);
    setCreating(true);
  };
  const openEdit = (r: Resume) => {
    setForm({ title: r.title, content: r.content, jobId: r.job_id ? String(r.job_id) : '' });
    setFormLang(detectTextLanguage(r.content));
    setEditing(r);
    setCreating(true);
  };
  const switchFormLang = (lang: 'zh' | 'en') => {
    setFormLang(lang);
    if (lang === 'en' && !form.content.trim()) {
      setForm((f) => ({ ...f, content: EN_TEMPLATE }));
    }
  };

  const save = async () => {
    if (!form.title.trim()) return toast('请填写简历标题', 'err');
    if (form.content.trim().length < 20) return toast('简历内容至少 20 字', 'err');
    setSaving(true);
    try {
      if (editing) {
        await api.updateResume(editing.id, {
          title: form.title.trim(),
          content: form.content,
          jobId: form.jobId ? Number(form.jobId) : null,
        });
        toast('已保存修改', 'ok');
      } else {
        await api.createResume({
          title: form.title.trim(),
          content: form.content,
          jobId: form.jobId ? Number(form.jobId) : null,
          source: 'manual',
        });
        toast('简历已创建', 'ok');
      }
      await refreshResumes();
      setCreating(false);
      setEditing(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '保存失败', 'err');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirming) return;
    try {
      await api.deleteResume(confirming.id);
      await refreshResumes();
      toast('已删除', 'ok');
      setConfirming(null);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '删除失败', 'err');
    }
  };

  const importFile = async (file: File) => {
    let text = '';
    try {
      text = await file.text();
    } catch {
      return toast('文件读取失败，请换一个文件重试', 'err');
    }
    if (!text.trim()) return toast('文件是空的，请换一个文件', 'err');
    // 直接打开编辑弹窗并填好内容；不能只写 form，否则用户再点「新建简历」会被 openCreate 重置掉
    setEditing(null);
    setFormLang(detectTextLanguage(text));
    setForm({ title: file.name.replace(/\.[^.]+$/, ''), content: text, jobId: '' });
    setCreating(true);
    toast('文件已读入，确认内容后保存', 'ok');
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="数据 · 多份简历"
        title="我的简历"
        desc="同一份经历可以针对不同岗位改出多个版本。面试出题会读取当前选中的简历。"
        actions={
          <>
            <input
              type="file"
              accept=".md,.markdown,.txt"
              hidden
              ref={fileRef}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
                e.target.value = '';
              }}
            />
            <Button onClick={() => fileRef.current?.click()}>导入 .md/.txt</Button>
            <Button onClick={() => navigate('/import')}>导入 PDF / 图片</Button>
            <Button variant="ink" onClick={openCreate}>
              新建简历
            </Button>
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={load} />}
      {loading && <PageSkeleton variant="cards" label="正在读取简历" />}

      {!loading && resumes.length === 0 && (
        <Card>
          <EmptyState
            icon="✎"
            title="还没有简历"
            desc="第一次用？从模板库按引导填一份，比对着空白页硬写快得多。"
            action={
              <div className="row gap-8">
                <Button variant="ink" onClick={() => navigate('/templates')}>
                  去模板库
                </Button>
                <Button onClick={openCreate}>我自己粘贴</Button>
              </div>
            }
          />
        </Card>
      )}

      {chains.length > 0 && (
        <Card title="版本谱系" subtitle="「另存新版」会自动记录派生关系；可对比首尾两版">
          <ul className="checklist">
            {chains.map((chain) => (
              <li key={chain[0].id}>
                <span className="check-mark">↳</span>
                <span>{chain.map((c) => `#${c.id} ${c.title}`).join(' → ')}</span>
                <button
                  className="link-btn"
                  onClick={() =>
                    navigate(`/resumes/compare?a=${chain[0].id}&b=${chain[chain.length - 1].id}`)
                  }
                >
                  对比首尾
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="resume-grid">
        {resumes.map((r) => (
          <Card key={r.id} className={`resume-card ${activeResume?.id === r.id ? 'is-active' : ''}`}>
            <div className="resume-head">
              <div>
                <h3>{r.title}</h3>
                <div className="chip-row">
                  <Chip tone="ink">{SOURCE_LABEL[r.source] || r.source}</Chip>
                  {isEnglishText(r.content) && <Chip tone="blue">英文</Chip>}
                  {r.job_title && <Chip tone="blue">{r.job_title}</Chip>}
                  {r.parent_id && byId.get(r.parent_id) && (
                    <Chip tone="default">派生自 #{r.parent_id}</Chip>
                  )}
                  {activeResume?.id === r.id && <Chip tone="green">当前使用</Chip>}
                </div>
              </div>
              <div className="resume-date">{formatDateTime(r.updated_at)}</div>
            </div>
            <p className="resume-excerpt">{r.content.replace(/[#*]/g, '').slice(0, 120)}…</p>
            <div className="resume-stats">
              <span>{r.content.replace(/\s/g, '').length} 字</span>
              <span>{r.analysis_count ?? 0} 次 JD 诊断</span>
              <span>{r.interview_count ?? 0} 场面试</span>
              <span>{r.application_count ?? 0} 次投递</span>
            </div>
            <div className="row gap-8 wrap">
              <Button size="sm" variant="ink" onClick={() => navigate(`/optimize?resumeId=${r.id}`)}>
                去优化
              </Button>
              <Button size="sm" onClick={() => openEdit(r)}>
                编辑
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setChecking(r)}>
                投递前自检
              </Button>
              {r.parent_id && byId.get(r.parent_id) && (
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => navigate(`/resumes/compare?a=${r.parent_id}&b=${r.id}`)}
                >
                  对比父版
                </Button>
              )}
              {activeResume?.id !== r.id && (
                <Button size="sm" variant="quiet" onClick={() => void setActiveResume(r.id).then(() => toast('已设为当前简历', 'ok'))}>
                  设为当前
                </Button>
              )}
              <Button
                size="sm"
                variant="quiet"
                onClick={() =>
                  navigate(`/interviews?resumeId=${r.id}&lang=${isEnglishText(r.content) ? 'en' : 'zh'}`)
                }
              >
                用它面试
              </Button>
              <button className="danger-link" onClick={() => setConfirming(r)}>
                删除
              </button>
            </div>
          </Card>
        ))}
      </div>

      <Modal
        open={creating}
        title={editing ? '编辑简历' : '新建简历'}
        onClose={() => setCreating(false)}
        wide
        footer={
          <>
            <Button variant="quiet" onClick={() => setCreating(false)}>
              取消
            </Button>
            <Button variant="ink" onClick={() => void save()} loading={saving}>
              保存
            </Button>
          </>
        }
      >
        <div className="row gap-8 wrap" style={{ marginBottom: 8 }}>
          <div className="seg" role="group" aria-label="简历语言">
            <button
              type="button"
              className={formLang === 'zh' ? 'on' : ''}
              aria-pressed={formLang === 'zh'}
              onClick={() => switchFormLang('zh')}
            >
              中文
            </button>
            <button
              type="button"
              className={formLang === 'en' ? 'on' : ''}
              aria-pressed={formLang === 'en'}
              onClick={() => switchFormLang('en')}
            >
              English
            </button>
          </div>
          {form.content.trim() && <Chip tone="ink">{isEnglishText(form.content) ? '英文简历' : '中文简历'}</Chip>}
          {formLang === 'en' && !form.content.trim() && <span className="muted small">选择 English 会自动填入英文骨架</span>}
        </div>
        <Field
          label="简历标题"
          required
          hint={formLang === 'en' ? '例如：Backend Intern · Resume v3' : '例如：Java 后端实习 · 第 3 版'}
        >
          <input className="input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
        </Field>
        <Field label="关联目标岗位" hint="关联后，JD 分析与会话会默认带上这个岗位">
          <select className="input" value={form.jobId} onChange={(e) => setForm((f) => ({ ...f, jobId: e.target.value }))}>
            <option value="">不关联</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="简历正文"
          required
          hint={
            formLang === 'en'
              ? 'Markdown headings recommended (## Education, ## Projects…); plain text works too.'
              : '支持 Markdown 标题（## 板块名），也支持纯文本'
          }
        >
          <textarea
            className="textarea mono"
            rows={16}
            value={form.content}
            onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
            placeholder={
              formLang === 'en'
                ? '# Your Name\n\n## Education\n...\n\n## Projects\n...'
                : '# 张同学\n\n## 教育背景\n...\n\n## 项目经历\n...'
            }
          />
        </Field>
      </Modal>

      <Modal
        open={!!checking}
        title="投递前自检"
        onClose={() => setChecking(null)}
        wide
        footer={
          <Button variant="quiet" onClick={() => setChecking(null)}>
            关闭
          </Button>
        }
      >
        {checking && (
          <>
            <p className="muted small">
              检查对象：{checking.title}。自检只读，不会修改或保存简历。
            </p>
            <ResumeCheckPanel content={checking.content} />
          </>
        )}
      </Modal>

      <Modal
        open={!!confirming}
        title="删除简历"
        onClose={() => setConfirming(null)}
        footer={
          <>
            <Button variant="quiet" onClick={() => setConfirming(null)}>
              再想想
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              确认删除
            </Button>
          </>
        }
      >
        <p>
          确定删除「{confirming?.title}」吗？关联的 JD 分析记录会保留，但面试出题将无法再使用这份简历。
        </p>
      </Modal>
    </div>
  );
}
