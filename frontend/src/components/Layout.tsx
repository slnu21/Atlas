import { useEffect, useState, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ChevronsUpDown,
  ChevronRight,
  Check,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  LayoutGrid,
  MoreHorizontal,
  Star,
  Plus,
} from 'lucide-react';
import { toast } from 'sonner';
import { useProjectStore } from '../store/useProjectStore';
import { projectsApi } from '../api/projects';
import { ProjectForm, type ProjectSaveData } from '../pages/projects/ProjectForm';
import { NotificationBell } from './notifications/NotificationBell';
import { loadSettings, patchSettings } from '../store/settings';
import { isHostBridgeAvailable, toggleWidget } from '../utils/hostBridge';
import { MenuIcon } from '../utils/iconRegistry';
import {
  listFavorites, toggleFavorite, removeFavorite, matchesFavorite, FAVORITES_EVENT, type FavoriteMenu,
} from '../utils/menuFavorites';
import { useRecentTracker } from '../hooks/useRecentTracker';
import { useGlobalShortcut } from '../hooks/useGlobalShortcut';
import { useActiveProjectId } from '../hooks/useActiveProjectId';

// path = iconRegistry 의 메뉴 슬롯키. 아이콘은 getMenuIcon(slot) 으로 조회(커스터마이즈 가능).
// key = nav 네임스페이스의 i18n 키. 라벨은 렌더 시점에 t('nav:'+key) 로 해석.
// 한 줄 통합 사이드바: 자주 쓰는 전역 메뉴 3개는 위, 나머지는 '더 보기'(접힘 기억)로.
const mainNavItems = [
  { path: '/', key: 'projects' },
  { path: '/todos', key: 'todos' },
  { path: '/monitoring', key: 'monitoring' },
];
const moreNavItems = [
  { path: '/retrospective', key: 'retrospective' },
  { path: '/activity', key: 'activity' },
  { path: '/resources', key: 'resources' },
  { path: '/wbs-templates', key: 'wbsTemplates' },
];
const MORE_KEY = 'atlas.nav.moreOpen';
function readMoreOpen(): boolean {
  try { return localStorage.getItem(MORE_KEY) === '1'; } catch { return false; }
}
function writeMoreOpen(v: boolean) {
  try { localStorage.setItem(MORE_KEY, v ? '1' : '0'); } catch { /* 저장 못 해도 동작엔 지장 없음 */ }
}

const projectNavItems = [
  { path: 'dashboard', key: 'dashboard' },
  { path: 'wbs', key: 'wbs' },
  { path: 'worklog', key: 'worklog' },
  { path: 'issues', key: 'issues' },
  { path: 'meetings', key: 'meetings' },
  { path: 'decisions', key: 'decisions' },
  { path: 'changelogs', key: 'changelogs' },
  { path: 'devinfo', key: 'devinfo' },
  { path: 'map', key: 'map' },
];

// 사이드바의 검색 트리거. 실제 검색 UI 는 CommandPalette (App 최상위 mount) — 이 버튼은
// Ctrl+K 단축키와 동일하게 팔레트를 연다. 클릭 시 keydown 이벤트를 직접 dispatch.
function SearchTrigger() {
  const { t } = useTranslation();
  const handleClick = () => {
    // useGlobalShortcut 가 keydown 으로 토글하므로 같은 이벤트를 합성해 보낸다.
    const ev = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true });
    window.dispatchEvent(ev);
  };
  return (
    <button
      type="button"
      onClick={handleClick}
      title={t('nav:searchTitle')}
      className="w-full h-7 flex items-center gap-2 px-2 rounded-md border border-default text-[13px] text-muted hover:text-secondary hover:bg-[var(--nav-hover)] transition-colors"
    >
      <Search size={14} />
      <span className="flex-1 text-left">{t('search')}</span>
      <kbd className="text-[10.5px] px-1.5 rounded border border-default text-muted">Ctrl K</kbd>
    </button>
  );
}

