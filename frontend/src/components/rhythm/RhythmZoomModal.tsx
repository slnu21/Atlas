// 작업 리듬 '크게 보기' — 같은 연륜 시계를 화면 높이에 맞춰 키우고, 옆에 사실·사람별 표를 둔다.
// 대시보드 최근 4주 카드와 회고 작업 리듬이 함께 쓴다. 보기 전환(각도·중심·사람)은 부모 상태를 그대로 쓴다.
import { useEffect, useState, type ReactNode } from 'react';
import { Modal } from '../ui';
import { RhythmRing } from './RhythmRing';
import { RhythmLegend } from './RhythmSummary';

type RingProps = Omit<Parameters<typeof RhythmRing>[0], 'size' | 'onZoom'>;

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  controls: ReactNode;
  ring: RingProps;
  side: ReactNode;
}

const zoomSize = () => Math.round(Math.max(320, Math.min(window.innerHeight * 0.68, 760)));

export function RhythmZoomModal({ open, onClose, title, controls, ring, side }: Props) {
  // 창 크기가 바뀌면 다시 그려서 크기를 맞춘다(크기는 그릴 때 창 높이에서 잰다).
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    const onResize = () => setTick((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);
  const size = zoomSize();

  return (
    <Modal open={open} onClose={onClose} title={title} size="7xl">
      <div className="flex justify-end mb-3">{controls}</div>
      <div className="grid grid-cols-1 lg:grid-cols-[auto_minmax(260px,1fr)] gap-6 items-center">
        <div className="flex justify-center"><RhythmRing {...ring} size={size} /></div>
        <div className="min-w-0">
          {side}
          <div className="mt-3"><RhythmLegend /></div>
        </div>
      </div>
    </Modal>
  );
}
