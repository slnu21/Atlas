// 그림(시계·리듬 등) 오른쪽 위의 '크게 보기' 버튼 — 누르면 부모가 큰 모달을 연다.
import { Maximize2 } from 'lucide-react';

export function ZoomButton({ label, onClick, className = '' }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className={`p-1 rounded text-muted hover:text-primary hover:bg-surface-3 transition-colors ${className}`}>
      <Maximize2 size={14} />
    </button>
  );
}