function ProjectSwitcher() {
  const { t } = useTranslation();
  const projects = useProjectStore((s) => s.projects);
  const selectedId = useProjectStore((s) => s.selectedProjectId);
  const selectProject = useProjectStore((s) => s.selectProject);
  const addProject = useProjectStore((s) => s.addProject);
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const current = projects.find((p) => p.id === selectedId);
  const subMatch = location.pathname.match(/^\/projects\/\d+\/(.+)$/);

  const handlePick = (id: number) => {
    selectProject(id);
    if (subMatch) navigate(`/projects/${id}/${subMatch[1]}`);
    else navigate(`/projects/${id}/dashboard`);
    setOpen(false);
  };

  // 드롭다운에서 바로 신규 프로젝트 등록 — ProjectList 의 생성 흐름 재사용(전체 폼 모달).
  const handleCreate = async (data: ProjectSaveData) => {
    try {
      const p = await projectsApi.create(data);
      addProject(p);
      setShowCreate(false);
      selectProject(p.id);
      navigate(`/projects/${p.id}/dashboard`);
      toast.success(p.name ? t('projects:toast.created', { name: p.name }) : t('projects:toast.createdNoName'));
    } catch { toast.error(t('projects:error.createFailed')); }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={t('currentProject')}
        className="w-full h-[34px] flex items-center gap-2 px-2 rounded-md hover:bg-[var(--nav-hover)] text-[13px] transition-colors"
      >
        {current ? (
          <span className="w-[18px] h-[18px] rounded-[5px] bg-accent text-on-accent text-[10.5px] font-bold grid place-items-center shrink-0" aria-hidden="true">
            {Array.from(current.name.trim())[0]?.toUpperCase() ?? '?'}
          </span>
        ) : (
          <span className="w-[18px] h-[18px] rounded-[5px] border border-dashed border-strong shrink-0" aria-hidden="true" />
        )}
        <span className={`flex-1 min-w-0 truncate text-left ${current ? 'text-primary font-semibold' : 'text-muted'}`}>
          {current?.name ?? t('selectProject')}
        </span>
        <ChevronsUpDown size={14} className="text-muted shrink-0" />
      </button>
      {open && (
        <ul className="absolute z-30 top-full left-0 right-0 mt-1 max-h-72 overflow-y-auto bg-surface border border-default rounded-md shadow-lg">
          {projects.length === 0 && <li className="px-3 py-2 text-sm text-muted">{t('noProjects')}</li>}
          {projects.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => handlePick(p.id)}
                className="w-full text-left px-3 py-2 text-sm flex items-center justify-between hover:bg-surface-2"
              >
                <span className={`min-w-0 truncate ${p.id === selectedId ? 'text-accent font-medium' : 'text-secondary'}`}>
                  {p.name}
                </span>
                {p.id === selectedId && <Check size={14} className="text-accent shrink-0" />}
              </button>
            </li>
          ))}
          {/* 신규 프로젝트 등록 — 목록 하단 고정 항목. */}
          <li className="border-t border-default sticky bottom-0 bg-surface">
            <button
              onClick={() => { setOpen(false); setShowCreate(true); }}
              className="w-full text-left px-3 py-2 text-sm flex items-center gap-2 text-accent hover:bg-surface-2"
            >
              <Plus size={14} className="shrink-0" />
              <span className="truncate">{t('projects:newBtn')}</span>
            </button>
          </li>
        </ul>
      )}
      {showCreate && (
        <ProjectForm
          onSave={handleCreate}
          onCancel={() => setShowCreate(false)}
        />
      )}
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { selectedProjectId, selectProject, projects } = useProjectStore();
  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const [collapsed, setCollapsed] = useState(() => loadSettings().sidebarCollapsed);
  useRecentTracker();

  // 메뉴 즐겨찾기 — localStorage(menuFavorites). 토글 시 atlas:favorites-updated 이벤트로 재read.
  const [favorites, setFavorites] = useState<FavoriteMenu[]>(() => listFavorites());
  useEffect(() => {
    const onChange = () => setFavorites(listFavorites());
    window.addEventListener(FAVORITES_EVENT, onChange);
    return () => window.removeEventListener(FAVORITES_EVENT, onChange);
  }, []);
  const favHrefs = new Set(favorites.map((f) => f.href));

  // 워드마크 텍스트 + 메뉴 아이콘 오버라이드 — 설정 저장 시(atlas:settings-changed) 즉시 반영.
  const [brand, setBrand] = useState(() => {
    const s = loadSettings();
    return { primary: s.brandPrimaryText, accent: s.brandAccentText, menuIcons: s.menuIcons };
  });
  useEffect(() => {
    const onChange = () => {
      const s = loadSettings();
      setBrand({ primary: s.brandPrimaryText, accent: s.brandAccentText, menuIcons: s.menuIcons });
    };
    window.addEventListener('atlas:settings-changed', onChange);
    return () => window.removeEventListener('atlas:settings-changed', onChange);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      patchSettings({ sidebarCollapsed: next });
      return next;
    });
  };
  useGlobalShortcut('mod+b', toggleCollapsed);

  // G+X 시퀀스 — 페이지 이동. projectId 가 필요한 페이지는 URL → store → lastProjectId 순으로 fallback
  // (useActiveProjectId — 명령 팔레트와 공유). pid 없으면 silent 무시 (네비게이션 단축키가 toast 띄우면 거슬림).
  const resolveProjectId = useActiveProjectId();
  useGlobalShortcut('g d', () => { const pid = resolveProjectId(); if (pid) navigate(`/projects/${pid}/dashboard`); });
  useGlobalShortcut('g i', () => { const pid = resolveProjectId(); if (pid) navigate(`/projects/${pid}/issues`); });
  useGlobalShortcut('g w', () => { const pid = resolveProjectId(); if (pid) navigate(`/projects/${pid}/wbs`); });
  useGlobalShortcut('g m', () => { const pid = resolveProjectId(); if (pid) navigate(`/projects/${pid}/meetings`); });
  useGlobalShortcut('g c', () => { const pid = resolveProjectId(); if (pid) navigate(`/projects/${pid}/changelogs`); });
  useGlobalShortcut('g v', () => { const pid = resolveProjectId(); if (pid) navigate(`/projects/${pid}/devinfo`); });
  useGlobalShortcut('g r', () => navigate('/resources'));
  useGlobalShortcut('g s', () => navigate('/settings'));

  useEffect(() => {
    if (selectedProjectId !== null) return;
    if (projects.length === 0) return;
    const settings = loadSettings();
    if (!settings.autoSelectLastProject) return;
    const last = settings.lastProjectId;
    if (last && projects.some((p) => p.id === last)) {
      selectProject(last);
    }
  }, [projects, selectedProjectId, selectProject]);

  useEffect(() => {
    if (selectedProjectId !== null) {
      patchSettings({ lastProjectId: selectedProjectId });
    }
  }, [selectedProjectId]);

  // '더 보기'(회고·활동·리소스·템플릿) 펼침 — 사용자가 연 상태를 기억. 지금 그 화면에 있으면 자동으로 펼친다.
  const moreActive = moreNavItems.some(({ path }) => location.pathname === path);
  const [moreOpen, setMoreOpen] = useState<boolean>(() => readMoreOpen());
  const showMore = moreOpen || moreActive;
  const toggleMore = () => setMoreOpen((v) => { writeMoreOpen(!v); return !v; });

  // 메뉴 행 우측의 별 토글 — 즐겨찾기면 항상 채운 별, 아니면 hover/focus 시 노출. 행 navigate 와 분리(stopPropagation).
  const favToggle = (fav: FavoriteMenu) => {
    const faved = favHrefs.has(fav.href);
    return (
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(fav); }}
        title={t(faved ? 'nav:favoriteRemove' : 'nav:favoriteAdd')}
        aria-label={t(faved ? 'nav:favoriteRemove' : 'nav:favoriteAdd')}
        aria-pressed={faved}
        className={`absolute right-1 top-1/2 -translate-y-1/2 p-1 transition-opacity ${
          faved ? 'opacity-100 text-on-warning' : 'opacity-0 group-hover:opacity-100 focus:opacity-100 text-muted hover:text-on-warning'
        }`}
      >
        <Star size={12} className={faved ? 'fill-current' : ''} />
      </button>
    );
  };

  // 메뉴 한 줄 — 펼침은 아이콘+이름(+즐겨찾기 별), 접힘은 아이콘만(이름은 툴팁).
  const navLink = (to: string, slot: string, label: string, iconOnly: boolean, fav?: FavoriteMenu, active = location.pathname === to) => {
    if (iconOnly) {
      return (
        <Link key={to} to={to} className="nav-item icon-only" aria-current={active ? 'page' : undefined} title={label} aria-label={label}>
          <MenuIcon slot={slot} overrides={brand.menuIcons} size={16} />
        </Link>
      );
    }
    return (
      <div key={to} className="group relative">
        <Link to={to} className="nav-item pr-7" aria-current={active ? 'page' : undefined}>
          <MenuIcon slot={slot} overrides={brand.menuIcons} size={16} />
          <span className="truncate">{label}</span>
        </Link>
        {fav && favToggle(fav)}
      </div>
    );
  };

  // 즐겨찾기 — 펼침 상태에서만. 전역·프로젝트·탭 즐겨찾기 혼합, href 로 활성 판정.
  const renderFavorites = () => {
    if (favorites.length === 0) return null;
    return (
      <div className="pb-1">
        <p className="nav-group-label">{t('nav:group.favorites')}</p>
        {favorites.map((fav) => {
          const active = matchesFavorite(fav.href, location.pathname, location.search);
          const base = fav.labelKey ? t(fav.labelKey) : (fav.label ?? fav.href);
          const display = fav.projectName ? `${fav.projectName} › ${base}` : base;
          return (
            <div key={fav.href} className="group relative">
              <Link to={fav.href} className="nav-item pr-7" aria-current={active ? 'page' : undefined} title={display}>
                <MenuIcon slot={fav.iconSlot} overrides={brand.menuIcons} size={16} />
                <span className="truncate">{display}</span>
              </Link>
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeFavorite(fav.href); }}
                title={t('nav:favoriteRemove')}
                aria-label={t('nav:favoriteRemove')}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-on-warning hover:opacity-70 transition-opacity"
              >
                <Star size={12} className="fill-current" />
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  const renderGlobal = (items: typeof mainNavItems, iconOnly: boolean) =>
    items.map(({ path, key }) => navLink(path, path, t('nav:' + key), iconOnly, { href: path, iconSlot: path, labelKey: 'nav:' + key }));

  const renderProjectMenu = (iconOnly: boolean) =>
    projectNavItems.map(({ path, key }) => {
      const fullPath = `/projects/${selectedProjectId}/${path}`;
      return navLink(fullPath, path, t('nav:' + key), iconOnly,
        { href: fullPath, iconSlot: path, labelKey: 'nav:' + key, projectName: selectedProject?.name });
    });

  const renderBottom = (iconOnly: boolean) => {
    const bridge = isHostBridgeAvailable();
    const settingsActive = location.pathname === '/settings';
    return (
      <>
        <button
          type="button"
          onClick={() => toggleWidget()}
          disabled={!bridge}
          title={bridge ? t('nav:widgetToggleTitle') : t('nav:widgetDesktopOnly')}
          aria-label={t('nav:widgetToggle')}
          className={`nav-item ${iconOnly ? 'icon-only' : ''} disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          <LayoutGrid size={16} />
          {!iconOnly && t('nav:widget')}
        </button>
        <Link
          to="/settings"
          className={`nav-item ${iconOnly ? 'icon-only' : ''}`}
          aria-current={settingsActive ? 'page' : undefined}
          title={iconOnly ? t('nav:settings') : undefined}
          aria-label={iconOnly ? t('nav:settings') : undefined}
        >
          <MenuIcon slot="settings" overrides={brand.menuIcons} size={16} />
          {!iconOnly && t('nav:settings')}
        </Link>
      </>
    );
  };

  const collapseBtn = (
    <button
      type="button"
      onClick={toggleCollapsed}
      title={`${t(collapsed ? 'nav:sidebarExpand' : 'nav:sidebarCollapse')} (Ctrl+B)`}
      aria-label={t(collapsed ? 'nav:sidebarExpand' : 'nav:sidebarCollapse')}
      className="side-icon-btn"
    >
      {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
    </button>
  );
  const openPalette = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));

  // ---- 접힘(Ctrl+B): 아이콘 한 줄 — 위 전역, 아래 현재 프로젝트 메뉴, 그 아래 더 보기 ----
  const collapsedSidebar = (
    <aside className="w-[52px] shrink-0 h-screen bg-sidebar sidebar-edge border-r border-default flex flex-col items-center">
      <div className="h-12 flex items-center justify-center shrink-0">
        <h1 className="text-lg leading-none tracking-tight">
          <span className="logo-primary">{brand.primary.slice(0, 1) || 'A'}</span>
          <span className="logo-accent">{brand.accent.slice(0, 1) || 't'}</span>
        </h1>
      </div>
      <div className="flex flex-col items-center gap-0.5 pb-1">
        <NotificationBell className="nav-item icon-only" />
        <button type="button" onClick={openPalette} title={t('nav:searchTitle')} aria-label={t('search')} className="nav-item icon-only">
          <Search size={16} />
        </button>
        {collapseBtn}
      </div>
      <nav className="flex-1 min-h-0 w-full overflow-y-auto flex flex-col items-center gap-0.5 py-1">
        {renderGlobal(mainNavItems, true)}
        {selectedProject && (
          <>
            <div className="side-sep" />
            {renderProjectMenu(true)}
          </>
        )}
        <div className="side-sep" />
        {renderGlobal(moreNavItems, true)}
      </nav>
      <div className="w-full border-t border-default py-2 flex flex-col items-center gap-0.5">
        {renderBottom(true)}
      </div>
    </aside>
  );

  // ---- 펼침: 한 줄 통합 사이드바 ----
  const expandedSidebar = (
    <aside className="w-60 shrink-0 h-screen bg-sidebar sidebar-edge border-r border-default flex flex-col">
      <div className="h-12 shrink-0 flex items-center justify-between gap-2 pl-4 pr-2">
        <h1 className="text-lg leading-none tracking-tight truncate">
          <span className="logo-primary">{brand.primary}</span><span className="logo-accent">{brand.accent}</span>
        </h1>
        <div className="flex items-center gap-0.5 shrink-0">
          <NotificationBell className="side-icon-btn" />
          {collapseBtn}
        </div>
      </div>
      <div className="px-2 pb-2">
        <SearchTrigger />
      </div>
      <nav className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
        {renderFavorites()}
        {renderGlobal(mainNavItems, false)}
        <div className="pt-3 pb-1">
          <ProjectSwitcher />
        </div>
        {selectedProject && renderProjectMenu(false)}
        <div className="pt-2">
          <button type="button" onClick={toggleMore} aria-expanded={showMore} title={t('nav:moreHint')} className="nav-item !text-muted hover:!text-primary">
            <MoreHorizontal size={16} />
            <span className="truncate">{t('nav:more')}</span>
            <ChevronRight size={12} className={`ml-auto shrink-0 transition-transform ${showMore ? 'rotate-90' : ''}`} />
          </button>
          {showMore && renderGlobal(moreNavItems, false)}
        </div>
      </nav>
      <div className="border-t border-default p-2 space-y-0.5">
        {renderBottom(false)}
      </div>
    </aside>
  );

  return (
    <div className="flex h-screen bg-base text-primary">
      {collapsed ? collapsedSidebar : expandedSidebar}
      <main className="flex-1 overflow-auto">{children}</main>
    </div>
  );
}
