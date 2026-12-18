import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { InfoTip } from './ui/InfoTip';

interface Props {
  icon?: ReactNode;
  title: ReactNode;
  /** 좌측 breadcrumb 라벨 — 보통 프로젝트명. title 앞에 chevron 으로 연결 */
  breadcrumb?: ReactNode;
  /** 우측 액션 영역 — Button 등 */
  actions?: ReactNode;
  /** 이 화면이 무엇을 하는 곳인지 — 제목 옆 '?' 로 접어 둔다 */
  help?: ReactNode;
  className?: string;
}

export function PageHeader({ icon, title, breadcrumb, actions, help, className = '' }: Props) {
  return (
    <div className={`flex items-center justify-between gap-2 ${className}`}>
      <h1 className="h-page flex items-center gap-2 min-w-0">
        {icon && <span className="text-muted shrink-0 flex items-center">{icon}</span>}
        {breadcrumb && (
          <>
            <span className="text-muted truncate">{breadcrumb}</span>
            <ChevronRight size={14} className="text-muted shrink-0" />
          </>
        )}
        <span className="truncate">{title}</span>
        {help && <InfoTip content={help} />}
      </h1>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
