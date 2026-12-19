// 작업 리듬 — 회고 '작업 리듬' 섹션과 대시보드 '최근 4주' 카드의 순수 계산.
// 서버는 활동 기록을 '사람 × 10분' 칸(UTC)으로 묶어 준다(/activity/rhythm). 여기서 로컬 날짜·시각으로 바꾸고 사실을 센다.
// 일 번호는 프로젝트 맵·시계와 같은 로컬 epoch day(dayOf).
import { dayOf } from './projectMap/model';

export type RhythmKind = 'task' | 'issue' | 'meeting' | 'decision' | 'change' | 'doc' | 'worklog' | 'other';
export const RHYTHM_KINDS: RhythmKind[] = ['task', 'issue', 'meeting', 'decision', 'change', 'doc', 'worklog', 'other'];

/** 종류별 점 색 — 테마 토큰만(프리셋·사용자 테마를 따른다). */
export const RHYTHM_KIND_COLOR: Record<RhythmKind, string> = {
  task: 'var(--success)', issue: 'var(--danger)', meeting: 'var(--info)', decision: 'var(--accent-2)',
  change: 'var(--warning)', doc: 'var(--accent)', worklog: 'var(--text-muted)', other: 'var(--text-done)',
};

export interface RhythmSlot { slotUtc: string; actor: string; kind: RhythmKind; count: number }

export interface RhythmPoint {
  day: number;      // 로컬 날짜(정수 일 번호)
  hour: number;     // 로컬 시각 0..24 (소수)
  weekday: number;  // 월=0 … 일=6
  kind: RhythmKind;
  actor: string;
}

export interface RhythmFacts {
  total: number;
  nightShare: number;        // 0..1 — 22시~06시
  weekendShare: number;      // 0..1 — 토·일
  busiestWeekday: number | null;
  longestGap: number;        // 활동 없는 평일 최장 연속 일수
}

export interface PersonRow { actor: string; total: number; nightShare: number; weekendShare: number }

/** 대시보드 카드에 그림을 그리는 최소 칸 수(최근 4주). 이보다 적으면 카드는 두고 안내 한 줄만 보여 준다. */
export const RHYTHM_MIN_RECENT = 8;
/** 사람별 표에서 주황으로 표시할 문턱. */
export const NIGHT_WARN = 0.3;
export const WEEKEND_WARN = 0.2;

export const isNight = (hour: number) => hour >= 22 || hour < 6;
export const weekdayOf = (day: number) => (new Date(Math.floor(day) * 86_400_000).getUTCDay() + 6) % 7;

export function toPoints(slots: RhythmSlot[]): RhythmPoint[] {
  const out: RhythmPoint[] = [];
  for (const s of slots) {
    const t = dayOf(s.slotUtc);
    if (t == null) continue;
    const day = Math.floor(t);
    out.push({ day, hour: (t - day) * 24, weekday: weekdayOf(day), kind: s.kind, actor: s.actor || '' });
  }
  return out;
}

export const actorsOf = (points: RhythmPoint[]) => [...new Set(points.map((p) => p.actor))].sort((a, b) => a.localeCompare(b));

export const byActor = (points: RhythmPoint[], actor: string | null) => (actor == null ? points : points.filter((p) => p.actor === actor));

/** 범위 [from, to](일 번호, 포함)의 사실. 범위 밖 점은 세지 않는다. */
export function rhythmFacts(points: RhythmPoint[], from: number, to: number): RhythmFacts {
  const inRange = points.filter((p) => p.day >= from && p.day <= to);
  const n = inRange.length;
  const byDow = new Array(7).fill(0) as number[];
  for (const p of inRange) byDow[p.weekday]++;
  const max = Math.max(...byDow);
  const days = new Set(inRange.map((p) => p.day));
  let gap = 0, cur = 0;
  for (let d = from; d <= to; d++) {
    if (weekdayOf(d) >= 5) continue;
    if (days.has(d)) cur = 0; else gap = Math.max(gap, ++cur);
  }
  return {
    total: n,
    nightShare: n ? inRange.filter((p) => isNight(p.hour)).length / n : 0,
    weekendShare: n ? inRange.filter((p) => p.weekday >= 5).length / n : 0,
    busiestWeekday: n ? byDow.indexOf(max) : null,
    longestGap: gap,
  };
}

/** 사람별 한 줄(활동 많은 순). */
export function peopleRows(points: RhythmPoint[], from: number, to: number): PersonRow[] {
  return actorsOf(points)
    .map((actor) => {
      const f = rhythmFacts(byActor(points, actor), from, to);
      return { actor, total: f.total, nightShare: f.nightShare, weekendShare: f.weekendShare };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total || a.actor.localeCompare(b.actor));
}

/** 회고 범위 — 프로젝트 기간과 실제 활동을 둘 다 담는다(완료 뒤 손본 기록도 보이게). 둘 다 없으면 null. */
export function rhythmRange(points: RhythmPoint[], start: number | null, end: number | null): { from: number; to: number } | null {
  const ds = points.map((p) => p.day);
  const from = Math.min(...[start, ...ds].filter((x): x is number => x != null));
  const to = Math.max(...[end, ...ds].filter((x): x is number => x != null));
  return Number.isFinite(from) && Number.isFinite(to) && to >= from ? { from, to } : null;
}
