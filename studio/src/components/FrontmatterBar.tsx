import {useState} from 'react';
import {ChevronDown, ChevronRight, SlidersHorizontal} from 'lucide-react';
import {splitFrontmatter, updateFrontmatterFields} from '../lib/milkdown-markdown.ts';

const STAGE_OPTIONS = [
  {value: '', label: '未设置'},
  {value: 'give', label: '先用上 (give)'},
  {value: 'grow', label: '接着练 (grow)'},
  {value: 'co-create', label: '一起解 (co-create)'},
];

const KIND_OPTIONS = [
  {value: '', label: '未设置'},
  {value: 'prompt', label: '可复制提示词 (prompt)'},
  {value: 'tool', label: '实践工具 (tool)'},
  {value: 'material', label: '实践资料 (material)'},
  {value: 'problem', label: '共创议题 (problem)'},
];

const STATUS_OPTIONS = [
  {value: '', label: '未设置'},
  {value: 'verified', label: '已实测 (verified)'},
  {value: 'testing', label: '实测中 (testing)'},
  {value: 'draft', label: '草稿框架 (draft)'},
  {value: 'archived', label: '已归档 (archived)'},
];

export function FrontmatterBar({
  raw,
  onChange,
}: {
  raw: string;
  onChange: (nextRaw: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const {fields} = splitFrontmatter(raw);

  const patchField = (key: string, value: string) => {
    onChange(updateFrontmatterFields(raw, {[key]: value}));
  };

  const summaryItems = [fields.stage, fields.kind, fields.status, fields.cost, fields.tested_on].filter(Boolean);

  return (
    <div className="frontmatter-bar">
      <button
        type="button"
        className="frontmatter-toggle"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        <span className="row" style={{gap: 6}}>
          <SlidersHorizontal size={13} aria-hidden="true" />
          <span>页面属性</span>
          {summaryItems.length > 0 ? (
            <span className="muted" style={{fontSize: 12}}>
              {summaryItems.join(' · ')}
            </span>
          ) : (
            <span className="muted" style={{fontSize: 12}}>
              标题 / 阶段 / 类型 / 状态
            </span>
          )}
        </span>
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
      </button>

      {open ? (
        <div className="frontmatter-grid">
          <label className="frontmatter-field">
            <span>页面标题</span>
            <input
              className="input"
              value={fields.title ?? ''}
              placeholder="文档标题"
              onChange={e => patchField('title', e.target.value)}
            />
          </label>
          <label className="frontmatter-field">
            <span>阶段 (stage)</span>
            <select
              className="select"
              value={fields.stage ?? ''}
              onChange={e => patchField('stage', e.target.value)}
            >
              {STAGE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="frontmatter-field">
            <span>类型 (kind)</span>
            <select
              className="select"
              value={fields.kind ?? ''}
              onChange={e => patchField('kind', e.target.value)}
            >
              {KIND_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="frontmatter-field">
            <span>状态 (status)</span>
            <select
              className="select"
              value={fields.status ?? ''}
              onChange={e => patchField('status', e.target.value)}
            >
              {STATUS_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="frontmatter-field">
            <span>耗时 / 成本 (cost)</span>
            <input
              className="input"
              value={fields.cost ?? ''}
              placeholder="例如：3 分钟 / 免费"
              onChange={e => patchField('cost', e.target.value)}
            />
          </label>
          <label className="frontmatter-field">
            <span>实测日期 / 模型 (tested_on)</span>
            <input
              className="input"
              value={fields.tested_on ?? ''}
              placeholder="例如：2026-12 / Claude & DeepSeek"
              onChange={e => patchField('tested_on', e.target.value)}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
