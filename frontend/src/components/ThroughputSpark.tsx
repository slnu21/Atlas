import { useTranslation } from 'react-i18next';
import { sparkHeights } from '../utils/projectKind';

// 상시형(#6-5) 최근 N주 처리 건수 막대. 마지막 막대 = 이번 주(진행 중, 테두리로 구분).
export function ThroughputSpark({ weekly, height = 32 }: { weekly: number[]; height?: number }) {
  const { t } = useTranslation();
  const hs = sparkHeights(weekly);
  return (
    <div
      className="flex items-end gap-[3px]"
      style={{ height }}
      role="img"
      aria-label={t('projects:kind.sparkLabel', { values: weekly.join(', ') })}
    >
      {hs.map((h, i) => (
        <span
          key={i}
          title={String(weekly[i])}
          className={`w-2 rounded-t-sm bg-[var(--info)] ${i === hs.length - 1 ? 'opacity-100 ring-2 ring-[color-mix(in_srgb,var(--info)_35%,transparent)]' : 'opacity-70'}`}
          style={{ height: `${h}%` }}
        />
      ))}
    </div>
  );
}
