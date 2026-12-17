import {lazy, Suspense, useEffect, useId, useMemo, useRef, useState} from 'react';
import DOMPurify from 'dompurify';
import {Marked} from 'marked';
import {checkProtectedAnchors, stripSafeYamlFrontmatter, validateMdxSyntax} from '@stream-river/core';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Columns2,
  ExternalLink,
  Eye,
  FilePlus,
  FolderPlus,
  Lock,
  MoreHorizontal,
  Pencil,
  PenLine,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import {
  registerUploadedImagePreview,
  resolveStudioImagePreviewUrl,
  StudioApiError,
  studioApi,
  type StudioDocDetail,
  type StudioRepoState,
} from '../api.ts';
import {CodeEditor} from '../components/CodeEditor.tsx';
import {
  buildDocTemplate,
  defaultTemplateForGroup,
  DOC_TEMPLATES,
  type DocTemplateId,
} from '../doc-templates.ts';
import {
  reassembleEditableDocument,
  splitEditableDocument,
  updateDocumentTitle,
  updateFrontmatterFields,
} from '../lib/milkdown-markdown.ts';
import {
  canLeaveGroup,
  deleteEmptyGroupInTree,
  findDocLocation,
  listEditableGroups,
  moveDocInTree,
  renameGroupInTree,
  reorderDocInTree,
} from '../tree-ops.ts';

const LazyMilkdownEditor = lazy(() => import('../components/MilkdownEditor.tsx'));

export {listEditableGroups};

type ViewMode = 'wysiwyg' | 'source' | 'preview' | 'split';
type CreatorMode = null | 'doc' | 'group';

const DRAFT_KEY_PREFIX = 'goodloop_studio_draft:';

function readLocalDraft(docId: string): string | null {
  try {
    return window.localStorage.getItem(`${DRAFT_KEY_PREFIX}${docId}`);
  } catch {
    return null;
  }
}

function writeLocalDraft(docId: string, content: string): void {
  try {
    window.localStorage.setItem(`${DRAFT_KEY_PREFIX}${docId}`, content);
  } catch {
    // ignore quota or privacy mode errors
  }
}

function clearLocalDraft(docId: string): void {
  try {
    window.localStorage.removeItem(`${DRAFT_KEY_PREFIX}${docId}`);
  } catch {
    // ignore storage errors
  }
}

