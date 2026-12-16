import {useState} from 'react';
import {Lock, Users} from 'lucide-react';
import {studioApi, type StudioAccessMode} from '../api.ts';

interface AccessModeSwitchProps {
  mode: StudioAccessMode;
  onChange: (nextMode: StudioAccessMode, updatedAt: string | null) => void;
  onStatus: (status: {tone: 'ok' | 'err'; text: string}) => void;
}

export function AccessModeSwitch({mode, onChange, onStatus}: AccessModeSwitchProps) {
  const [busy, setBusy] = useState(false);
  const isOpen = mode === 'collaborators';

  const handleToggle = async () => {
    if (busy) return;
    const nextMode: StudioAccessMode = isOpen ? 'owner_only' : 'collaborators';
    setBusy(true);
    try {
      const res = await studioApi.setAccessPolicy(nextMode);
      onChange(res.mode, res.updatedAt);
      onStatus({
        tone: 'ok',
        text:
          res.mode === 'collaborators'
            ? '共创准入已开启（GitHub 协作者可登录）'
            : '已锁回仅站长模式（协作者会话即时失效）',
      });
    } catch (err) {
      onStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : '切换共创准入失败',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOpen}
      aria-label={isOpen ? '共创准入已开启，点击锁回仅自己' : '当前仅自己可用，点击开启协作者共创'}
      title={isOpen ? '协作者可进入；点击立即锁回仅自己' : '仅自己可进入；点击开启协作者共创'}
      className={`access-switch ux-btn-squish ${isOpen ? 'is-open' : ''}`}
      disabled={busy}
      onClick={() => void handleToggle()}
    >
      {isOpen ? <Users size={13} aria-hidden="true" /> : <Lock size={13} aria-hidden="true" />}
      <span>{isOpen ? '共创开' : '仅自己'}</span>
    </button>
  );
}
