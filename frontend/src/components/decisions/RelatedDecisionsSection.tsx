import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Plus, Scale, Search, X } from 'lucide-react';
import { Button, inputClass } from '../ui';
import { confirmDialog } from '../ui/ConfirmDialog';
import { decisionsApi } from '../../api/decisions';
import { isLiveDecision, sortDecisions, splitLive } from '../../utils/decisions';
import { DecisionStatusPill } from './decisionMeta';
import { DECISION_TYPE_ICON } from './decisionIcons';
import type { Decision, DecisionLinkKind } from '../../types';

// WBS 작업 편집 창 · 이슈 펼침 행의 '관련 결정' — 유효한 것 먼저, 대체됨·철회는 접어서(GitHub #7 6.1).
// 연결은 결정 쪽 API 로 한다(결정 ↔ 작업/이슈 다대다).
interface Props {
  projectId: number;
  kind: Extract<DecisionLinkKind, 'Wbs' | 'Issue'>;
  targetId: number;
}

export function RelatedDecisionsSection({ projectId, kind, targetId }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [items, setItems] = useState<Decision[]>([]);
  const [showPast, setShowPast] = useState(false);
  const [picker, setPicker] = useState<Decision[] | null>(null);
  const [keyword, setKeyword] = useState('');

  const load = () => (kind === 'Wbs' ? decisionsApi.byWbs(targetId) : decisionsApi.byIssue(targetId))
    .then(setItems).catch(() => setItems([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [kind, targetId]);

  const { live, past } = useMemo(() => splitLive(items), [items]);
  const linked = useMemo(() => new Set(items.map((d) => d.id)), [items]);
  const candidates = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return sortDecisions((picker ?? []).filter((d) => isLiveDecision(d.status) && !linked.has(d.id)
      && (!kw || d.title.toLowerCase().includes(kw))));
  }, [picker, linked, keyword]);

  const togglePicker = () => {
    if (picker) { setPicker(null); return; }
    setKeyword('');
    decisionsApi.getByProject(projectId).then(setPicker).catch(() => setPicker([]));
  };

  const link = async (id: number) => {
    try {
      await decisionsApi.link(projectId, id, kind, targetId);
      setPicker(null);
      load();
    } catch { /* client.ts 토스트 */ }
  };

  const unlink = async (d: Decision) => {
    if (!await confirmDialog({
      title: t('decisions:related.unlinkTitle'),
      message: t('decisions:related.unlinkMessage', { title: d.title }),
      confirmLabel: t('decisions:related.unlink'),
    })) return;
    try {
      await decisionsApi.unlink(projectId, d.id, kind, targetId);
      load();
    } catch { /* client.ts 토스트 */ }
  };

  const row = (d: Decision) => {
    const Icon = DECISION_TYPE_ICON[d.type];
    return (
      <li key={d.id} className="flex items-start gap-2 bg-surface-2 border border-default rounded px-2 py-1.5 text-sm">
        <Icon size={13} className="shrink-0 mt-[3px] text-secondary" aria-hidden />
        <button
          type="button"
          onClick={() => navigate(`/projects/${projectId}/decisions?highlight=${d.id}`)}
          className="flex-1 min-w-0 text-left"
          title={t('decisions:detail.goTo', { title: d.title })}
        >
          <span className={`block truncate hover:text-accent transition-colors ${isLiveDecision(d.status) ? 'text-primary' : 'text-muted line-through'}`}>{d.title}</span>
          <span className="flex items-center gap-2 mt-0.5 text-[11px] text-muted">
            <DecisionStatusPill status={d.status} />
            {d.decidedDate && <span>{d.decidedDate.slice(0, 10)}</span>}
            {d.deciderName && <span className="truncate">{d.deciderName}</span>}
          </span>
        </button>
        <button
          type="button"
          onClick={() => unlink(d)}
          className="p-0.5 text-on-danger hover:opacity-80 transition-opacity"
          title={t('decisions:related.unlink')}
          aria-label={t('decisions:related.unlinkAria', { title: d.title })}
        >
          <X size={12} />
        </button>
      </li>
    );
  };

  return (
    <div className="shrink-0 flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted font-medium flex items-center gap-1">
          <Scale size={12} /> {t('decisions:related.title', { count: items.length })}
        </p>
        <Button variant="ghost" size="sm" onClick={togglePicker} leadingIcon={<Plus size={12} />}>
          {picker ? t('common:close') : t('decisions:related.add')}
        </Button>
      </div>
      {items.length === 0 && !picker && <p className="text-xs text-muted italic">{t('decisions:related.none')}</p>}
      {live.length > 0 && <ul className="space-y-1">{live.map(row)}</ul>}
      {past.length > 0 && (
        <>
          <button type="button" onClick={() => setShowPast((v) => !v)} className="self-start flex items-center gap-1 text-xs text-muted hover:text-secondary">
            {showPast ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {t('decisions:related.hidden', { count: past.length })}
          </button>
          {showPast && <ul className="space-y-1">{past.map(row)}</ul>}
        </>
      )}
      {picker && (
        <div className="mt-1 flex flex-col gap-1.5">
          <div className="relative">
            <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('decisions:related.pickerSearch')}
              className={`${inputClass} pl-7 py-1.5 text-sm`}
              autoFocus
            />
          </div>
          <ul className="max-h-48 overflow-y-auto space-y-0.5">
            {candidates.length === 0 ? (
              <li className="text-xs text-muted text-center py-2">{t('decisions:related.pickerEmpty')}</li>
            ) : candidates.map((d) => {
              const Icon = DECISION_TYPE_ICON[d.type];
              return (
                <li key={d.id}>
                  <button type="button" onClick={() => link(d.id)} className="w-full flex items-center gap-2 px-2 py-1 rounded text-left text-sm hover:bg-surface-2">
                    <Icon size={13} className="shrink-0 text-secondary" aria-hidden />
                    <span className="flex-1 truncate text-primary">{d.title}</span>
                    <DecisionStatusPill status={d.status} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
