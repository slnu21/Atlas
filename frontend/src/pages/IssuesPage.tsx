import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Markdown } from '../components/ui/Markdown';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, CornerDownLeft, FileText, Link as LinkIcon, ListTree, Plus, Search, Star, X } from 'lucide-react';
import { FavoriteStar } from '../components/FavoriteStar';
import { issuesApi } from '../api/issues';
import { resourcesApi } from '../api/resources';
import { wbsApi } from '../api/wbs';
import { changeLogsApi } from '../api/changelogs';
import { issueWbsLinksApi, type IssueWbsLink } from '../api/issueWbsLinks';
import { Badge, Button, Card, Input, BadgeMenu, EmptyState, FilterBar, Skeleton, DirtyDot, InfoTip, inputClass, inputClassSm, type BadgeMenuOption } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { RelatedDecisionsSection } from '../components/decisions/RelatedDecisionsSection';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { WbsTreePicker } from '../components/WbsTreePicker';
import { CategoryCombobox } from '../components/CategoryCombobox';
import { IssueColumnsModal } from '../components/issues/IssueColumnsModal';
import { useIssueColumns } from '../hooks/useIssueColumns';
import { issueStatusBadge, issuePriorityBadge } from '../utils/statusMaps';
import { customSortKey, makeIssueComparator, nextSort, type IssueSort, type IssueSortKey } from '../utils/issueSort';
import { loadIssueSort, saveIssueSort } from '../utils/issueSortStore';
import { markdownEditHandlers } from '../utils/markdownTextarea';
import { toIsoDate } from '../utils/wbsSpan';
import { useHighlightFromQuery } from '../hooks/useHighlightFromQuery';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useIntersectionLoader } from '../hooks/useIntersectionLoader';
import { useGlobalShortcut } from '../hooks/useGlobalShortcut';
import { useCurrentProject } from '../hooks/useCurrentProject';
import type { Issue, IssueCustomColumn, IssueStatus, IssuePriority, IssueWbsLinkType, Resource, WbsItem } from '../types';
import { linkTypeOptions } from '../utils/issueWbsLinkType';

const STATUS_VALUES: IssueStatus[] = ['Open', 'InProgress', 'Resolved', 'Closed'];
const PRIORITY_VALUES: IssuePriority[] = ['High', 'Medium', 'Low'];

// 열 폭 단일 진실(px) — <colgroup> 과 table min-width 계산이 같은 값을 쓴다.
// table-layout:fixed 라 콘텐츠 고유 폭은 무시되므로 여기 숫자가 곧 렌더 결과다.
// 배지·헤더가 넘치면 해당 값 하나만 조정하면 된다.
const COL_W = {
  expand: 64,
  category: 160,
  status: 128,
  priority: 104,
  assignee: 192,
  date: 148,
  custom: 144,
  actions: 56,
} as const;

// 제목 열 최소 폭 — 이보다 좁아져야 하는 상황이면 표가 가로 스크롤된다.
// (예전엔 min-w-[720px] 이 실제 필요 폭보다 작아서, 스크롤 대신 제목 열만 0 까지 찌그러졌다.)
const TITLE_MIN_W = 320;

const FIXED_COLS_W = COL_W.expand + COL_W.category + COL_W.status + COL_W.priority
  + COL_W.assignee + COL_W.date * 3 + COL_W.actions;
const tableMinWidth = (customCount: number) =>
  FIXED_COLS_W + COL_W.custom * customCount + TITLE_MIN_W;

// 이슈 행 인라인 편집 필드 — 평상시엔 평문처럼(투명 테두리), 호버·포커스 시에만 편집칸으로 강조.
// 전역 input 스타일(surface-2 배경 + 기본 테두리)을 bg-transparent/border-transparent 로 덮어쓴다.
const ghostFieldClass =
  'w-full bg-transparent border border-transparent rounded px-1.5 py-1 transition-colors hover:border-default focus:border-default focus:bg-surface-2 focus:outline-none';

// STATUS_OPTIONS / PRIORITY_OPTIONS 는 라벨이 i18n 에 의존하므로 컴포넌트 내부에서 useMemo 로 생성한다.

