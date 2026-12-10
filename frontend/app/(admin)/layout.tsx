'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import { usePlugins } from '../../context/PluginContext';
import { useBrand } from '../../context/BrandContext';
import { PluginInitializer } from '@/components/PluginInitializer';
import { canContent, canView, moduleForPath } from '@/lib/access';
import api from '@/lib/axios';
import { SITE_LAYOUT_OPEN_KEY } from '@/components/SingleEntrySetting';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/ThemeToggle';
import { AdminLanguageSwitcher } from '@/components/AdminLanguageSwitcher';
import { UserMenu } from '@/components/UserMenu';
import { OnlineUsers } from '@/components/OnlineUsers';
import { useTranslations } from 'use-intl';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Button, buttonVariants } from '@/components/ui/button';
import { SaveShortcut } from '@/components/SaveShortcut';
import {
  LayoutDashboard,
  Layers,
  FileText,
  Image,
  Key,
  ClipboardList,
  Users,
  ScrollText,
  Zap,
  Puzzle,
  Code2,
  Loader2,
  Palette,
  Menu,
  X, ListChecks, Languages, Package, Mail, Signpost, Blocks, UserCog, ListOrdered, ArrowLeftRight, SearchCheck, Cookie,
  BookOpen, ChevronRight, PanelsTopLeft } from 'lucide-react';
import { GlobalSearch } from '@/components/GlobalSearch';

interface NavLink { href: string; label: string; icon: React.ComponentType<{ className?: string }> }
interface NavGroup { key: string; label: string | null; items: NavLink[]; externalLinks?: NavLink[]; collapsible?: boolean }

/**
 * The sidebar, grouped by what people do: everyday editing first, set-up and developer tools
 * lower (Developer starts folded). Labels are keys into messages/<locale>/nav.json (groups.* and
 * items.*). Items show when the role can view their module (lib/access.ts moduleForPath); a group
 * with no visible items is hidden. Site layout is filled from the single-entry content types.
 */
const ALL_NAV_GROUPS: Array<{
  key: string;
  /** null: no heading (the Dashboard on its own at the top) */
  labelKey: string | null;
  collapsible?: boolean;
  items: Array<{ href: string; labelKey: string; icon: NavLink['icon'] }>;
  externalLinks?: Array<{ href: string; labelKey: string; icon: NavLink['icon'] }>;
}> = [
  {
    key: 'home',
    labelKey: null,
    items: [{ href: '/', labelKey: 'dashboard', icon: LayoutDashboard }],
  },
  {
    key: 'content',
    labelKey: 'content',
    items: [
      { href: '/pages',    labelKey: 'entries',  icon: FileText },
      { href: '/media',    labelKey: 'media',    icon: Image },
      { href: '/forms',    labelKey: 'forms',    icon: ClipboardList },
      { href: '/releases', labelKey: 'releases', icon: Package },
    ],
  },
  // Site layout (the single-entry types) goes here; see siteLayoutGroup below.
  {
    key: 'website',
    labelKey: 'website',
    items: [
      { href: '/seo',       labelKey: 'seo',       icon: SearchCheck },
      { href: '/redirects', labelKey: 'redirects', icon: Signpost },
      { href: '/consent',   labelKey: 'consent',   icon: Cookie },
      { href: '/languages', labelKey: 'languages', icon: Languages },
    ],
  },
  {
    key: 'team',
    labelKey: 'team',
    items: [
      { href: '/users',       labelKey: 'users', icon: Users },
      { href: '/users/roles', labelKey: 'roles', icon: UserCog },
    ],
  },
  {
    key: 'setup',
    labelKey: 'setup',
    items: [
      { href: '/content-types', labelKey: 'contentTypes', icon: Layers },
      { href: '/components',    labelKey: 'components',   icon: Blocks },
      { href: '/choice-lists',  labelKey: 'choiceLists',  icon: ListOrdered },
    ],
  },
  {
    key: 'settings',
    labelKey: 'settings',
    items: [
      { href: '/brand',           labelKey: 'brand',          icon: Palette },
      { href: '/server-settings', labelKey: 'serverSettings', icon: Mail },
      { href: '/site-transfer',   labelKey: 'siteTransfer',   icon: ArrowLeftRight },
    ],
  },
  {
    key: 'developer',
    labelKey: 'developer',
    collapsible: true,
    items: [
      { href: '/plugins',   labelKey: 'plugins',      icon: Puzzle },
      { href: '/api-keys',  labelKey: 'apiKeys',      icon: Key },
      { href: '/webhooks',  labelKey: 'webhooks',     icon: Zap },
      { href: '/jobs',      labelKey: 'jobs',         icon: ListChecks },
      { href: '/audit-log', labelKey: 'auditLog',     icon: ScrollText },
      { href: '/docs',      labelKey: 'apiReference', icon: BookOpen },
    ],
    externalLinks: [
      { href: '/graphql', labelKey: 'graphql', icon: Code2 },
    ],
  },
];