const PREVIEW_STAGE_LABELS: Record<string, string> = {
  give: '先用上',
  grow: '接着练',
  'co-create': '一起解',
};
const PREVIEW_KIND_LABELS: Record<string, string> = {
  prompt: '可复制提示词',
  tool: '实践工具',
  material: '实践资料',
  problem: '共创议题',
};
const PREVIEW_STATUS_LABELS: Record<string, string> = {
  verified: '已实测',
  draft: '草稿框架',
  testing: '实测中',
  archived: '已归档',
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const previewMarked = new Marked({gfm: true, breaks: true});
previewMarked.use({
  renderer: {
    code({text, lang}) {
      const info = (lang ?? '').trim();
      if (/^prompt(?:\s|$)/.test(info)) {
        const meta = info.slice('prompt'.length).trim();
        const titleMatch = meta.match(/title=(["'])(.*?)\1/);
        const label = titleMatch?.[2]?.trim() || '可直接复制的提示词';
        return `<section class="preview-prompt"><header class="preview-prompt-head"><span>${escapeHtml(label)}</span><span class="preview-prompt-badge">可复制提示词</span></header><pre class="preview-prompt-body"><code>${escapeHtml(text)}</code></pre></section>\n`;
      }
      return false;
    },
    image({href, title, text}) {
      const resolved = resolveStudioImagePreviewUrl(href ?? '');
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(text ?? '')}"${titleAttr} style="max-width:100%;border-radius:8px;" />`;
    },
  },
});

function buildPreviewMetaHtml(data: Record<string, unknown>): string {
  const items: string[] = [];
  if (typeof data.stage === 'string' && PREVIEW_STAGE_LABELS[data.stage.trim()]) {
    items.push(PREVIEW_STAGE_LABELS[data.stage.trim()]!);
  }
  if (typeof data.kind === 'string' && PREVIEW_KIND_LABELS[data.kind.trim()]) {
    items.push(PREVIEW_KIND_LABELS[data.kind.trim()]!);
  }
  if (typeof data.status === 'string' && PREVIEW_STATUS_LABELS[data.status.trim()]) {
    items.push(PREVIEW_STATUS_LABELS[data.status.trim()]!);
  }
  if (typeof data.cost === 'string' && data.cost.trim() && data.cost.trim().length <= 80) {
    items.push(data.cost.trim());
  }
  if (typeof data.tested_on === 'string' && data.tested_on.trim() && data.tested_on.trim().length <= 80) {
    items.push(data.tested_on.trim());
  }
  if (!items.length) return '';
  return `<p class="preview-meta">${items.map(item => `<span>${escapeHtml(item)}</span>`).join(' · ')}</p>\n`;
}

export function TreeDocsView({
  state,
  onReload,
  onPatchState,
  onStatus,
  onWideChange,
}: {
  state: StudioRepoState;
  onReload: () => Promise<void>;
  onPatchState?: (updater: (prev: StudioRepoState) => StudioRepoState) => void;
  onStatus: (msg: {tone: 'ok' | 'err'; text: string}) => void;
  onWideChange?: (wide: boolean) => void;
}) {
  const groups = useMemo(() => listEditableGroups(state), [state]);
  const subGroupCount = useMemo(() => groups.filter(g => g.isSubGroup).length, [groups]);
  const titleByDoc = useMemo(() => new Map(state.docs.map(d => [d.docId, d.title])), [state.docs]);
  const extByDoc = useMemo(() => new Map(state.docs.map(d => [d.docId, d.ext])), [state.docs]);

  const [selectedDocId, setSelectedDocId] = useState<string>(() => groups[0]?.pages[0]?.doc ?? '');
  const [pendingDocId, setPendingDocId] = useState<string | null>(null);
  const [docDetail, setDocDetail] = useState<StudioDocDetail | null>(null);
  const [draftText, setDraftText] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('wysiwyg');
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // On-demand sidebar search
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // On-demand creator forms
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

  // On-demand group rename / empty-group delete
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const slugInputRef = useRef<HTMLInputElement>(null);
  const groupInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDetailsElement>(null);
  const editorSheetRef = useRef<HTMLDivElement>(null);
  const docCacheRef = useRef<Map<string, StudioDocDetail>>(new Map());
  const headShaRef = useRef(state.headSha);
  headShaRef.current = state.headSha;
  const lastCompositionEndRef = useRef<number>(-1);
  const formErrorId = useId();

  useEffect(() => {
    onWideChange?.(viewMode === 'split');
    return () => onWideChange?.(false);
  }, [viewMode, onWideChange]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current?.open && !moreMenuRef.current.contains(e.target as Node)) {
        moreMenuRef.current.open = false;
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => {
    if (!selectedDocId) return;
    let active = true;
    setConfirmRemove(false);
    setPendingDocId(null);

    const applyLoadedDoc = (detail: StudioDocDetail) => {
      setDocDetail(detail);
      const savedDraft = !detail.source ? readLocalDraft(detail.docId) : null;
      if (savedDraft !== null && savedDraft !== detail.raw) {
        setDraftText(savedDraft);
        onStatus({tone: 'ok', text: '已恢复上次未保存草稿（可点还原放弃）'});
      } else {
        if (savedDraft !== null) clearLocalDraft(detail.docId);
        setDraftText(detail.raw);
      }
      if (detail.source) {
        setViewMode('preview');
      } else {
        const effectiveRaw = savedDraft !== null && savedDraft !== detail.raw ? savedDraft : detail.raw;
        const parsed = splitEditableDocument(effectiveRaw, detail.ext);
        setViewMode(parsed.canUseWysiwyg ? 'wysiwyg' : 'source');
      }
    };

    const cacheKey = `${headShaRef.current}:${selectedDocId}`;
    const cached = docCacheRef.current.get(cacheKey);
    if (cached) {
      setLoadingDoc(false);
      applyLoadedDoc(cached);
      return;
    }

    setLoadingDoc(true);
    studioApi
      .getDoc(selectedDocId, extByDoc.get(selectedDocId))
      .then(detail => {
        if (!active) return;
        docCacheRef.current.set(`${headShaRef.current}:${detail.docId}`, detail);
        applyLoadedDoc(detail);
      })
      .catch(err => {
        if (active) onStatus({tone: 'err', text: err instanceof Error ? err.message : '加载失败'});
      })
      .finally(() => {
        if (active) setLoadingDoc(false);
      });
    return () => {
      active = false;
    };
  }, [selectedDocId]);

  const docLoc = useMemo(() => (docDetail ? findDocLocation(state.tree, docDetail.docId) : null), [state.tree, docDetail]);
  const docCanLeave = canLeaveGroup(docLoc);
  const isDirty = Boolean(docDetail && !docDetail.source && draftText !== docDetail.raw);
  const isStreamSourced = Boolean(docDetail?.source);
  const canDeleteNative = Boolean(
    docDetail && !isStreamSourced && docDetail.protectedAnchors.length === 0 && docCanLeave,
  );

  // 本地草稿节流自动保存，防误关标签页或浏览器崩溃丢稿
  useEffect(() => {
    if (!docDetail || docDetail.source) return;
    if (!isDirty) {
      clearLocalDraft(docDetail.docId);
      return;
    }
    const docId = docDetail.docId;
    const text = draftText;
    const timer = window.setTimeout(() => writeLocalDraft(docId, text), 300);
    return () => window.clearTimeout(timer);
  }, [docDetail, draftText, isDirty]);

  // 有未保存修改时拦截误关页/误刷新
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const editableDoc = useMemo(
    () => (docDetail ? splitEditableDocument(draftText, docDetail.ext) : null),
    [docDetail, draftText],
  );
  const canUseWysiwyg = Boolean(editableDoc?.canUseWysiwyg && !isStreamSourced);

  const mdxCheck = useMemo(() => {
    if (!docDetail || docDetail.ext !== '.mdx') return {ok: true, errors: []};
    return validateMdxSyntax(draftText);
  }, [docDetail, draftText]);

  const anchorCheck = useMemo(() => {
    if (!docDetail) return {ok: true, required: [], missing: []};
    return checkProtectedAnchors(docDetail.docId, draftText, docDetail.protectedAnchors);
  }, [docDetail, draftText]);

  const needsPreview = viewMode === 'preview' || viewMode === 'split' || isStreamSourced;
  const previewHtml = useMemo(() => {
    if (!needsPreview) return '';
    let data: Record<string, unknown> = {};
    let body = draftText;
    try {
      const parsed = stripSafeYamlFrontmatter(draftText);
      data = parsed.data;
      body = parsed.body;
    } catch {
      body = draftText.replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '');
    }
    const metaHtml = buildPreviewMetaHtml(data);
    const rawHtml = previewMarked.parse(body, {async: false}) as string;
    return DOMPurify.sanitize(`${metaHtml}${rawHtml}`);
  }, [draftText, needsPreview]);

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

  const closeMoreMenu = () => {
    if (moreMenuRef.current) moreMenuRef.current.open = false;
  };

  const handleSelectDoc = (nextDocId: string) => {
    if (nextDocId === selectedDocId) return;
    if (isDirty) {
      setPendingDocId(nextDocId);
      return;
    }
    setSelectedDocId(nextDocId);
  };

  const reportMutateError = (err: unknown, fallback: string) => {
    if (err instanceof StudioApiError && err.status === 409 && err.code === 'sha-conflict') {
      onStatus({
        tone: 'err',
        text: '远端仓库已有新提交，为避免覆盖最新内容已拦截操作（当前草稿已保留，请先点击顶部刷新后再保存）。',
      });
      return;
    }
    onStatus({tone: 'err', text: err instanceof Error ? err.message : fallback});
  };

  const handleSave = async (): Promise<boolean> => {
    if (!docDetail || isStreamSourced || !mdxCheck.ok || !anchorCheck.ok || saving) return false;
    setSaving(true);
    try {
      const res = await studioApi.mutate({
        confirm: true,
        action: 'save_doc',
        docId: docDetail.docId,
        ext: docDetail.ext,
        baseSha: state.headSha,
        content: draftText,
      });
      const updatedDetail: StudioDocDetail = {...docDetail, raw: draftText};
      setDocDetail(updatedDetail);
      clearLocalDraft(docDetail.docId);
      const nextTitle = splitEditableDocument(draftText, docDetail.ext).title.trim() || docDetail.docId;
      if (res.mode === 'commit' && res.commitSha && onPatchState) {
        docCacheRef.current.set(`${res.commitSha}:${docDetail.docId}`, updatedDetail);
        onPatchState(prev => ({
          ...prev,
          headSha: res.commitSha!,
          docs: prev.docs.map(d => (d.docId === docDetail.docId ? {...d, title: nextTitle} : d)),
        }));
      } else {
        await onReload();
      }
      onStatus({
        tone: 'ok',
        text:
          res.mode === 'pr'
            ? `已创建 PR：${res.prUrl}`
            : `已保存 ${docDetail.docId}${docDetail.ext}（${res.commitSha?.slice(0, 7)}）`,
      });
      return true;
    } catch (err) {
      reportMutateError(err, '保存失败');
      return false;
    } finally {
      setSaving(false);
    }
  };

  // 全局 Cmd/Ctrl+S 保存（覆盖标题框、工具栏与正文）
  const saveTriggerRef = useRef<() => void>(() => {});
  saveTriggerRef.current = () => {
    if (isDirty) void handleSave();
  };
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveTriggerRef.current();
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const handleReorder = async (delta: -1 | 1) => {
    if (!docDetail) return;
    const nextTree = reorderDocInTree(state.tree, docDetail.docId, delta);
    if (!nextTree) return;
    setSaving(true);
    try {
      await studioApi.mutate({
        confirm: true,
        action: 'update_tree',
        baseSha: state.headSha,
        tree: nextTree,
        message: `studio: 调整 ${docDetail.docId} 顺序`,
      });
      await onReload();
      onStatus({tone: 'ok', text: delta < 0 ? '已上移' : '已下移'});
    } catch (err) {
      reportMutateError(err, '调序失败');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveGroup = async (targetGroupId: string) => {
    if (!docDetail) return;
    const nextTree = moveDocInTree(state.tree, docDetail.docId, targetGroupId);
    if (!nextTree) return;
    const targetLabel = groups.find(g => g.id === targetGroupId)?.label ?? targetGroupId;
    setSaving(true);
    try {
      await studioApi.mutate({
        confirm: true,
        action: 'update_tree',
        baseSha: state.headSha,
        tree: nextTree,
        message: `studio: 移动 ${docDetail.docId} 至 ${targetGroupId}`,
      });
      await onReload();
      onStatus({tone: 'ok', text: `已移至 ${targetLabel}`});
    } catch (err) {
      reportMutateError(err, '移动失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRenameGroup = async (e: React.FormEvent, groupId: string) => {
    e.preventDefault();
    const nextTree = renameGroupInTree(state.tree, groupId, renameDraft);
    if (!nextTree) {
      setRenamingGroupId(null);
      return;
    }
    setSaving(true);
    try {
      await studioApi.mutate({
        confirm: true,
        action: 'update_tree',
        baseSha: state.headSha,
        tree: nextTree,
        message: `studio: 重命名分组 ${groupId}`,
      });
      setRenamingGroupId(null);
      await onReload();
      onStatus({tone: 'ok', text: `已重命名为「${renameDraft.trim()}」`});
    } catch (err) {
      reportMutateError(err, '重命名失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEmptyGroup = async (groupId: string) => {
    const nextTree = deleteEmptyGroupInTree(state.tree, groupId);
    if (!nextTree) return;
    setSaving(true);
    try {
      await studioApi.mutate({
        confirm: true,
        action: 'update_tree',
        baseSha: state.headSha,
        tree: nextTree,
        message: `studio: 删除空分组 ${groupId}`,
      });
      setConfirmDeleteGroupId(null);
      await onReload();
      onStatus({tone: 'ok', text: '已删除空分组'});
    } catch (err) {
      reportMutateError(err, '删除分组失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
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
    setSaving(true);
    try {
      const targetGroup = newDocGroup || groups[0]?.id;
      await studioApi.mutate({
        confirm: true,
        action: 'create_doc',
        baseSha: state.headSha,
        docId: slug,
        title,
        groupId: targetGroup,
        content: buildDocTemplate(newDocTemplate, title),
      });
      setNewDocSlug('');
      setNewDocTitle('');
      closeCreator();
      await onReload();
      setSelectedDocId(slug);
      onStatus({tone: 'ok', text: `已新建「${title}」`});
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '新建失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newGroupName.trim();
    if (!title) {
      setInvalidField('group');
      setFormError('请输入分组名称');
      groupInputRef.current?.focus();
      return;
    }
    const id = `group-${Date.now().toString(36)}`;
    const nextTree = structuredClone(state.tree);
    const handbook = nextTree.children.find(n => n.kind === 'section' && Array.isArray(n.children));
    if (!handbook?.children) return;
    handbook.children.push({id, title, kind: 'group', pages: []});
    setFormError(null);
    setInvalidField(null);
    setSaving(true);
    try {
      await studioApi.mutate({
        confirm: true,
        action: 'update_tree',
        baseSha: state.headSha,
        tree: nextTree,
        message: `studio: 新建分组 ${title}`,
      });
      setNewGroupName('');
      closeCreator();
      await onReload();
      onStatus({tone: 'ok', text: `已新建分组「${title}」`});
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '新建失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveDoc = async (docId: string) => {
    setSaving(true);
    try {
      await studioApi.mutate({
        confirm: true,
        action: 'delete_doc',
        baseSha: state.headSha,
        docId,
        deleteFile: true,
      });
      clearLocalDraft(docId);
      setConfirmRemove(false);
      await onReload();
      const fallbackDoc = groups.flatMap(g => g.pages).find(p => p.doc !== docId)?.doc ?? '';
      setSelectedDocId(fallbackDoc);
      onStatus({tone: 'ok', text: `已删除 ${docId}`});
    } catch (err) {
      reportMutateError(err, '删除失败');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadImage = async (file: File): Promise<string> => {
    onStatus({tone: 'ok', text: `正在上传图片 ${file.name || '截图'}…`});
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const idx = result.indexOf(',');
          resolve(idx >= 0 ? result.slice(idx + 1) : result);
        };
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      const res = await studioApi.uploadImage({
        filename: file.name,
        mimeType: file.type || 'image/png',
        base64,
      });
      registerUploadedImagePreview(res.url, URL.createObjectURL(file));
      if (res.mode === 'commit' && res.commitSha && onPatchState) {
        if (docDetail) {
          docCacheRef.current.set(`${res.commitSha}:${docDetail.docId}`, docDetail);
        }
        onPatchState(prev => ({...prev, headSha: res.commitSha!}));
      } else {
        await onReload();
      }
      onStatus({tone: 'ok', text: '图片已上传并插入正文'});
      return res.url;
    } catch (err) {
      onStatus({tone: 'err', text: err instanceof Error ? err.message : '图片上传失败'});
      throw err;
    }
  };

  const patchMetaField = (key: string, value: string) => {
    setDraftText(prev => updateFrontmatterFields(prev, {[key]: value}));
  };

  const focusBodyEditor = () => {
    const root = editorSheetRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>('.ProseMirror, .cm-content');
    target?.focus();
  };

  return (
    <div className="docs-layout">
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
              onSubmit={e => void handleCreateDoc(e)}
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
              onSubmit={e => void handleCreateGroup(e)}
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
                  onSubmit={e => void handleRenameGroup(e, group.id)}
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
                        onClick={() => void handleDeleteEmptyGroup(group.id)}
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
                    onClick={() => handleSelectDoc(p.doc)}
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

      <section className="studio-canvas" data-user-dirty={isDirty ? 'true' : undefined}>
        {loadingDoc || !docDetail || !editableDoc ? (
          <div className="stack" aria-busy="true">
            <div className="ux-skeleton" style={{height: 24, width: 200}} />
            <div className="ux-skeleton" style={{height: 360, width: '100%'}} />
          </div>
        ) : (
          <>
            {/* 顶部极简动作栏：此刻没用的（单篇排序/原始文件名）默认隐形 */}
            <div className="editor-bar">
              <div className="row" style={{gap: 4}}>
                {docLoc && docLoc.totalInGroup > 1 ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-icon ux-btn-squish"
                      aria-label="上移"
                      title={docLoc.index <= 0 ? '已是本组第一篇' : '上移一篇'}
                      disabled={saving || docLoc.index <= 0}
                      onClick={() => void handleReorder(-1)}
                    >
                      <ArrowUp size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-icon ux-btn-squish"
                      aria-label="下移"
                      title={docLoc.index >= docLoc.totalInGroup - 1 ? '已是本组最后一篇' : '下移一篇'}
                      disabled={saving || docLoc.index >= docLoc.totalInGroup - 1}
                      onClick={() => void handleReorder(1)}
                    >
                      <ArrowDown size={14} aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>

              <div className="row" style={{gap: 6}}>
                {!isStreamSourced ? (
                  <>
                    {isDirty ? (
                      <>
                        <button
                          type="button"
                          className="btn ux-btn-squish"
                          onClick={() => {
                            clearLocalDraft(docDetail.docId);
                            setDraftText(docDetail.raw);
                          }}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          还原
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary ux-btn-squish"
                          disabled={saving || !mdxCheck.ok || !anchorCheck.ok}
                          onClick={() => void handleSave()}
                        >
                          <Save size={14} aria-hidden="true" />
                          {saving ? '保存中…' : '保存'}
                        </button>
                      </>
                    ) : null}

                    {confirmRemove && canDeleteNative ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-danger ux-btn-squish"
                          disabled={saving}
                          onClick={() => void handleRemoveDoc(docDetail.docId)}
                        >
                          确认删除
                        </button>
                        <button type="button" className="btn" onClick={() => setConfirmRemove(false)}>
                          取消
                        </button>
                      </>
                    ) : (
                      <details ref={moreMenuRef} className="editor-menu">
                        <summary className="btn btn-icon" aria-label="更多操作">
                          <MoreHorizontal size={16} aria-hidden="true" />
                        </summary>
                        <div className="editor-menu-pop" role="menu">
                          {canUseWysiwyg ? (
                            <button
                              type="button"
                              className="editor-menu-item"
                              onClick={() => {
                                closeMoreMenu();
                                setViewMode(m => (m === 'source' ? 'wysiwyg' : 'source'));
                              }}
                            >
                              {viewMode === 'source' ? <PenLine size={14} aria-hidden="true" /> : <Code2 size={14} aria-hidden="true" />}
                              {viewMode === 'source' ? '返回画布' : '源码模式'}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="editor-menu-item"
                            onClick={() => {
                              closeMoreMenu();
                              setViewMode(m => (m === 'split' ? (canUseWysiwyg ? 'wysiwyg' : 'source') : 'split'));
                            }}
                          >
                            <Columns2 size={14} aria-hidden="true" />
                            {viewMode === 'split' ? '退出分屏' : '分屏对照'}
                          </button>
                          {canDeleteNative ? (
                            <button
                              type="button"
                              className="editor-menu-item is-danger"
                              onClick={() => {
                                closeMoreMenu();
                                setConfirmRemove(true);
                              }}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                              删除文档
                            </button>
                          ) : null}
                        </div>
                      </details>
                    )}
                  </>
                ) : (
                  <div className="row" style={{gap: 6}} data-testid="stream-readonly-banner">
                    <span className="row muted mono" style={{gap: 4}}>
                      <Lock size={13} aria-hidden="true" />
                      {docDetail.source}
                    </span>
                    {streamOriginUrl ? (
                      <a className="btn btn-subtle ux-btn-squish" href={streamOriginUrl} target="_blank" rel="noreferrer">
                        <ExternalLink size={14} aria-hidden="true" />
                        原文编辑
                      </a>
                    ) : null}
                    {docCanLeave ? (
                      confirmRemove ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger ux-btn-squish"
                            disabled={saving}
                            onClick={() => void handleRemoveDoc(docDetail.docId)}
                          >
                            确认移出
                          </button>
                          <button type="button" className="btn" onClick={() => setConfirmRemove(false)}>
                            取消
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger ux-btn-squish"
                          disabled={saving}
                          onClick={() => setConfirmRemove(true)}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          移出
                        </button>
                      )
                    ) : null}
                  </div>
                )}
              </div>
            </div>

            {pendingDocId ? (
              <div className="diag-bar warn dirty-guard-bar" role="alert" data-testid="unsaved-switch-guard">
                <span className="row">
                  <AlertTriangle size={14} aria-hidden="true" />
                  当前文档有未保存修改，切换至「{titleByDoc.get(pendingDocId) ?? pendingDocId}」将丢失草稿
                </span>
                <span className="row" style={{gap: 6}}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{minBlockSize: 30, padding: '4px 10px', fontSize: 12.5}}
                    disabled={saving || !mdxCheck.ok || !anchorCheck.ok}
                    onClick={async () => {
                      const target = pendingDocId;
                      const ok = await handleSave();
                      if (ok && target) {
                        setPendingDocId(null);
                        setSelectedDocId(target);
                      }
                    }}
                  >
                    保存并切换
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{minBlockSize: 30, padding: '4px 10px', fontSize: 12.5}}
                    onClick={() => {
                      const target = pendingDocId;
                      clearLocalDraft(docDetail.docId);
                      setPendingDocId(null);
                      if (target) setSelectedDocId(target);
                    }}
                  >
                    放弃修改并切换
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{minBlockSize: 30, padding: '4px 10px', fontSize: 12.5}}
                    onClick={() => setPendingDocId(null)}
                  >
                    继续编辑
                  </button>
                </span>
              </div>
            ) : null}

            {!anchorCheck.ok ? (
              <div className="diag-bar err" role="alert" data-testid="anchor-health-badge">
                <span className="row">
                  <AlertTriangle size={14} aria-hidden="true" />
                  系统锚点缺失（{anchorCheck.missing.join('、')}）
                </span>
                <button
                  type="button"
                  className="btn"
                  style={{minBlockSize: 28, padding: '3px 10px', fontSize: 12.5}}
                  onClick={() => {
                    clearLocalDraft(docDetail.docId);
                    setDraftText(docDetail.raw);
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  一键恢复
                </button>
              </div>
            ) : null}

            {!mdxCheck.ok ? (
              <div className="diag-bar err" role="alert">
                <span className="row">
                  <AlertTriangle size={14} aria-hidden="true" />
                  MDX 语法错误：{mdxCheck.errors[0]?.message ?? '请检查标签闭合'}
                </span>
              </div>
            ) : null}

            {/* 一体化写作纸张画布（对齐个人博客 .editor-sheet） */}
            {viewMode === 'split' && !isStreamSourced ? (
              <div className="editor-split">
                <div className="editor-sheet">
                  <div className="editor-raw-banner">
                    <span className="muted">源码</span>
                    {canUseWysiwyg ? (
                      <button type="button" className="editor-pill-btn" onClick={() => setViewMode('wysiwyg')}>
                        返回画布
                      </button>
                    ) : null}
                  </div>
                  <CodeEditor
                    value={draftText}
                    readOnly={false}
                    onChange={setDraftText}
                    onSave={() => void handleSave()}
                  />
                </div>
                <div className="editor-sheet" style={{padding: '20px 26px'}}>
                  <article
                    className="preview-pane"
                    aria-label="预览"
                    dangerouslySetInnerHTML={{__html: previewHtml}}
                  />
                </div>
              </div>
            ) : (
              <div ref={editorSheetRef} className="editor-sheet">
                {!isStreamSourced ? (
                  <>
                    <input
                      type="text"
                      className="editor-title-input"
                      aria-label="文档标题"
                      placeholder="无标题"
                      value={editableDoc.title}
                      onCompositionEnd={() => {
                        lastCompositionEndRef.current = performance.now();
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !shouldGuardImeEnter(e)) {
                          e.preventDefault();
                          focusBodyEditor();
                        }
                      }}
                      onChange={e =>
                        setDraftText(prev => updateDocumentTitle(prev, docDetail.ext, e.target.value))
                      }
                    />
                    <div className="editor-meta-strip">
                      {docLoc && docCanLeave ? (
                        <select
                          className="meta-pill-select"
                          aria-label="所属分组"
                          value={docLoc.groupId}
                          disabled={saving}
                          onChange={e => void handleMoveGroup(e.target.value)}
                        >
                          {groups.map(g => (
                            <option key={g.id} value={g.id}>
                              {g.label}
                            </option>
                          ))}
                        </select>
                      ) : null}

                      {editableDoc.hasFrontmatter && (editableDoc.fields.stage || editableDoc.fields.kind || editableDoc.fields.status) ? (
                        <>
                          <select
                            className="meta-pill-select"
                            aria-label="阶段"
                            value={editableDoc.fields.stage ?? ''}
                            onChange={e => patchMetaField('stage', e.target.value)}
                          >
                            <option value="">阶段</option>
                            <option value="give">先用上</option>
                            <option value="grow">接着练</option>
                            <option value="co-create">一起解</option>
                          </select>
                          <select
                            className="meta-pill-select"
                            aria-label="类型"
                            value={editableDoc.fields.kind ?? ''}
                            onChange={e => patchMetaField('kind', e.target.value)}
                          >
                            <option value="">类型</option>
                            <option value="prompt">可复制提示词</option>
                            <option value="tool">实践工具</option>
                            <option value="material">实践资料</option>
                            <option value="problem">共创议题</option>
                          </select>
                          <select
                            className="meta-pill-select"
                            aria-label="状态"
                            value={editableDoc.fields.status ?? ''}
                            onChange={e => patchMetaField('status', e.target.value)}
                          >
                            <option value="">状态</option>
                            <option value="verified">已实测</option>
                            <option value="testing">实测中</option>
                            <option value="draft">草稿框架</option>
                            <option value="archived">已归档</option>
                          </select>
                        </>
                      ) : null}

                      <button
                        type="button"
                        className={`editor-pill-btn ${viewMode === 'preview' ? 'is-active' : ''}`}
                        onClick={() =>
                          setViewMode(m => (m === 'preview' ? (canUseWysiwyg ? 'wysiwyg' : 'source') : 'preview'))
                        }
                      >
                        <Eye size={13} aria-hidden="true" />
                        <span>{viewMode === 'preview' ? '返回编辑' : '预览'}</span>
                      </button>
                    </div>
                  </>
                ) : null}

                {viewMode === 'preview' || isStreamSourced ? (
                  <article
                    className="preview-pane editor-sheet-preview"
                    aria-label="预览"
                    dangerouslySetInnerHTML={{__html: previewHtml}}
                  />
                ) : viewMode === 'wysiwyg' && canUseWysiwyg ? (
                  <Suspense
                    fallback={
                      <div className="editor-loading" aria-busy="true">
                        <div className="ux-skeleton" style={{height: 360, width: '100%'}} />
                      </div>
                    }
                  >
                    <LazyMilkdownEditor
                      key={docDetail.docId}
                      value={editableDoc.editorBody}
                      onChange={nextBody => setDraftText(reassembleEditableDocument(editableDoc, nextBody))}
                      onSave={() => void handleSave()}
                      onUploadImage={handleUploadImage}
                      ariaLabel={`${editableDoc.title || docDetail.docId} 正文`}
                    />
                  </Suspense>
                ) : (
                  <CodeEditor
                    value={draftText}
                    readOnly={false}
                    onChange={setDraftText}
                    onSave={() => void handleSave()}
                  />
                )}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