export function IssuesPage() {
  const { t } = useTranslation();
  const { projectId } = useParams<{ projectId: string }>();
  const pid = parseInt(projectId!);
  const project = useCurrentProject();
  const navigate = useNavigate();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [wbsItems, setWbsItems] = useState<WbsItem[]>([]);
  const [linkCountByIssue, setLinkCountByIssue] = useState<Map<number, number>>(new Map());
  const [sourceCountByIssue, setSourceCountByIssue] = useState<Record<number, number>>({});
  const [filter, setFilter] = useState<IssueStatus | 'All'>('All');
  const [priorityFilter, setPriorityFilter] = useState<IssuePriority | 'All'>('All');
  const [assigneeFilter, setAssigneeFilter] = useState<number | 'All' | 'Unassigned'>('All');
  const [favOnly, setFavOnly] = useState(false);
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebouncedValue(keyword, 200);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const { columns, addColumn, renameColumn, removeColumn, moveColumn } = useIssueColumns(pid);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);

  // 사용자 지정 정렬 — null 이면 기본 순서(즐겨찾기 → 상태순).
  // 라우트는 projectId 만 바뀌고 컴포넌트는 재사용되므로(라우트에 key 없음) pid 마다 다시 읽는다.
  const [sort, setSort] = useState<IssueSort | null>(null);
  useEffect(() => { setSort(loadIssueSort(pid)); }, [pid]);
  const handleSort = useCallback((key: IssueSortKey) => {
    setSort((prev) => {
      const next = nextSort(prev, key);
      saveIssueSort(pid, next);
      return next;
    });
  }, [pid]);

  // 고정 10열(펼침·분류·제목·상태·우선순위·담당자·발생·기한·해결·액션) + 사용자 N열.
  const totalCols = 10 + columns.length;
  // 분류 자동완성 후보 — 로드된 issues 에서 distinct(비어있지 않은 값). 편집 즉시 재계산.
  const categories = useMemo(
    () => Array.from(new Set(issues.map((i) => i.category?.trim()).filter(Boolean) as string[]))
      .sort((a, b) => a.localeCompare(b)),
    [issues],
  );
  // 담당자 정렬용 — issue.assigneeName 은 낙관적 갱신 후 stale 이라 리소스 마스터에서 해석한다.
  const resourceNameById = useMemo(
    () => new Map(resources.map((r) => [r.id, r.name] as const)),
    [resources],
  );

  useGlobalShortcut('mod+n', () => {
    const el = document.querySelector('[data-issue-quickadd]') as HTMLInputElement | null;
    if (el) { el.focus(); el.scrollIntoView({ block: 'center' }); }
  });

  // link tuple → issueId 별 카운트 Map. 0 인 issue 는 키 미포함 (배지 분기에서 falsy 처리).
  const computeLinkCounts = (links: { issueId: number }[]) => {
    const m = new Map<number, number>();
    for (const { issueId } of links) m.set(issueId, (m.get(issueId) ?? 0) + 1);
    return m;
  };

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [is, rs, ws, lks, srcCounts] = await Promise.all([
        issuesApi.getByProject(pid),
        resourcesApi.getAll(),
        wbsApi.getByProject(pid),
        issueWbsLinksApi.byProject(pid).catch(() => []),
        changeLogsApi.getSourceCounts(pid).catch(() => ({ byIssueId: {}, byWbsItemId: {} })),
      ]);
      setIssues(is);
      setResources(rs);
      setWbsItems(ws);
      setLinkCountByIssue(computeLinkCounts(lks));
      setSourceCountByIssue(srcCounts.byIssueId);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [pid]);

  // CRUD 후 issues + link 카운트 다시 fetch (로딩 깜빡임 없이). 실패는 api/client 토스트 처리.
  const refreshIssues = useCallback(() => {
    issuesApi.getByProject(pid).then(setIssues).catch(() => {});
    issueWbsLinksApi.byProject(pid).then((lks) => setLinkCountByIssue(computeLinkCounts(lks))).catch(() => {});
    changeLogsApi.getSourceCounts(pid).then((c) => setSourceCountByIssue(c.byIssueId)).catch(() => {});
  }, [pid]);

  // 펼침 행 안에서 link create/delete 후 카운트만 갱신.
  const refreshLinkCounts = useCallback(() => {
    issueWbsLinksApi.byProject(pid).then((lks) => setLinkCountByIssue(computeLinkCounts(lks))).catch(() => {});
  }, [pid]);

  useEffect(() => { load(); }, [load]);

  useHighlightFromQuery([issues.length]);

  const handleDelete = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!await confirmDialog({
      title: t('issues:delete.title'),
      message: t('issues:delete.message'),
      confirmLabel: t('common:delete'),
      danger: true,
    })) return;
    await issuesApi.delete(pid, id);
    if (expanded === id) setExpanded(null);
    refreshIssues();
  };

  // 옵티미스틱 업데이트 후 백엔드에 PUT. 실패 시 원래 값으로 롤백.
  // 백엔드 PUT 은 assigneeName 을 응답으로 채우므로 페이로드에서 빼고 보낸다.
  const updateField = async <K extends keyof Issue>(id: number, key: K, value: Issue[K]) => {
    const target = issues.find((i) => i.id === id);
    if (!target || target[key] === value) return;
    const next = { ...target, [key]: value };
    setIssues((prev) => prev.map((i) => (i.id === id ? next : i)));
    const { assigneeName: _ignored, ...payload } = next;
    try {
      await issuesApi.update(pid, id, payload as Partial<Issue>);

      // Open/InProgress → Resolved/Closed 전환 시 "변경이력 추가" 토스트.
      // 한방향 트리거 (Closed → Open 은 안 뜸).
      if (key === 'status') {
        const openSet: IssueStatus[] = ['Open', 'InProgress'];
        const closedSet: IssueStatus[] = ['Resolved', 'Closed'];
        const wasOpen = openSet.includes(target.status);
        const nowClosed = closedSet.includes(value as IssueStatus);
        if (wasOpen && nowClosed) {
          toast(t('issues:toast.closed', { title: target.title }), {
            action: {
              label: t('issues:toast.addChangelog'),
              onClick: () => navigate(`/projects/${pid}/changelogs?newWithSourceIssue=${id}`),
            },
          });
        }
      }
    } catch {
      // api/client.ts 가 토스트 처리 — 여기서는 행 값만 원복.
      setIssues((prev) => prev.map((i) => (i.id === id ? target : i)));
    }
  };

  const handleQuickCreate = async () => {
    const title = newTitle.trim();
    if (!title) return;
    await issuesApi.create({
      projectId: pid,
      title,
      description: '',
      status: 'Open',
      priority: 'Medium',
      assigneeResourceId: null,
      dueDate: undefined,
      // 발생일자 기본값 = 오늘(로컬). 대개 발생 당일 등록하므로 프리필하고, 필요 시 행에서 수정.
      occurredOn: toIsoDate(Date.now()),
    });
    setNewTitle('');
    refreshIssues();
    toast.success(t('issues:toast.created', { title }));
  };

  const comparator = useMemo(
    () => makeIssueComparator(sort, { columns, resourceNameById }),
    [sort, columns, resourceNameById],
  );

  const filtered = useMemo(() => {
    const kw = debouncedKeyword.trim().toLowerCase();
    return issues.filter((i) => {
      if (filter !== 'All' && i.status !== filter) return false;
      if (priorityFilter !== 'All' && i.priority !== priorityFilter) return false;
      if (assigneeFilter === 'Unassigned' && i.assigneeResourceId != null) return false;
      if (typeof assigneeFilter === 'number' && i.assigneeResourceId !== assigneeFilter) return false;
      if (favOnly && !i.isFavorite) return false;
      if (kw) {
        const hay = `${i.title} ${i.description ?? ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    })
      // 정렬 규칙은 utils/issueSort.ts 단일 진실. 동률은 안정 정렬로 기존 순서 유지.
      .sort(comparator);
  }, [issues, filter, priorityFilter, assigneeFilter, favOnly, debouncedKeyword, comparator]);

  // 점진 렌더링 — 초기 PAGE 건만 렌더, 하단 sentinel 교차 시 확장. 필터 변경 시 리셋.
  const PAGE = 40;
  const [visibleCount, setVisibleCount] = useState(PAGE);
  // 표는 자체 스크롤 컨테이너(scrollBoxRef) 안에서 세로/가로로 움직인다.
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  // 정렬 변경도 리셋 대상 — 빠뜨리면 상위 40건만 재정렬된 것처럼 보인다.
  // 목록 순서·구성이 바뀌면 스크롤도 맨 위로 — 안 그러면 새 순서의 중간부터 보게 된다.
  useEffect(() => {
    setVisibleCount(PAGE);
    scrollBoxRef.current?.scrollTo({ top: 0 });
  }, [filter, priorityFilter, assigneeFilter, favOnly, debouncedKeyword, sort]);
  const visible = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const sentinelRef = useRef<HTMLTableRowElement | null>(null);
  // sentinel 의 root 도 그 스크롤 컨테이너여야 rootMargin 선행 트리거가 산다.
  useIntersectionLoader(sentinelRef, visible.length < filtered.length, () => setVisibleCount((c) => c + PAGE), scrollBoxRef);

  // 즐겨찾기 토글 — 낙관적 갱신 후 영속(실패 시 롤백).
  const toggleFavorite = useCallback((issue: Issue) => {
    const next = !issue.isFavorite;
    setIssues((prev) => prev.map((i) => (i.id === issue.id ? { ...i, isFavorite: next } : i)));
    issuesApi.toggleFavorite(pid, issue.id, next).catch(() => {
      setIssues((prev) => prev.map((i) => (i.id === issue.id ? { ...i, isFavorite: !next } : i)));
    });
  }, [pid]);

  if (loading) {
    return (
      <div className="p-6 space-y-4">
        <PageHeader icon={<AlertTriangle size={18} />} breadcrumb={project?.name} title={t('issues:title')} />
        <Card padding="spacious">
          <Skeleton height={18} width="30%" />
          <div className="mt-4 space-y-2">
            {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={28} />)}
          </div>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 space-y-4">
        <PageHeader icon={<AlertTriangle size={18} />} breadcrumb={project?.name} title={t('issues:title')} />
        <Card padding="spacious">
          <EmptyState error={error} onRetry={load} />
        </Card>
      </div>
    );
  }

  return (
    // 화면 높이를 채우는 flex 컬럼 — 세로 스크롤을 표 카드 안쪽에 가둔다.
    // 페이지 전체가 스크롤되면 표 하단의 가로 스크롤바가 화면 밖으로 밀려 잡을 수가 없다.
    <div className="p-6 space-y-4 h-full flex flex-col min-h-0">
      <PageHeader icon={<AlertTriangle size={18} />} breadcrumb={project?.name} title={t('issues:title')} />

      <FilterBar className="flex-col items-stretch shrink-0">
        <div className="flex gap-2 flex-wrap items-center">
          <Button variant={filter === 'All' ? 'primary' : 'secondary'} size="sm" onClick={() => setFilter('All')}>
            {t('issues:filter.all', { count: issues.length })}
          </Button>
          {(['Open', 'InProgress', 'Resolved', 'Closed'] as IssueStatus[]).map((s) => {
            const count = issues.filter((i) => i.status === s).length;
            return (
              <Button
                key={s}
                variant={filter === s ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setFilter(s)}
              >
                {t(issueStatusBadge[s].labelKey)} ({count})
              </Button>
            );
          })}
        </div>

        <div className="flex gap-2 flex-wrap items-center">
          <Input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('issues:searchPlaceholder')}
            leadingIcon={<Search size={14} />}
            inputSize="sm"
            fullWidth={false}
            wrapperClassName="w-56"
          />
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as IssuePriority | 'All')}
            className={`${inputClassSm} w-32`}
          >
            <option value="All">{t('issues:filter.allPriority')}</option>
            {PRIORITY_VALUES.map((p) => (
              <option key={p} value={p}>{t(issuePriorityBadge[p].labelKey)}</option>
            ))}
          </select>
          <select
            value={String(assigneeFilter)}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'All' || v === 'Unassigned') setAssigneeFilter(v);
              else setAssigneeFilter(Number(v));
            }}
            className={`${inputClassSm} w-40`}
          >
            <option value="All">{t('issues:filter.allAssignee')}</option>
            <option value="Unassigned">{t('issues:filter.unassignedOnly')}</option>
            {resources.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
          <Button
            variant={favOnly ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setFavOnly((v) => !v)}
            leadingIcon={<Star size={14} className={favOnly ? 'fill-current' : ''} />}
          >
            {t('common:favorite.onlyFavorites')}
          </Button>
          {(keyword || priorityFilter !== 'All' || assigneeFilter !== 'All' || filter !== 'All' || favOnly) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setKeyword('');
                setPriorityFilter('All');
                setAssigneeFilter('All');
                setFilter('All');
                setFavOnly(false);
              }}
            >
              {t('issues:filter.reset')}
            </Button>
          )}
        </div>
      </FilterBar>

      {/* 이 카드가 유일한 스크롤 컨테이너(세로+가로). flex-1 min-h-0 으로 남은 높이를 차지하므로
          가로 스크롤바가 항상 화면 하단에 붙어 있다. min-h 는 화면이 아주 낮을 때의 하한. */}
      <Card ref={scrollBoxRef} padding="none" className="overflow-auto flex-1 min-h-[16rem]">
        {/* table-fixed + colgroup 으로 열 폭을 확정한다. 컨테이너가 minWidth 보다 좁아지면
            열이 찌그러지는 대신 Card 가 가로 스크롤한다. <col> 개수 = totalCols 여야 한다. */}
        <table className="data-table w-full table-fixed" style={{ minWidth: tableMinWidth(columns.length) }}>
          <colgroup>
            <col style={{ width: COL_W.expand }} />
            <col style={{ width: COL_W.category }} />
            <col />{/* 제목 — 폭 미지정. 유일한 auto 열이라 남는 폭을 전부 흡수한다. */}
            <col style={{ width: COL_W.status }} />
            <col style={{ width: COL_W.priority }} />
            <col style={{ width: COL_W.assignee }} />
            <col style={{ width: COL_W.date }} />
            <col style={{ width: COL_W.date }} />
            <col style={{ width: COL_W.date }} />
            {columns.map((col) => <col key={col.key} style={{ width: COL_W.custom }} />)}
            <col style={{ width: COL_W.actions }} />
          </colgroup>
          <thead>
            {/* sticky 는 <tr> 이 아니라 <th> 에 걸어야 먹는다. border-collapse 라 아래 구분선도
                border 대신 inset shadow 로 그린다(스크롤 시 테두리가 같이 밀려나므로). */}
            <tr className="text-xs text-muted [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-[var(--bg-surface)] [&>th]:shadow-[inset_0_-1px_0_var(--border-default)]">
              <th scope="col" className="py-3 px-3" />
              <SortableTh sortKey="category" label={t('issues:th.category')} sort={sort} onSort={handleSort} />
              <SortableTh sortKey="title" label={t('issues:th.title')} sort={sort} onSort={handleSort} />
              <SortableTh sortKey="status" label={t('issues:th.status')} sort={sort} onSort={handleSort} />
              <SortableTh sortKey="priority" label={t('issues:th.priority')} sort={sort} onSort={handleSort} />
              <SortableTh sortKey="assignee" label={t('issues:th.assignee')} sort={sort} onSort={handleSort} />
              <SortableTh sortKey="occurredOn" label={t('issues:th.occurred')} sort={sort} onSort={handleSort} />
              <SortableTh sortKey="dueDate" label={t('issues:th.due')} sort={sort} onSort={handleSort} />
              <SortableTh sortKey="resolvedDate" label={t('issues:th.resolved')} sort={sort} onSort={handleSort} />
              {columns.map((col) => (
                <SortableTh key={col.key} sortKey={customSortKey(col.key)} label={col.name} sort={sort} onSort={handleSort} />
              ))}
              <th scope="col" className="text-right py-3 px-3 font-medium">
                <button
                  type="button"
                  onClick={() => setColumnsModalOpen(true)}
                  className="p-1 text-muted hover:text-primary transition-colors"
                  title={t('issues:columns.add')}
                  aria-label={t('issues:columns.add')}
                >
                  <Plus size={14} />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {/* 상단 빈 행 — 제목 + Enter / 추가 버튼으로 빠르게 신규 생성 */}
            <tr className="bg-surface-2/30">
              <td className="py-2 px-4 text-muted">
                <Plus size={14} />
              </td>
              <td className="py-2 px-3" colSpan={totalCols - 2}>
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleQuickCreate(); }}
                  placeholder={t('issues:quickAddPlaceholder')}
                  data-issue-quickadd
                  className="w-full bg-transparent text-sm text-primary placeholder:text-muted/70 focus:outline-none border-none px-0 py-0"
                />
              </td>
              <td className="py-2 px-3">
                <button
                  type="button"
                  onClick={handleQuickCreate}
                  className="p-1 text-muted hover:text-primary transition-colors"
                  title={t('issues:add')}
                  aria-label={t('issues:add')}
                >
                  <CornerDownLeft size={16} />
                </button>
              </td>
            </tr>

            {filtered.length === 0 && (
              <tr>
                <td colSpan={totalCols} className="p-0">
                  <EmptyState
                    icon={<AlertTriangle size={36} />}
                    title={t('issues:empty.title')}
                    description={
                      filter === 'All' && priorityFilter === 'All' && assigneeFilter === 'All' && !favOnly && !keyword
                        ? t('issues:empty.descNone')
                        : t('issues:empty.descFiltered')
                    }
                  />
                </td>
              </tr>
            )}
            {visible.map((it) => (
              <IssueRow
                key={it.id}
                issue={it}
                resources={resources}
                wbsItems={wbsItems}
                projectId={pid}
                categories={categories}
                columns={columns}
                totalCols={totalCols}
                linkCount={linkCountByIssue.get(it.id) ?? 0}
                sourceCount={sourceCountByIssue[it.id] ?? 0}
                expanded={expanded === it.id}
                onToggleExpand={() => setExpanded((prev) => (prev === it.id ? null : it.id))}
                onUpdate={updateField}
                onDelete={handleDelete}
                onToggleFavorite={() => toggleFavorite(it)}
                onLinksChanged={refreshLinkCounts}
              />
            ))}
            {visible.length < filtered.length && (
              <tr ref={sentinelRef} aria-hidden>
                <td colSpan={totalCols} className="h-1 p-0" />
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <IssueColumnsModal
        open={columnsModalOpen}
        columns={columns}
        onClose={() => setColumnsModalOpen(false)}
        addColumn={addColumn}
        renameColumn={renameColumn}
        removeColumn={removeColumn}
        moveColumn={moveColumn}
      />
    </div>
  );
}

// 클릭 정렬 헤더. 3상태 사이클(오름 → 내림 → 기본)이라 별도 '정렬 해제' 버튼이 필요 없다.
// aria-sort 는 th 에 달아야 스크린리더가 읽는다(버튼 아님).
function SortableTh({ sortKey, label, sort, onSort }: {
  sortKey: IssueSortKey;
  label: string;
  sort: IssueSort | null;
  onSort: (key: IssueSortKey) => void;
}) {
  const { t } = useTranslation();
  const active = sort?.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={!active ? 'none' : sort.dir === 'asc' ? 'ascending' : 'descending'}
      className="text-left py-3 px-3 font-medium"
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        aria-label={t('issues:sort.byColumn', { column: label })}
        title={`${label} — ${t('issues:sort.tooltip')}`}
        className={`group flex items-center gap-1 max-w-full whitespace-nowrap transition-colors ${active ? 'text-primary' : 'hover:text-primary'}`}
      >
        <span className="truncate">{label}</span>
        <Icon
          size={12}
          aria-hidden="true"
          className={`shrink-0 ${active ? 'text-accent' : 'opacity-30 group-hover:opacity-70'}`}
        />
      </button>
    </th>
  );
}

function IssueRow({
  issue, resources, wbsItems, projectId, categories, columns, totalCols, linkCount, sourceCount, expanded, onToggleExpand, onUpdate, onDelete, onToggleFavorite, onLinksChanged,
}: {
  issue: Issue;
  resources: Resource[];
  wbsItems: WbsItem[];
  projectId: number;
  categories: string[];
  columns: IssueCustomColumn[];
  totalCols: number;
  linkCount: number;
  sourceCount: number;
  expanded: boolean;
  onToggleExpand: () => void;
  onUpdate: <K extends keyof Issue>(id: number, key: K, value: Issue[K]) => void;
  onDelete: (id: number, e: React.MouseEvent) => void;
  onToggleFavorite: () => void;
  onLinksChanged: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const STATUS_OPTIONS = useMemo<BadgeMenuOption<IssueStatus>[]>(
    () => STATUS_VALUES.map((s) => ({ value: s, label: t(issueStatusBadge[s].labelKey), variant: issueStatusBadge[s].variant })),
    [t],
  );
  const PRIORITY_OPTIONS = useMemo<BadgeMenuOption<IssuePriority>[]>(
    () => PRIORITY_VALUES.map((p) => ({ value: p, label: t(issuePriorityBadge[p].labelKey), variant: issuePriorityBadge[p].variant })),
    [t],
  );
  // 완료(Resolved/Closed) 이슈는 WBS·일정과 동일한 item-done(흐림+취소선) 공통 스타일.
  const isDone = issue.status === 'Resolved' || issue.status === 'Closed';
  const [title, setTitle] = useState(issue.title);
  const [dueDate, setDueDate] = useState(issue.dueDate?.slice(0, 10) ?? '');
  const [occurredOn, setOccurredOn] = useState(issue.occurredOn?.slice(0, 10) ?? '');
  const [resolvedDate, setResolvedDate] = useState(issue.resolvedDate?.slice(0, 10) ?? '');

  useEffect(() => { setTitle(issue.title); }, [issue.title]);
  useEffect(() => { setDueDate(issue.dueDate?.slice(0, 10) ?? ''); }, [issue.dueDate]);
  useEffect(() => { setOccurredOn(issue.occurredOn?.slice(0, 10) ?? ''); }, [issue.occurredOn]);
  useEffect(() => { setResolvedDate(issue.resolvedDate?.slice(0, 10) ?? ''); }, [issue.resolvedDate]);

  return (
    <>
      <tr data-highlight-id={issue.id} className="border-b border-default last:border-0 hover:bg-surface-2 transition-colors">
        <td className="py-2 px-3">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onToggleExpand}
              className="text-muted hover:text-primary transition-colors"
              title={expanded ? t('issues:row.collapse') : t('issues:row.expand')}
            >
              {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
            <FavoriteStar active={!!issue.isFavorite} onToggle={onToggleFavorite} size={14} />
          </div>
        </td>
        <td className="py-2 px-3">
          <CategoryCombobox
            value={issue.category ?? ''}
            suggestions={categories}
            onCommit={(v) => onUpdate(issue.id, 'category', v || undefined)}
            placeholder={t('issues:row.categoryPlaceholder')}
            title={t('issues:th.category')}
            className={`${ghostFieldClass} text-xs`}
          />
        </td>
        <td className="py-2 px-3">
          <div className="flex items-center gap-2">
            {issue.sequenceNumber ? (
              <span className="text-xs text-muted shrink-0 tabular-nums" title={t('issues:row.seqTitle')}>#{issue.sequenceNumber}</span>
            ) : null}
            <div className="relative flex-1 min-w-0">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => onUpdate(issue.id, 'title', title)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                title={t('issues:row.editTitle')}
                className={`w-full bg-transparent text-sm ${isDone ? 'item-done' : 'text-primary'} font-medium focus:outline-none hover:bg-surface-3 focus:bg-surface-2 rounded pl-1.5 pr-5 py-1 transition-colors border border-transparent hover:border-default focus:border-default cursor-text`}
              />
              <DirtyDot visible={title !== issue.title} className="absolute top-1/2 right-2 -translate-y-1/2" />
            </div>
            {linkCount > 0 && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="shrink-0"
                title={t('issues:row.viewLinkedWbs')}
                aria-label={t('issues:row.viewLinkedWbsAria', { count: linkCount })}
              >
                <Badge variant="neutral" size="sm" className="cursor-pointer hover:bg-accent-soft hover:text-accent transition-colors">
                  <LinkIcon size={10} className="mr-0.5" /> {linkCount}
                </Badge>
              </button>
            )}
            {sourceCount > 0 && (
              <button
                type="button"
                onClick={() => navigate(`/projects/${projectId}/changelogs?sourceIssue=${issue.id}`)}
                className="shrink-0"
                title={t('issues:row.viewSourceChangelog')}
                aria-label={t('issues:row.viewSourceChangelogAria', { count: sourceCount })}
              >
                <Badge variant="info" size="sm" className="cursor-pointer hover:bg-accent-soft hover:text-accent transition-colors">
                  <FileText size={10} className="mr-0.5" /> {sourceCount}
                </Badge>
              </button>
            )}
          </div>
        </td>
        <td className="py-2 px-3">
          <BadgeMenu<IssueStatus>
            value={issue.status}
            options={STATUS_OPTIONS}
            onChange={(next) => onUpdate(issue.id, 'status', next)}
            title={t('issues:row.changeStatus')}
          />
        </td>
        <td className="py-2 px-3">
          <BadgeMenu<IssuePriority>
            value={issue.priority}
            options={PRIORITY_OPTIONS}
            onChange={(next) => onUpdate(issue.id, 'priority', next)}
            title={t('issues:row.changePriority')}
          />
        </td>
        <td className="py-2 px-3">
          <select
            value={issue.assigneeResourceId ?? ''}
            onChange={(e) => onUpdate(issue.id, 'assigneeResourceId', e.target.value ? Number(e.target.value) : null)}
            className={`${ghostFieldClass} text-xs`}
          >
            <option value="">{t('issues:row.unassigned')}</option>
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}{r.department ? ` (${r.department})` : ''}
              </option>
            ))}
          </select>
        </td>
        <td className="py-2 px-3">
          <div className="relative">
            <input
              type="date"
              value={occurredOn}
              onChange={(e) => setOccurredOn(e.target.value)}
              onBlur={() => onUpdate(issue.id, 'occurredOn', occurredOn || undefined)}
              className={`${ghostFieldClass} text-xs pr-6`}
            />
            <DirtyDot
              visible={occurredOn !== (issue.occurredOn?.slice(0, 10) ?? '')}
              className="absolute top-1/2 right-2 -translate-y-1/2 pointer-events-none"
            />
          </div>
        </td>
        <td className="py-2 px-3">
          <div className="relative">
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              onBlur={() => onUpdate(issue.id, 'dueDate', dueDate || undefined)}
              className={`${ghostFieldClass} text-xs pr-6`}
            />
            <DirtyDot
              visible={dueDate !== (issue.dueDate?.slice(0, 10) ?? '')}
              className="absolute top-1/2 right-2 -translate-y-1/2 pointer-events-none"
            />
          </div>
        </td>
        <td className="py-2 px-3">
          <div className="relative">
            <input
              type="date"
              value={resolvedDate}
              onChange={(e) => setResolvedDate(e.target.value)}
              onBlur={() => onUpdate(issue.id, 'resolvedDate', resolvedDate || undefined)}
              title={t('issues:row.resolvedHint')}
              className={`${ghostFieldClass} text-xs pr-6`}
            />
            <DirtyDot
              visible={resolvedDate !== (issue.resolvedDate?.slice(0, 10) ?? '')}
              className="absolute top-1/2 right-2 -translate-y-1/2 pointer-events-none"
            />
          </div>
        </td>
        {columns.map((col) => (
          <td key={col.key} className="py-2 px-3">
            <CustomFieldCell
              col={col}
              value={issue.customFields?.[col.key] ?? ''}
              onCommit={(next) => {
                const merged = { ...(issue.customFields ?? {}) };
                if (next.trim()) merged[col.key] = next.trim(); else delete merged[col.key];
                onUpdate(issue.id, 'customFields', merged);
              }}
            />
          </td>
        ))}
        <td className="py-2 px-3">
          <button
            onClick={(e) => onDelete(issue.id, e)}
            className="p-1 text-on-danger hover:opacity-80 transition-opacity"
            title={t('common:delete')}
          >
            <X size={14} />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-default bg-surface-2/30">
          <td />
          <td colSpan={totalCols - 1} className="py-3 px-3 pr-4 space-y-3">
            <div>
              <p className="text-xs text-muted font-medium mb-1 flex items-center gap-1">{t('issues:row.descriptionLabel')} <InfoTip content={t('issues:row.descriptionHelp')} /></p>
              <DescriptionField
                value={issue.description ?? ''}
                onSave={(next) => onUpdate(issue.id, 'description', next)}
              />
            </div>
            <RelatedWbsSection issueId={issue.id} projectId={projectId} wbsItems={wbsItems} onLinksChanged={onLinksChanged} />
            <RelatedDecisionsSection projectId={projectId} kind="Issue" targetId={issue.id} />
          </td>
        </tr>
      )}
    </>
  );
}

// 사용자 정의 커스텀 컬럼 셀 — 유형별 입력(text/date/number). 자체 draft + DirtyDot.
// .map 안에서 hook 을 쓰려면 컴포넌트 경계가 필요해 별도 분리.
function CustomFieldCell({ col, value, onCommit }: {
  col: IssueCustomColumn;
  value: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  const commit = () => {
    const next = draft.trim();
    // 숫자 컬럼은 비숫자 입력 거부 — draft 를 직전 값으로 되돌림.
    if (col.type === 'number' && next && Number.isNaN(Number(next))) { setDraft(value); return; }
    if (next !== value) onCommit(next);
  };

  const cls = `${ghostFieldClass} text-xs`;
  if (col.type === 'date') {
    return (
      <div className="relative">
        <input
          type="date"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          className={`${cls} pr-6`}
        />
        <DirtyDot visible={draft !== value} className="absolute top-1/2 right-2 -translate-y-1/2 pointer-events-none" />
      </div>
    );
  }
  return (
    <div className="relative">
      <input
        type={col.type === 'number' ? 'number' : 'text'}
        inputMode={col.type === 'number' ? 'decimal' : undefined}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className={`${cls} pr-5 ${col.type === 'number' ? 'text-right' : ''}`}
      />
      <DirtyDot visible={draft !== value} className="absolute top-1/2 right-2 -translate-y-1/2 pointer-events-none" />
    </div>
  );
}

// 한 Issue 의 관련 WBS 링크 목록 + 추가/해제. 펼침 행 안에서 항상 마운트되므로
// 펼치는 순간 fetch. link 변동 시 부모(IssuesPage) 의 byProject 카운트도 갱신 (onLinksChanged).
function RelatedWbsSection({ issueId, projectId, wbsItems, onLinksChanged }: {
  issueId: number; projectId: number; wbsItems: WbsItem[]; onLinksChanged: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const linkOptions = useMemo(() => linkTypeOptions(t), [t]);
  const [links, setLinks] = useState<IssueWbsLink[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerType, setPickerType] = useState<IssueWbsLinkType>('RelatesTo');

  const load = () => issueWbsLinksApi.byIssue(issueId).then(setLinks).catch(() => setLinks([]));
  useEffect(() => { load(); }, [issueId]);

  const excludeIds = useMemo(() => new Set(links.map((l) => l.wbsItemId)), [links]);

  const handleAdd = async (wbsItemId: number) => {
    try {
      await issueWbsLinksApi.create(issueId, wbsItemId, pickerType);
      setPickerOpen(false);
      load();
      onLinksChanged();
    } catch { /* 토스트는 api/client.ts */ }
  };

  const handleChangeType = async (link: IssueWbsLink, next: IssueWbsLinkType) => {
    if (link.type === next) return;
    try {
      await issueWbsLinksApi.updateType(link.id, next);
      load();
    } catch { /* api/client.ts */ }
  };

  const handleRemove = async (wbsItemId: number, name: string) => {
    if (!await confirmDialog({
      title: t('issues:links.removeTitle'),
      message: t('issues:links.removeMessage', { name }),
      confirmLabel: t('issues:links.remove'),
      danger: false,
    })) return;
    await issueWbsLinksApi.delete(issueId, wbsItemId);
    load();
    onLinksChanged();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <p className="text-xs text-muted font-medium flex items-center gap-1">
          <ListTree size={12} /> {t('issues:links.title', { count: links.length })}
        </p>
        <Button variant="ghost" size="sm" onClick={() => setPickerOpen((v) => !v)} leadingIcon={<Plus size={12} />}>
          {pickerOpen ? t('common:close') : t('issues:links.add')}
        </Button>
      </div>
      {links.length === 0 && !pickerOpen ? (
        <p className="text-xs text-muted italic">{t('issues:links.empty')}</p>
      ) : (
        <ul className="space-y-1">
          {links.map((l) => (
            <li key={l.id} className="flex items-center gap-2 bg-surface-2 border border-default rounded px-2 py-1 text-sm">
              <BadgeMenu<IssueWbsLinkType>
                value={l.type}
                options={linkOptions}
                onChange={(next) => handleChangeType(l, next)}
                title={t('issues:links.changeType')}
              />
              <button
                type="button"
                onClick={() => navigate(`/projects/${projectId}/wbs?highlight=${l.wbsItemId}`)}
                className="flex-1 text-left text-primary hover:text-accent truncate transition-colors"
              >
                {l.wbsItemName ?? `#${l.wbsItemId}`}
              </button>
              <span className="text-xs text-muted shrink-0">#{l.wbsItemId}</span>
              <button
                type="button"
                onClick={() => handleRemove(l.wbsItemId, l.wbsItemName ?? `#${l.wbsItemId}`)}
                className="p-0.5 text-on-danger hover:opacity-80 transition-opacity"
                title={t('issues:links.remove')}
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {pickerOpen && (
        <>
          <div className="flex items-center gap-2 mt-2 mb-1 text-xs text-muted">
            <span>{t('issues:links.relationType')}</span>
            <select
              value={pickerType}
              onChange={(e) => setPickerType(e.target.value as IssueWbsLinkType)}
              className="bg-surface-2 border border-default rounded px-1.5 py-0.5 text-xs text-secondary"
            >
              {linkOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div className="h-64">
            <WbsTreePicker
              items={wbsItems}
              selectedId={null}
              excludeIds={excludeIds}
              showRoot={false}
              onSelect={(id) => { if (id != null) handleAdd(id); }}
            />
          </div>
        </>
      )}
    </div>
  );
}

function DescriptionField({ value, onSave }: { value: string; onSave: (next: string) => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => { setDraft(value); }, [value]);

  if (editing || !value) {
    return (
      <div className="relative">
        <DirtyDot visible={editing && draft !== value} className="absolute top-2 right-2 z-10" />
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          {...markdownEditHandlers(setDraft)}
          onFocus={() => setEditing(true)}
          onBlur={() => { setEditing(false); if (draft !== value) onSave(draft); }}
          className={`${inputClass} font-mono resize-none h-[14rem] overflow-auto`}
          placeholder={t('issues:descriptionPlaceholder')}
          autoFocus={editing}
        />
      </div>
    );
  }

  return (
    <div
      onClick={() => setEditing(true)}
      className="markdown-body markdown-body--wide h-[14rem] overflow-auto cursor-text bg-surface-2 border border-default rounded-md px-3 py-2 hover:border-strong transition-colors"
    >
      <Markdown>{value}</Markdown>
    </div>
  );
}