/** The Site layout item (Header, Footer) whose page is open in the editor, if any. */
function siteLayoutHref(pathname: string): string | undefined {
  try {
    const open = JSON.parse(sessionStorage.getItem(SITE_LAYOUT_OPEN_KEY) ?? 'null');
    return open?.path === pathname ? open.href : undefined;
  } catch { return undefined; }
}

/** Sidebar groups someone opened or folded, kept in the browser. */
const NAV_FOLD_KEY = 'np_nav_open_groups';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  // All hooks must run unconditionally and in the same order on every render —
  // keep them above the early returns below. (Previously useRouter/usePathname/
  // useState/useEffect sat after the `loading`/`!user` guards, so they were
  // skipped on the loading render and ran on the next one, producing React's
  // "change in the order of Hooks" error.)
  const { user, loading, logout } = useAuth();
  const { navItems: pluginNavItems } = usePlugins();
  const { brand } = useBrand();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const t = useTranslations('nav');
  // Single-entry types (Header, Footer): Site layout in the sidebar
  const [singleTypes, setSingleTypes] = useState<Array<{ name: string; displayName?: string | null }>>([]);
  // Foldable groups someone opened (Developer starts folded)
  const [openGroups, setOpenGroups] = useState<string[]>([]);

  // Read after mount (sessionStorage), so the server render and the first browser render agree
  const [siteLayoutActive, setSiteLayoutActive] = useState<string | undefined>();
  useEffect(() => { setSiteLayoutActive(siteLayoutHref(pathname)); }, [pathname]);

  useEffect(() => {
    try { setOpenGroups(JSON.parse(localStorage.getItem(NAV_FOLD_KEY) ?? '[]')); } catch { /* storage blocked */ }
  }, []);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = () => api.get('/content-types')
      .then((res) => { if (alive) setSingleTypes((res.data ?? []).filter((ct: { singleEntry?: boolean }) => ct.singleEntry)); })
      .catch(() => { /* the sidebar works without Site layout */ });
    load();
    window.addEventListener('np:content-types-changed', load);
    return () => { alive = false; window.removeEventListener('np:content-types-changed', load); };
  }, [user]);

  // Close mobile drawer automatically when route changes
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  // Block the admin UI from rendering until auth is confirmed.
  // This prevents two bad scenarios:
  //   1. Stale np_token (passes middleware but fails /auth/me) briefly flashes the dashboard.
  //   2. Silent refresh in flight — admin content appears before we know if the user is logged in.
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Auth resolved but no user — stale token that failed server validation.
  // Interceptor already fired window.location but render one null frame to be safe.
  if (!user) return null;

  const visible = (href: string) => {
    const module = moduleForPath(href);
    return !module || canView(user, module);
  };
  const builtGroups: NavGroup[] = ALL_NAV_GROUPS.map((g) => ({
    key: g.key,
    label: g.labelKey ? t(`groups.${g.labelKey}`) : null,
    collapsible: g.collapsible,
    items: g.items.filter((i) => visible(i.href)).map((i) => ({ ...i, label: t(`items.${i.labelKey}`) })),
    externalLinks: g.externalLinks?.map((i) => ({ ...i, label: t(`items.${i.labelKey}`) })),
  }));
  // Site layout: each single-entry type the role may read opens its one page
  const siteLayoutGroup: NavGroup = {
    key: 'site-layout',
    label: t('groups.siteLayout'),
    items: visible('/pages')
      ? singleTypes
        .filter((ct) => canContent(user, 'read', ct.name))
        .map((ct) => ({ href: `/site-layout/${ct.name}`, label: ct.displayName?.trim() || ct.name, icon: PanelsTopLeft }))
      : [],
  };
  const contentAt = builtGroups.findIndex((g) => g.key === 'content');
  const baseGroups: NavGroup[] = [...builtGroups.slice(0, contentAt + 1), siteLayoutGroup, ...builtGroups.slice(contentAt + 1)]
    .filter((g) => g.items.length > 0);

  // Merge plugin-contributed nav items into a 'Plugins' group
  const pluginItems = pluginNavItems.filter((item) =>
    item.adminOnly ? user.role === 'admin' : !item.module || canView(user, item.module));
  const allNavGroups: NavGroup[] = pluginItems.length > 0
    ? [
        ...baseGroups,
        {
          key: 'plugins',
          label: t('groups.plugins'),
          items: pluginItems.map((item) => ({ ...item, icon: item.icon ?? Puzzle })),
        },
      ]
    : baseGroups;

  const handleLogout = () => {
    logout();
    router.push('/login');
  };

  const allNavItems = allNavGroups.flatMap((g) => g.items);
  // The page's name in the top bar; also names the page someone else is on (Online now)
  const titleFor = (fullPath: string | null) => {
    const path = (fullPath ?? '/').split('?')[0];
    return allNavItems
      .slice()
      .sort((a, b) => b.href.length - a.href.length)
      .find((item) => path === item.href || path.startsWith(item.href + '/'))
      ?.label ?? (path === '/profile' ? t('profile') : t('items.dashboard'));
  };
  const pageTitle = titleFor(pathname);
  // The section the page is in: a page's editor (/pages/23/edit) keeps Pages lit. The longest
  // match wins, so /users/roles lights Roles rather than Users; the dashboard only on itself.
  const activeHref = siteLayoutActive ?? allNavItems
    .map((item) => item.href)
    .filter((href) => pathname === href || (href !== '/' && pathname.startsWith(href + '/')))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <div className="flex min-h-screen bg-background relative">
      {/* ── Mobile Backdrop Overlay ── */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden animate-in fade-in duration-200"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ── Sidebar (Fixed on Desktop, Slide-over Drawer on Mobile) ── */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar border-r border-sidebar-border transition-transform duration-300 ease-in-out md:translate-x-0 md:z-20',
          mobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
        )}
      >
        {/* Brand — logo (if set) + name + Mobile Close Button */}
        <div className="flex items-center justify-between px-4 h-14 border-b border-sidebar-border shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {brand.brandLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.brandLogoUrl} alt={brand.brandName} className="h-6 w-6 rounded object-contain shrink-0" />
            ) : (
              <span className="h-6 w-6 rounded shrink-0" style={{ backgroundColor: 'var(--brand)' }} />
            )}
            <span className="font-semibold text-sm text-sidebar-foreground truncate">{brand.brandName}</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden h-8 w-8 text-sidebar-foreground/70 hover:text-sidebar-foreground"
            aria-label={t('closeMenu')}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Nav groups */}
        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
          <PluginInitializer />
          {allNavGroups.map((group) => {
            // A folded group opens by itself while one of its pages is open
            const holdsActive = group.items.some((i) => i.href === activeHref);
            const open = !group.collapsible || holdsActive || openGroups.includes(group.key);
            const toggle = () => {
              const next = openGroups.includes(group.key) ? openGroups.filter((k) => k !== group.key) : [...openGroups, group.key];
              setOpenGroups(next);
              try { localStorage.setItem(NAV_FOLD_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
            };
            return (
            <div key={group.key}>
              {group.label && (group.collapsible ? (
                <button
                  type="button"
                  onClick={toggle}
                  disabled={holdsActive}
                  aria-expanded={open}
                  data-testid={`nav-group-${group.key}`}
                  className="flex w-full items-center gap-1 px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground hover:text-sidebar-foreground disabled:cursor-default disabled:hover:text-muted-foreground"
                >
                  <ChevronRight className={cn('h-3 w-3 transition-transform', open && 'rotate-90')} />
                  {group.label}
                </button>
              ) : (
                <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  {group.label}
                </p>
              ))}
              {open && (
              <div className="space-y-0.5">
                {group.items.map(({ href, label, icon: Icon }) => {
                  const isActive = href === activeHref;
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setMobileMenuOpen(false)}
                      style={isActive ? { backgroundColor: 'var(--brand)' } : undefined}
                      className={cn(
                        isActive
                          ? buttonVariants({ variant: 'default', size: 'sm' }) +
                            ' w-full justify-start text-white hover:opacity-90'
                          : 'flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-sidebar-foreground/70 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent transition-colors',
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {label}
                    </Link>
                  );
                })}
                {group.externalLinks?.map(({ href, label, icon: Icon }) => (
                  <a
                    key={href}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-sidebar-foreground/50 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent transition-colors"
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {label}
                    <span className="ml-auto text-[9px] opacity-50">↗</span>
                  </a>
                ))}
              </div>
              )}
            </div>
            );
          })}
        </nav>
      </aside>

      {/* ── Main content (Full width on mobile, offset on desktop) ── */}
      <SaveShortcut />
      <main className="admin-main bg-background flex-1 md:ml-64 flex flex-col min-h-screen w-full min-w-0">
        {/* Top bar with Mobile Hamburger Button */}
        <div className="sticky top-0 z-30 h-14 bg-background/80 backdrop-blur-sm border-b border-border flex items-center justify-between px-4 md:px-6">
          <div className="flex flex-1 items-center gap-2.5 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden h-8 w-8 -ml-1 text-foreground"
              aria-label={t('openMenu')}
            >
              <Menu className="h-5 w-5" />
            </Button>
            {/* Each page shows its own heading, so the top bar holds the search instead of the title. */}
            <div className="flex min-w-0 flex-1 md:pr-4">
              <GlobalSearch pages={allNavItems.filter((i) => i.href !== '/graphql')} />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <OnlineUsers pageLabel={titleFor} />
            <AdminLanguageSwitcher className="w-auto" />
            <ThemeToggle />
            <UserMenu onSignOut={handleLogout} />
          </div>
        </div>
        {/* overflow-x-clip, not -auto: any other overflow makes this a scroll box, and side panes (position: sticky) would stick to it instead of the window. */}
        <div className="flex-1 bg-muted/20 p-3 sm:p-4 md:p-6 min-w-0 overflow-x-clip">
          <ErrorBoundary label={pageTitle}>
            {children}
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
