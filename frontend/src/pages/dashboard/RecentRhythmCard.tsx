// 대시보드 '작업 리듬 · 최근 4주' — 회고의 작업 리듬과 같은 그림을 최근 28일만. 지금 누가 밤·주말에 일하는지(관리자 신호).
// 최근 4주 활동 칸이 RHYTHM_MIN_RECENT 보다 적으면 그림 대신 안내 한 줄 — 카드가 조용히 사라지면 고장처럼 보인다.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity } from 'lucide-react';
import { activityApi } from '../../api/activity';
import { Card, InfoTip } from '../../components/ui';
import { RhythmRing, type RhythmMode } from '../../components/rhythm/RhythmRing';
import { RhythmControls, RhythmFactsGrid, RhythmLegend, RhythmPeopleTable } from '../../components/rhythm/RhythmSummary';
import { RhythmZoomModal } from '../../components/rhythm/RhythmZoomModal';
import { RHYTHM_MIN_RECENT, actorsOf, byActor, peopleRows, rhythmFacts, toPoints, type RhythmPoint } from '../../utils/workRhythm';
import { todayDay } from '../../utils/projectMap/model';

const DAYS = 28;

export function RecentRhythmCard({ projectId }: { projectId: number }) {
  const { t } = useTranslation();
  const [points, setPoints] = useState<RhythmPoint[] | null>(null);
  const [mode, setMode] = useState<RhythmMode>('hour');
  const [actor, setActor] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    let alive = true;
    setPoints(null);
    activityApi.getRhythm(projectId, DAYS + 1)
      .then((s) => { if (alive) setPoints(toPoints(s)); })
      .catch(() => { if (alive) setPoints([]); });
    return () => { alive = false; };
  }, [projectId]);

  const to = todayDay(), from = to - DAYS + 1;
  const recent = useMemo(() => (points ?? []).filter((p) => p.day >= from && p.day <= to), [points, from, to]);
  if (points == null) return null;

  const title = (
    <h2 className="text-xs flex items-center gap-2 font-semibold">
      <Activity size={14} className="text-muted" />{t('dashboard:rhythm.title')}
      <InfoTip content={t('dashboard:rhythm.help', { min: RHYTHM_MIN_RECENT })} />
    </h2>
  );
  if (recent.length < RHYTHM_MIN_RECENT) {
    return (
      <Card padding="normal">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {title}
          <p className="text-xs text-muted">{t('dashboard:rhythm.tooFew', { count: recent.length, min: RHYTHM_MIN_RECENT })}</p>
        </div>
      </Card>
    );
  }

  const unknown = t('retrospective:rhythm.unknownActor');
  const mine = byActor(recent, actor);
  const facts = rhythmFacts(mine, from, to);
  const controls = <RhythmControls mode={mode} onMode={setMode} actors={actorsOf(recent)} actor={actor} onActor={setActor} unknownLabel={unknown} />;
  const ring = { points: mine, from, to, mode, center: 'start' as const, centerLabel: t('dashboard:rhythm.center') };
  const side = (
    <>
      <RhythmFactsGrid facts={facts} />
      {actor == null && <RhythmPeopleTable rows={peopleRows(recent, from, to)} unknownLabel={unknown} />}
    </>
  );
  return (
    <Card padding="normal">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        {title}
        {controls}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-[230px_1fr] gap-4 items-center">
        <div className="flex justify-center">
          <RhythmRing {...ring} size={230} onZoom={() => setZoom(true)} />
        </div>
        <div className="min-w-0">
          {side}
          <div className="mt-2"><RhythmLegend /></div>
        </div>
      </div>
      {zoom && <RhythmZoomModal open onClose={() => setZoom(false)} title={t('dashboard:rhythm.title')} controls={controls} ring={ring} side={side} />}
    </Card>
  );
}
