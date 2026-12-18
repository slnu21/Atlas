import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { HelpCircle } from 'lucide-react';
import { placeTooltip } from '../../utils/tooltipPlacement';

/** 라벨·제목 옆 '?' 도움말 아이콘 + hover/focus 시 뜨는 스타일 툴팁.
 *  화면에 펼쳐 두던 설명 문구는 이걸로 접는다(경고·결과 안내는 그대로 보이게 둔다).
 *  말풍선은 body 로 portal + fixed — 모달 스크롤 영역·overflow-hidden 카드에 잘리지 않고,
 *  창 오른쪽·아래 끝에서는 안쪽으로 당기거나 위로 뒤집는다. Esc 로 닫힌다.
 *  wide: 긴 설명(여러 문장·경로)용 넓은 말풍선. */
export function InfoTip({ content, wide = false, className = '' }: { content: ReactNode; wide?: boolean; className?: string }) {
  const { t } = useTranslation();
  const id = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !tipRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos(placeTooltip(r, { width: tipRef.current.offsetWidth, height: tipRef.current.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const show = () => { setPos(null); setOpen(true); };
  const hide = () => setOpen(false);

  return (
    <span className={`inline-flex align-middle shrink-0 ${className}`}>
      <button
        ref={btnRef}
        type="button"
        aria-label={t('common:help')}
        aria-describedby={open ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
        className="text-muted hover:text-secondary focus:text-secondary outline-none cursor-help"
      >
        <HelpCircle size={13} />
      </button>
      {open && createPortal(
        <span
          ref={tipRef}
          id={id}
          role="tooltip"
          style={{ position: 'fixed', top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' }}
          className={`pointer-events-none z-[60] ${wide ? 'w-96' : 'w-60'} max-w-[calc(100vw-16px)] rounded-md border border-default bg-surface-3 px-2.5 py-1.5 text-xs text-secondary normal-case font-normal tracking-normal text-left leading-snug whitespace-pre-line shadow-lg`}
        >
          {content}
        </span>,
        document.body,
      )}
    </span>
  );
}
