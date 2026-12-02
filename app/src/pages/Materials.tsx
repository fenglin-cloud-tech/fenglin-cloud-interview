import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useApp } from '../state';
import type { MaterialCheck, MaterialItem, MaterialSummary } from '../types';
import { Button, Callout, Card, Chip, EmptyState, ErrorState, Field, Modal, PageHeader, PageSkeleton } from '../components/ui';

const CATEGORIES = ['学业', '语言', '证书', '作品', '证件', '其他'];

const emptyForm = { name: '', category: '其他', available: true, expiresOn: '', note: '' };

/** 材料包管理：齐备 / 缺失 / 快过期，以及投递前一键检查。 */
export function Materials() {
  const { toast } = useApp();
  const [items, setItems] = useState<MaterialItem[]>([]);
  const [summary, setSummary] = useState<MaterialSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<MaterialCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MaterialItem | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .materials()
      .then((r) => {
        setItems(r.items);
        setSummary(r.summary);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : '加载失败'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm });
    setOpen(true);
  };
  const openEdit = (item: MaterialItem) => {
    setEditing(item);
    setForm({
      name: item.name,
      category: item.category,
      available: item.available === 1,
      expiresOn: item.expires_on || '',
      note: item.note,
    });
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) return toast('请填写材料名称', 'err');
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        available: form.available,
        expiresOn: form.expiresOn || null,
        note: form.note,
      };
      if (editing) await api.updateMaterial(editing.id, payload);
      else await api.createMaterial(payload);
      toast(editing ? '材料已更新' : '材料已添加', 'ok');
      setOpen(false);
      setCheck(null);
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '保存失败', 'err');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (item: MaterialItem) => {
    try {
      await api.updateMaterial(item.id, { available: item.available !== 1 });
      setCheck(null);
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '更新失败', 'err');
    }
  };

  const remove = async (item: MaterialItem) => {
    if (!window.confirm(`删除材料「${item.name}」？`)) return;
    try {
      await api.deleteMaterial(item.id);
      toast('已删除', 'ok');
      setCheck(null);
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '删除失败', 'err');
    }
  };

  const runCheck = async () => {
    setChecking(true);
    try {
      const result = await api.checkMaterials();
      setCheck(result);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : '检查失败', 'err');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="求职准备 · 材料包"
        title="投递材料包"
        desc="把成绩单、四六级、证书、作品集、证件照集中管理；投递前先跑一遍检查，别卡在资格审查。"
      />

      {loading && <PageSkeleton />}
      {error && !loading && <ErrorState message={error} onRetry={load} />}

      {!loading && !error && (
        <>
          <Card
            title="材料状态"
            subtitle={
              summary
                ? `共 ${summary.total} 项 · 齐备 ${summary.ready} · 缺失 ${summary.missing} · 快过期 ${summary.expiring}`
                : undefined
            }
            extra={
              <div className="row gap-8">
                <Button onClick={() => void runCheck()} loading={checking}>
                  投递前检查
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  添加材料
                </Button>
              </div>
            }
          >
            {check && (
              <Callout tone={check.ready ? (check.expiring.length ? 'warn' : 'ok') : 'warn'}>
                {check.advice}
                {check.missing.length > 0 && (
                  <div className="small">缺失：{check.missing.map((item) => item.name).join('、')}</div>
                )}
                {check.expiring.length > 0 && (
                  <div className="small">
                    快过期：{check.expiring.map((item) => `${item.name}（${item.reason}）`).join('、')}
                  </div>
                )}
              </Callout>
            )}
            {items.length === 0 ? (
              <EmptyState title="还没有材料" desc="先添加成绩单、四六级成绩单等常用材料。" />
            ) : (
              <ul className="material-list">
                {items.map((item) => (
                  <li key={item.id}>
                    <label className="material-check">
                      <input type="checkbox" checked={item.available === 1} onChange={() => void toggle(item)} />
                      <span>
                        <strong>{item.name}</strong>
                        <span className="muted small">
                          {item.category}
                          {item.expires_on ? ` · 有效期至 ${item.expires_on}` : ''}
                          {item.note ? ` · ${item.note}` : ''}
                        </span>
                      </span>
                    </label>
                    <span className="row gap-8">
                      <Chip tone={item.status === 'ready' ? 'green' : item.status === 'expiring' ? 'amber' : 'red'}>
                        {item.status === 'ready' ? '齐备' : item.status === 'expiring' ? '快过期' : '缺失'}
                      </Chip>
                      <Button size="sm" variant="ghost" onClick={() => openEdit(item)}>
                        编辑
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void remove(item)}>
                        删除
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      <Modal
        open={open}
        title={editing ? '编辑材料' : '添加材料'}
        onClose={() => setOpen(false)}
        footer={
          <div className="row gap-8">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void save()}>
              保存
            </Button>
          </div>
        }
      >
        <div className="form-row">
          <Field label="材料名称" required>
            <input className="input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label="分类">
            <select className="input" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-row">
          <Field label="有效期至" hint="过期或 30 天内到期会标成缺失 / 快过期">
            <input
              className="input"
              type="date"
              value={form.expiresOn}
              onChange={(e) => setForm((f) => ({ ...f, expiresOn: e.target.value }))}
            />
          </Field>
          <Field label="是否已备齐">
            <label className="row gap-8">
              <input
                type="checkbox"
                checked={form.available}
                onChange={(e) => setForm((f) => ({ ...f, available: e.target.checked }))}
              />
              <span className="small">已经拿到可用版本</span>
            </label>
          </Field>
        </div>
        <Field label="备注">
          <textarea className="input" rows={3} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
        </Field>
      </Modal>
    </div>
  );
}
