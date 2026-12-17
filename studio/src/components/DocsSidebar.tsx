import {useEffect, useId, useMemo, useRef, useState} from 'react';
import {Check, FilePlus, FolderPlus, Pencil, Search, Trash2, Waves, X} from 'lucide-react';
import {
  buildDocTemplate,
  defaultTemplateForGroup,
  DOC_TEMPLATES,
  type DocTemplateId,
} from '../doc-templates.ts';
import type {StudioRepoState} from '../api.ts';
import type {EditableGroup} from '../tree-ops.ts';

type CreatorMode = null | 'doc' | 'group';

export function DocsSidebar({
  state,
  groups,
  titleByDoc,
  selectedDocId,
  saving,
  onSelectDoc,
  onCreateDoc,
  onCreateGroup,
  onRenameGroup,
  onDeleteEmptyGroup,
}: {
  state: StudioRepoState;
  groups: EditableGroup[];
  titleByDoc: Map<string, string>;
  selectedDocId: string;
  saving: boolean;
  onSelectDoc: (docId: string) => void;
  onCreateDoc: (params: {slug: string; title: string; groupId: string; content: string}) => Promise<void>;
  onCreateGroup: (title: string) => Promise<void>;
  onRenameGroup: (groupId: string, nextTitle: string) => Promise<void>;
  onDeleteEmptyGroup: (groupId: string) => Promise<void>;
}) {
  const subGroupCount = useMemo(() => groups.filter(g => g.isSubGroup).length, [groups]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [creatorMode, setCreatorMode] = useState<CreatorMode>(null);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocSlug, setNewDocSlug] = useState('');
  const [newDocGroup, setNewDocGroup] = useState(
    () => groups.find(g => g.id === 'give-first')?.id ?? groups[0]?.id ?? '',
  );
  const [newDocTemplate, setNewDocTemplate] = useState<DocTemplateId>(() =>
    defaultTemplateForGroup(groups.find(g => g.id === 'give-first')?.id ?? groups[0]?.id ?? ''),
  );
  const [templateTouched, setTemplateTouched] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<string | null>(null);

  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const slugInputRef = useRef<HTMLInputElement>(null);
  const groupInputRef = useRef<HTMLInputElement>(null);
  const lastCompositionEndRef = useRef<number>(-1);
  const formErrorId = useId();

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) return groups;
    return groups
      .map(g => ({
        ...g,
        pages: g.pages.filter(p => {
          const title = (titleByDoc.get(p.doc) ?? p.doc).toLowerCase();
          return title.includes(normalizedQuery) || p.doc.toLowerCase().includes(normalizedQuery);
        }),
      }))
      .filter(g => g.pages.length > 0 || g.label.toLowerCase().includes(normalizedQuery));
  }, [groups, normalizedQuery, titleByDoc]);

  const shouldGuardImeEnter = (e: React.KeyboardEvent): boolean => {
    if (e.key !== 'Enter') return false;
    const native = e.nativeEvent as KeyboardEvent;
    if (native.isComposing || native.keyCode === 229) return true;
    if (lastCompositionEndRef.current > 0 && performance.now() - lastCompositionEndRef.current < 500) {
      lastCompositionEndRef.current = -1;
      return true;
    }
    return false;
  };

  const closeCreator = () => {
    setCreatorMode(null);
    setFormError(null);
    setInvalidField(null);
    setTemplateTouched(false);
  };

  const handleSubmitDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newDocTitle.trim();
    if (!title) {
      setInvalidField('title');
      setFormError('请输入页面标题');
      titleInputRef.current?.focus();
      return;
    }
    const manualSlug = newDocSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const titleAscii = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const rand = Math.random().toString(36).slice(2, 6);
    const slug = manualSlug || (titleAscii ? `${titleAscii}-${rand}` : `p-${stamp}-${rand}`);
    setFormError(null);
    setInvalidField(null);
    try {
      await onCreateDoc({
        slug,
        title,
        groupId: newDocGroup || groups[0]?.id || '',
        content: buildDocTemplate(newDocTemplate, title),
      });
      setNewDocSlug('');
      setNewDocTitle('');
      closeCreator();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '新建失败');
    }
  };

  const handleSubmitGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newGroupName.trim();
    if (!title) {
      setInvalidField('group');
      setFormError('请输入分组名称');
      groupInputRef.current?.focus();
      return;
    }
    setFormError(null);
    setInvalidField(null);
    try {
      await onCreateGroup(title);
      setNewGroupName('');
      closeCreator();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '新建失败');
    }
  };

  return (
    <aside className="docs-sidebar ux-scroll-fade-y" aria-label="文档目录">
      <div className="row-between" style={{padding: '0 4px 8px'}}>
        <span className="muted" style={{fontSize: 12, fontWeight: 600}}>
          目录 <span className="mono ux-tabular" style={{marginLeft: 4}}>{state.headSha.slice(0, 7)}</span>
        </span>
        <div className="row" style={{gap: 2}}>
          <button
            type="button"
            className="btn btn-icon ux-btn-squish"
            aria-label="筛选目录"
            aria-expanded={searchOpen}
            onClick={() => {
              setSearchOpen(v => {
                if (v) setSearchQuery('');
                return !v;
              });
            }}
          >
            <Search size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon ux-btn-squish"
            aria-label="新建页面"
            aria-expanded={creatorMode === 'doc'}
            onClick={() => {
              setFormError(null);
              setInvalidField(null);
              setTemplateTouched(false);
              const preferredGroup = groups.find(g => g.id === 'give-first')?.id ?? groups[0]?.id ?? '';
              if (!groups.some(g => g.id === newDocGroup)) {
                setNewDocGroup(preferredGroup);
                setNewDocTemplate(defaultTemplateForGroup(preferredGroup));
              }
              setCreatorMode(m => (m === 'doc' ? null : 'doc'));
            }}
          >
            <FilePlus size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-icon ux-btn-squish"
            aria-label="新建分组"
            aria-expanded={creatorMode === 'group'}
            onClick={() => {
              setFormError(null);
              setInvalidField(null);
              setCreatorMode(m => (m === 'group' ? null : 'group'));
            }}
          >
            <FolderPlus size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="inline-search" hidden={!searchOpen}>
        <input
          ref={searchInputRef}
          className="input"
          placeholder="筛选标题或 slug"
          aria-label="筛选目录"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              setSearchQuery('');
              setSearchOpen(false);
            }
          }}
        />
      </div>

      <div
        className="inline-creator"
        hidden={!creatorMode}
        onKeyDown={e => {
          if (e.key === 'Escape') closeCreator();
        }}
      >
        {creatorMode === 'doc' ? (
          <form
            className="studio-form"
            noValidate
            onSubmit={e => void handleSubmitDoc(e)}
            onKeyDown={e => {
              if (shouldGuardImeEnter(e)) e.preventDefault();
            }}
          >
            <div className="row-between">
              <strong style={{fontSize: 12.5}}>新建页面</strong>
              <button type="button" className="btn btn-icon" aria-label="关闭" onClick={closeCreator}>
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <input
              ref={titleInputRef}
              className="input"
              placeholder="标题"
              aria-label="页面标题"
              aria-invalid={invalidField === 'title' || undefined}
              aria-describedby={invalidField === 'title' && formError ? formErrorId : undefined}
              value={newDocTitle}
              onCompositionEnd={() => {
                lastCompositionEndRef.current = performance.now();
              }}
              onChange={e => setNewDocTitle(e.target.value)}
            />
            <input
              ref={slugInputRef}
              className="input mono"
              placeholder="英文 slug（可留空自动生成）"
              aria-label="页面 slug"
              aria-invalid={invalidField === 'slug' || undefined}
              aria-describedby={invalidField === 'slug' && formError ? formErrorId : undefined}
              value={newDocSlug}
              onCompositionEnd={() => {
                lastCompositionEndRef.current = performance.now();
              }}
              onChange={e => setNewDocSlug(e.target.value)}
            />
            <select
              className="select"
              aria-label="所属分组"
              value={newDocGroup}
              onChange={e => {
                const nextGroup = e.target.value;
                setNewDocGroup(nextGroup);
                if (!templateTouched) {
                  setNewDocTemplate(defaultTemplateForGroup(nextGroup));
                }
              }}
            >
              {groups.map(g => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
            <select
              className="select"
              aria-label="页面模板"
              value={newDocTemplate}
              onChange={e => {
                setTemplateTouched(true);
                setNewDocTemplate(e.target.value as DocTemplateId);
              }}
            >
              {DOC_TEMPLATES.map(tpl => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.label}
                </option>
              ))}
            </select>
            {formError ? (
              <span id={formErrorId} className="field-error" role="alert">
                {formError}
              </span>
            ) : null}
            <button type="submit" className="btn btn-primary ux-btn-squish" disabled={saving}>
              创建
            </button>
          </form>
        ) : (
          <form
            className="studio-form"
            noValidate
            onSubmit={e => void handleSubmitGroup(e)}
            onKeyDown={e => {
              if (shouldGuardImeEnter(e)) e.preventDefault();
            }}
          >
            <div className="row-between">
              <strong style={{fontSize: 12.5}}>新建分组</strong>
              <button type="button" className="btn btn-icon" aria-label="关闭" onClick={closeCreator}>
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <input
              ref={groupInputRef}
              className="input"
              placeholder="分组名"
              aria-label="分组名称"
              aria-invalid={invalidField === 'group' || undefined}
              aria-describedby={invalidField === 'group' && formError ? formErrorId : undefined}
              value={newGroupName}
              onCompositionEnd={() => {
                lastCompositionEndRef.current = performance.now();
              }}
              onChange={e => setNewGroupName(e.target.value)}
            />
            {formError ? (
              <span id={formErrorId} className="field-error" role="alert">
                {formError}
              </span>
            ) : null}
            <button type="submit" className="btn btn-primary ux-btn-squish" disabled={saving}>
              添加
            </button>
          </form>
        )}
      </div>

      {filteredGroups.map(group => {
        const canDeleteGroup = group.isSubGroup && group.pages.length === 0 && subGroupCount > 1;
        return (
          <div key={group.id}>
            {renamingGroupId === group.id ? (
              <form
                className="studio-form"
                style={{padding: '6px 4px'}}
                noValidate
                onSubmit={async e => {
                  e.preventDefault();
                  await onRenameGroup(group.id, renameDraft);
                  setRenamingGroupId(null);
                }}
                onKeyDown={e => {
                  if (e.key === 'Escape') setRenamingGroupId(null);
                  if (shouldGuardImeEnter(e)) e.preventDefault();
                }}
              >
                <div className="row" style={{gap: 4}}>
                  <input
                    className="input"
                    style={{flex: 1, minBlockSize: 30, padding: '4px 8px'}}
                    aria-label="新分组名称"
                    value={renameDraft}
                    autoFocus
                    onCompositionEnd={() => {
                      lastCompositionEndRef.current = performance.now();
                    }}
                    onChange={e => setRenameDraft(e.target.value)}
                  />
                  <button type="submit" className="btn btn-icon" aria-label="保存分组名" disabled={saving}>
                    <Check size={14} aria-hidden="true" />
                  </button>
                  <button type="button" className="btn btn-icon" aria-label="取消重命名" onClick={() => setRenamingGroupId(null)}>
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </form>
            ) : (
              <div className="sidebar-group-row">
                <span className="sidebar-group-title">{group.label}</span>
                {confirmDeleteGroupId === group.id ? (
                  <span className="row" style={{gap: 2}}>
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{padding: '2px 6px', minBlockSize: 26, fontSize: 12}}
                      disabled={saving}
                      onClick={async () => {
                        await onDeleteEmptyGroup(group.id);
                        setConfirmDeleteGroupId(null);
                      }}
                    >
                      删除
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{padding: '2px 6px', minBlockSize: 26, fontSize: 12}}
                      onClick={() => setConfirmDeleteGroupId(null)}
                    >
                      取消
                    </button>
                  </span>
                ) : (
                  <span className="group-actions">
                    <button
                      type="button"
                      className="btn btn-icon"
                      aria-label={`重命名 ${group.title}`}
                      onClick={() => {
                        setConfirmDeleteGroupId(null);
                        setRenamingGroupId(group.id);
                        setRenameDraft(group.title);
                      }}
                    >
                      <Pencil size={12} aria-hidden="true" />
                    </button>
                    {canDeleteGroup ? (
                      <button
                        type="button"
                        className="btn btn-icon btn-danger"
                        aria-label={`删除空分组 ${group.title}`}
                        onClick={() => setConfirmDeleteGroupId(group.id)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    ) : null}
                  </span>
                )}
              </div>
            )}

            {group.pages.length === 0 ? (
              <div className="tree-empty muted">空</div>
            ) : (
              group.pages.map(p => (
                <button
                  key={p.doc}
                  type="button"
                  className={`tree-item ${selectedDocId === p.doc ? 'is-selected' : ''}`}
                  onClick={() => onSelectDoc(p.doc)}
                >
                  <span className="tree-item-label">{titleByDoc.get(p.doc) ?? p.doc}</span>
                  {p.source ? <Waves size={13} className="muted" aria-label="水流汇入" /> : null}
                </button>
              ))
            )}
          </div>
        );
      })}
    </aside>
  );
}
