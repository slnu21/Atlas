// 프로젝트 회고 '작업 리듬' — 고른 프로젝트마다 연륜 시계 + 사실 4칸 (+ 전체일 때 사람별 표). 시안 retro-dashboard.html 탭 2.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity } from 'lucide-react';
import { activityApi } from '../../api/activity';
import { Card, InfoTip, Skeleton } from '../../components/ui';
import { RhythmRing, type RhythmCenter, type RhythmMode } from '../../components/rhythm/RhythmRing';
import { RhythmControls, RhythmFactsGrid, RhythmLegend, RhythmPeopleTable } from '../../components/rhythm/RhythmSummary';
import { RhythmZoomModal } from '../../components/rhythm/RhythmZoomModal';
import { actorsOf, byActor, peopleRows, rhythmFacts, rhythmRange, toPoints, type RhythmPoint } from '../../utils/workRhythm';
import { dateDay } from '../../utils/projectMap/model';

export interface RhythmProject { id: number; name: string; color: string; start?: string | null; end?: string | null }

export function RhythmSection({ projects }: { projects: RhythmProject[] }) {
  const { t } = useTranslation();
  const [points, setPoints] = useState<Record<number, RhythmPoint[] | null>>({});
  const [mode, setMode] = useState<RhythmMode>('hour');
  const [center, setCenter] = useState<RhythmCenter>('start');
  const [actor, setActor] = useState<string | null>(null);
  const [zoomId, setZoomId] = useState<number | null>(null);
  const ids = projects.map((p) => p.id).join(',');

  useEffect(() => {
    let alive = true;
    for (const p of projects) {
      if (points[p.id] !== undefined) continue;
      activityApi.getRhythm(p.id, 800)
        .then((s) => { if (alive) setPoints((cur) => ({ ...cur, [p.id]: toPoints(s) })); })
        .catch(() => { if (alive) setPoints((cur) => ({ ...cur, [p.id]: [] })); }); // 리듬은 곁가지 — 실패하면 빈 시계
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 고른 프로젝트 목록이 바뀔 때만 새로 받는다
  }, [ids]);

  const allActors = useMemo(() => actorsOf(projects.flatMap((p) => points[p.id] ?? [])), [projects, points]);
  const unknown = t('retrospective:rhythm.unknownActor');
  const controls = (
    <RhythmControls mode={mode} onMode={setMode} center={center} onCenter={setCenter}
      actors={allActors} actor={actor} onActor={setActor} unknownLabel={unknown} />
  );
  const centerLabel = center === 'start' ? t('retrospective:rhythm.centerStart') : t('retrospective:rhythm.centerEnd');
  // 프로젝트 하나의 리듬 계산 — 카드와 크게 보기 모달이 같이 쓴다.
  const view = (p: RhythmProject) => {
    const all = points[p.id];
    if (!all) return null;
    const range = rhythmRange(all, dateDay(p.start), dateDay(p.end));
    const mine = byActor(all, actor);
    const facts = range ? rhythmFacts(mine, range.from, range.to) : null;
    return { all, range, mine, facts };
  };
  const zoomProject = zoomId == null ? null : projects.find((p) => p.id === zoomId) ?? null;
  const zoomView = zoomProject ? view(zoomProject) : null;

  return (
    <Card padding="normal">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h3 className="h-card flex items-center gap-2">
          <span className="text-muted"><Activity size={16} /></span>{t('retrospective:rhythm.title')}
          <InfoTip content={t('retrospective:rhythm.help')} />
        </h3>
        {controls}
      </div>
      <div className={`grid gap-3 ${projects.length > 1 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        {projects.map((p) => {
          const v = view(p);
          if (!v) return <Skeleton key={p.id} height={420} />;
          const { all, range, mine, facts } = v;
          return (
            <div key={p.id} className="rounded-lg border border-default bg-surface-2 p-3 min-w-0">
              <h4 className="text-sm font-semibold text-primary flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />{p.name}
              </h4>
              <p className="text-xs text-muted">
                {range ? t('retrospective:rhythm.summary', { days: range.to - range.from + 1, count: facts!.total }) : t('retrospective:rhythm.noActivity')}
                {actor != null && ` · ${actor || unknown}`}
              </p>
              {range && facts && facts.total > 0 ? (
                <>
                  <div className="flex justify-center my-1">
                    <RhythmRing points={mine} from={range.from} to={range.to} mode={mode} center={center} size={260}
                      centerLabel={centerLabel} onZoom={() => setZoomId(p.id)} />
                  </div>
                  <RhythmFactsGrid facts={facts} />
                  {actor == null && <RhythmPeopleTable rows={peopleRows(all, range.from, range.to)} unknownLabel={unknown} />}
                </>
              ) : (
                <p className="text-sm text-muted text-center py-16">{t('retrospective:rhythm.noActivityFor')}</p>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-3"><RhythmLegend /></div>
      {zoomProject && zoomView?.range && zoomView.facts && (
        <RhythmZoomModal open onClose={() => setZoomId(null)}
          title={`${t('retrospective:rhythm.title')} · ${zoomProject.name}`}
          controls={controls}
          ring={{ points: zoomView.mine, from: zoomView.range.from, to: zoomView.range.to, mode, center, centerLabel }}
          side={<>
            <RhythmFactsGrid facts={zoomView.facts} />
            {actor == null && <RhythmPeopleTable rows={peopleRows(zoomView.all, zoomView.range.from, zoomView.range.to)} unknownLabel={unknown} />}
          </>} />
      )}
    </Card>
  );
}
