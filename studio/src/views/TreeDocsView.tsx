import {useEffect, useMemo, useState} from 'react';
import DOMPurify from 'dompurify';
import {marked} from 'marked';
import {checkProtectedAnchors, validateMdxSyntax} from '@stream-river/core';
import {ExternalLink, FilePlus, FolderPlus, Lock, Save, Trash2} from 'lucide-react';
import {studioApi, type StudioDocDetail, type StudioRepoState} from '../api.ts';
import {CodeEditor} from '../components/CodeEditor.tsx';

export function listEditableGroups(state: StudioRepoState): Array<{
  id: string;
  label: string;
  pages: Array<{doc: string; source?: string; sourcePublic?: boolean}>;
}> {
  const out: Array<{id: string; label: string; pages: Array<{doc: string; source?: string; sourcePublic?: boolean}>}> = [];
  for (const node of state.tree.children) {
    if (node.kind !== 'section') continue;
    if (node.children) {
      for (const g of node.children) {
        out.push({id: g.id, label: `${node.title} / ${g.title}`, pages: g.pages});
      }
    } else if (node.pages) {
      out.push({id: node.id, label: node.title, pages: node.pages});
    }
  }
  return out;
}

export function TreeDocsView({
  state,
  onReload,
  onStatus,
}: {
  state: StudioRepoState;
  onReload: () => Promise<void>;
  onStatus: (msg: {tone: 'ok' | 'err'; text: string}) => void;
}) {
  const groups = useMemo(() => listEditableGroups(state), [state]);
  const titleByDoc = useMemo(() => new Map(state.docs.map(d => [d.docId, d.title])), [state.docs]);
  const [selectedDocId, setSelectedDocId] = useState<string>(() => groups[0]?.pages[0]?.doc ?? '');
  const [docDetail, setDocDetail] = useState<StudioDocDetail | null>(null);
  const [draftText, setDraftText] = useState('');
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocSlug, setNewDocSlug] = useState('');
  const [newDocGroup, setNewDocGroup] = useState(() => groups[0]?.id ?? '');
  const [newGroupName, setNewGroupName] = useState('');

  useEffect(() => {
    if (!selectedDocId) return;
    let active = true;
    setLoadingDoc(true);
    studioApi
      .getDoc(selectedDocId)
      .then(detail => {
        if (!active) return;
        setDocDetail(detail);
        setDraftText(detail.raw);
      })
      .catch(err => {
        if (active) onStatus({tone: 'err', text: err instanceof Error ? err.message : '加载文档失败'});
      })
      .finally(() => {
        if (active) setLoadingDoc(false);
      });
    return () => {
      active = false;
    };
  }, [selectedDocId]);

  const mdxCheck = useMemo(() => {
    if (!docDetail || docDetail.ext !== '.mdx') return {ok: true, errors: []};
    return validateMdxSyntax(draftText);
  }, [docDetail, draftText]);

  const anchorCheck = useMemo(() => {
    if (!docDetail) return {ok: true, required: [], missing: []};
    return checkProtectedAnchors(docDetail.docId, draftText, docDetail.protectedAnchors);
  }, [docDetail, draftText]);

  const previewHtml = useMemo(() => {
    const stripped = draftText.replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '');
    const rawHtml = marked.parse(stripped, {async: false, gfm: true}) as string;
    return DOMPurify.sanitize(rawHtml);
  }, [draftText]);

  const isStreamSourced = Boolean(docDetail?.source);
  const streamOriginUrl = useMemo(() => {
    if (!docDetail?.source) return null;
    const idx = docDetail.source.indexOf(':');
    if (idx <= 0) return null;
    const streamId = docDetail.source.slice(0, idx);
    const slug = docDetail.source.slice(idx + 1);
    const stream = state.streams.streams.find(s => s.id === streamId);
    if (!stream) return null;
    return docDetail.sourcePublic === false ? stream.origin : stream.postUrlTemplate.replace('{slug}', slug);
  }, [docDetail, state.streams.streams]);

  const handleSave = async () => {
    if (!docDetail || isStreamSourced) return;
    if (!mdxCheck.ok) {
      onStatus({tone: 'err', text: `MDX 语法错误：${mdxCheck.errors[0]?.message ?? '请检查标签闭合'}`});
      return;
    }
    if (!anchorCheck.ok) {
      onStatus({tone: 'err', text: `已拦截保存：缺失受保护锚点 ${anchorCheck.missing.join('、')}`});
      return;
    }
    setSaving(true);
    try {
      const res = await studioApi.mutate({
        confirm: true,
        action: 'save_doc',
        docId: docDetail.docId,
        ext: docDetail.ext,
        content: draftText,
      });
      onStatus({
        tone: 'ok',
        text:
          res.mode === 'pr'
            ? `已创建 PR：${res.prUrl}`
            : `已提交 ${docDetail.docId}${docDetail.ext}（${res.commitSha?.slice(0, 7)}）`,
      });
      await onReload();
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '保存失败'});
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDoc = async () => {
    const slug = newDocSlug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const title = newDocTitle.trim();
    if (!slug || !title || !newDocGroup) return;
    setSaving(true);
    try {
      await studioApi.mutate({
        confirm: true,
        action: 'create_doc',
        docId: slug,
        title,
        groupId: newDocGroup,
      });
      setNewDocSlug('');
      setNewDocTitle('');
      await onReload();
      setSelectedDocId(slug);
      onStatus({tone: 'ok', text: `已新建原生页面「${title}」（/start/${slug}）`});
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '新建失败'});
    } finally {
      setSaving(false);
    }
  };

  const handleCreateGroup = async () => {
    const title = newGroupName.trim();
    if (!title) return;
    const id = `group-${Date.now().toString(36)}`;
    const nextTree = structuredClone(state.tree);
    const handbook = nextTree.children.find(n => n.kind === 'section' && Array.isArray(n.children));
    if (!handbook?.children) return;
    handbook.children.push({id, title, kind: 'group', pages: []});
    setSaving(true);
    try {
      await studioApi.mutate({confirm: true, action: 'update_tree', tree: nextTree, message: `studio: 新建分组 ${title}`});
      setNewGroupName('');
      await onReload();
      onStatus({tone: 'ok', text: `已新建空分组「${title}」（公开站自动跳过空分组，可随时收录文章）`});
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '新建分组失败'});
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveDoc = async (docId: string, deleteFile: boolean) => {
    setSaving(true);
    try {
      await studioApi.mutate({confirm: true, action: 'delete_doc', docId, deleteFile});
      await onReload();
      onStatus({tone: 'ok', text: `已移出 ${docId}`});
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '移出失败'});
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="split-grid">
      <aside className="card stack" aria-label="Goodloop 目录树">
        <div className="row" style={{justifyContent: 'space-between'}}>
          <strong>手册目录树</strong>
          <span className="badge mono">{state.headSha.slice(0, 7)}</span>
        </div>

        {groups.map(group => (
          <div key={group.id} className="stack" style={{gap: 4}}>
            <div className="row" style={{justifyContent: 'space-between'}}>
              <span className="muted" style={{fontSize: 12, fontWeight: 600}}>{group.label}</span>
              <span className="badge">{group.pages.length} 篇</span>
            </div>
            {group.pages.length === 0 ? (
              <span className="muted" style={{fontSize: 12, paddingLeft: 8}}>（空分组 · 公开站隐藏）</span>
            ) : (
              group.pages.map(p => (
                <div
                  key={p.doc}
                  className={`tree-item ${selectedDocId === p.doc ? 'is-selected' : ''}`}
                  onClick={() => setSelectedDocId(p.doc)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter') setSelectedDocId(p.doc);
                  }}
                >
                  <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>
                    {titleByDoc.get(p.doc) ?? p.doc}
                  </span>
                  <span className={`badge ${p.source ? 'ok' : ''}`}>{p.source ? '水流' : '原生'}</span>
                </div>
              ))
            )}
          </div>
        ))}

        <hr style={{border: 0, borderTop: '1px solid var(--line)', margin: '4px 0'}} />
        <div className="stack" style={{gap: 6}}>
          <strong style={{fontSize: 12.5}}>新建原生页面</strong>
          <input
            className="input"
            placeholder="页面标题"
            value={newDocTitle}
            onChange={e => setNewDocTitle(e.target.value)}
          />
          <input
            className="input mono"
            placeholder="slug（如 quick-note）"
            value={newDocSlug}
            onChange={e => setNewDocSlug(e.target.value)}
          />
          <select className="select" value={newDocGroup} onChange={e => setNewDocGroup(e.target.value)}>
            {groups.map(g => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={saving || !newDocTitle.trim() || !newDocSlug.trim()}
            onClick={() => void handleCreateDoc()}
          >
            <FilePlus size={14} />新建页面
          </button>
        </div>

        <div className="stack" style={{gap: 6}}>
          <strong style={{fontSize: 12.5}}>新建手册分组</strong>
          <div className="row">
            <input
              className="input"
              style={{flex: 1}}
              placeholder="分组名称"
              value={newGroupName}
              onChange={e => setNewGroupName(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={saving || !newGroupName.trim()}
              onClick={() => void handleCreateGroup()}
            >
              <FolderPlus size={14} />添加
            </button>
          </div>
        </div>
      </aside>

      <section className="card stack">
        {loadingDoc || !docDetail ? (
          <p className="muted">正在加载文档…</p>
        ) : (
          <>
            <div className="row" style={{justifyContent: 'space-between'}}>
              <div className="row">
                <strong>
                  docs/{docDetail.docId}
                  {docDetail.ext}
                </strong>
                {docDetail.hasMdxComponents ? <span className="badge warn">MDX 组件保护</span> : null}
                {anchorCheck.required.length > 0 ? (
                  <span className={`badge ${anchorCheck.ok ? 'ok' : 'err'}`} data-testid="anchor-health-badge">
                    {anchorCheck.ok
                      ? `受保护锚点完整 (${anchorCheck.required.length})`
                      : `缺失锚点: ${anchorCheck.missing.join(', ')}`}
                  </span>
                ) : null}
                {!mdxCheck.ok ? (
                  <span className="badge err">MDX 语法错误</span>
                ) : null}
              </div>

              <div className="row">
                {isStreamSourced ? (
                  <>
                    {streamOriginUrl ? (
                      <a className="btn" href={streamOriginUrl} target="_blank" rel="noreferrer">
                        <ExternalLink size={14} />去原博客编辑
                      </a>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={saving}
                      onClick={() => void handleRemoveDoc(docDetail.docId, true)}
                    >
                      <Trash2 size={14} />移出大河
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={saving || !mdxCheck.ok || !anchorCheck.ok}
                    onClick={() => void handleSave()}
                  >
                    <Save size={14} />
                    {saving ? '提交中…' : '保存并提交'}
                  </button>
                )}
              </div>
            </div>

            {isStreamSourced ? (
              <div className="notice" role="status" data-testid="stream-readonly-banner">
                <Lock size={14} style={{verticalAlign: '-2px', marginRight: 6}} />
                <strong>博客是唯一真相源</strong>：本页汇入自 <span className="mono">{docDetail.source}</span>，正文在大河侧保持只读。如需改稿请前往原博客修改，再从「水流收件箱」审稿更新。
              </div>
            ) : null}

            <div className="editor-split">
              <CodeEditor
                value={draftText}
                readOnly={isStreamSourced}
                onChange={next => setDraftText(next)}
              />
              <div
                className="preview-pane"
                aria-label="实时预览"
                dangerouslySetInnerHTML={{__html: previewHtml}}
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
