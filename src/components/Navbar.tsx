import React, { memo, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Clock,
  Crown,
  Megaphone,
  MessageSquare,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import type { MenuLinkConfig, NotificationRecord } from '../shared/types';
import { api, useAuth } from '../lib/client';
import { getMenuIcon, isMenuLinkVisibleForUser } from '../lib/menuIcons';
import { useSiteConfig } from '../lib/siteConfig';
import { BrandLogo } from './BrandLogo';
import { useWebPush } from '../hooks/useWebPush';
import { UserAvatar } from './UserAvatar';
import { PWAInstallButton } from './PWAInstallButton';

const FALLBACK_NAV_ITEMS: MenuLinkConfig[] = [
  { id: 'nav_accueil', label: 'Accueil', path: '/', icon: 'home', exact: true, enabled: true, desktop: false, mobile: true, footer: false, order: 10, authRule: 'all' },
  { id: 'nav_favoris', label: 'Ma liste', path: '/favoris', icon: 'heart', exact: false, enabled: true, desktop: true, mobile: true, footer: false, order: 20, authRule: 'member' },
  { id: 'nav_catalogue', label: 'Catalogue', path: '/catalogue', icon: 'layout-grid', exact: false, enabled: true, desktop: true, mobile: true, footer: true, order: 30, authRule: 'all' },
  { id: 'nav_pinoy', label: 'Pinoy', path: '/pinoy', icon: 'film', exact: false, enabled: true, desktop: true, mobile: true, footer: true, order: 40, authRule: 'all' },
  { id: 'nav_tv', label: 'TV', path: '/tv', icon: 'tv', exact: false, enabled: true, desktop: true, mobile: true, footer: true, order: 45, authRule: 'all' },
  { id: 'nav_suggestion', label: 'Suggestion', path: '/suggestion', icon: 'sparkles', exact: false, enabled: true, desktop: true, mobile: true, footer: true, order: 50, authRule: 'all' },
  { id: 'nav_abonnement', label: 'Devenir Pro', path: '/abonnement', icon: 'crown', exact: false, enabled: true, desktop: true, mobile: false, footer: true, order: 70, authRule: 'pro_offers' },
  { id: 'nav_admin', label: 'Admin', path: '/admin', icon: 'shield', exact: false, enabled: true, desktop: true, mobile: false, footer: false, order: 90, authRule: 'admin' },
  { id: 'nav_compte', label: 'Mon compte', path: '/profil', icon: 'user', exact: false, enabled: true, desktop: false, mobile: true, footer: true, order: 100, authRule: 'all', isAccount: true },
];

const MOBILE_DOCK_GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
  7: 'grid-cols-7',
  8: 'grid-cols-8',
};

function renderNotificationIcon(kind: NotificationRecord['kind']) {
  switch (kind) {
    case 'friend_request':
      return <UserPlus className="size-4 text-primary" />;
    case 'friend_accepted':
      return <UserCheck className="size-4 text-emerald-400" />;
    case 'pro_activated':
      return <Crown className="size-4 fill-amber-400 text-amber-400" />;
    case 'pro_expiring_soon':
      return <Clock className="size-4 text-amber-400" />;
    case 'pro_expired':
      return <AlertTriangle className="size-4 text-rose-400" />;
    case 'admin_announcement':
      return <Megaphone className="size-4 text-primary" />;
    default:
      return <MessageSquare className="size-4 text-primary" />;
  }
}

const GUEST_READ_STORAGE_KEY = 'tapenaka_guest_notif_read_v1';
const GUEST_CLEARED_STORAGE_KEY = 'tapenaka_guest_notif_cleared_v1';

function readIdList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function writeIdList(key: string, ids: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(ids.slice(-100)));
  } catch {
    // Ignore storage quota errors
  }
}

const TopLoadingBar = memo(function TopLoadingBar() {
  const isFetching = useIsFetching();
  if (isFetching <= 0) return null;
  return (
    <div
      role="progressbar"
      aria-label="Chargement des données"
      className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 overflow-hidden"
    >
      <div className="progress-bar h-full bg-primary" />
    </div>
  );
});

export function Navbar() {
  const { user, isMember, isAdmin, isPro } = useAuth();
  const { siteName } = useSiteConfig();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const webPush = useWebPush();

  const [notifOpen, setNotifOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const [guestReadIds, setGuestReadIds] = useState<string[]>(() =>
    readIdList(GUEST_READ_STORAGE_KEY)
  );
  const [guestClearedIds, setGuestClearedIds] = useState<string[]>(() =>
    readIdList(GUEST_CLEARED_STORAGE_KEY)
  );

  const isOverlayRoute =
    location.pathname === '/' ||
    /^\/(film|serie|anime|pinoy)\/[^/]+$/.test(location.pathname) ||
    /^\/c\/[^/]+\/[^/]+$/.test(location.pathname);
  const isTransparent = isOverlayRoute && !scrolled;

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [location.pathname]);

  const billingPlansQuery = useQuery({
    queryKey: ['billing-plans'],
    queryFn: () => api.billingPlans(),
    staleTime: 30_000,
  });

  const navQuery = useQuery({
    queryKey: ['site-navigation'],
    queryFn: () => api.siteNavigation(),
    staleTime: 30_000,
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications', user?.id ?? 'guest'],
    queryFn: () => api.notifications(),
    refetchInterval: 60_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(id),
    onSuccess: (res) => {
      queryClient.setQueryData(['notifications', user?.id ?? 'guest'], res);
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => api.markAllNotificationsRead(),
    onSuccess: (res) => {
      queryClient.setQueryData(['notifications', user?.id ?? 'guest'], res);
    },
  });

  const deleteNotifMutation = useMutation({
    mutationFn: (id: string) => api.deleteNotification(id),
    onSuccess: (res) => {
      queryClient.setQueryData(['notifications', user?.id ?? 'guest'], res);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Impossible de supprimer la notification.');
    },
  });

  const clearNotifMutation = useMutation({
    mutationFn: () => api.clearNotifications(false),
    onSuccess: (res) => {
      queryClient.setQueryData(['notifications', user?.id ?? 'guest'], res);
    },
  });

  useEffect(() => {
    setNotifOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen]);

  const hasActiveProPlan = (billingPlansQuery.data?.plans ?? []).some(
    (p) => p.tier === 'pro' && p.active
  );
  const showProMenu =
    Boolean(billingPlansQuery.data?.config?.proOffersMenuVisible) && hasActiveProPlan;

  const rawNotifications = notificationsQuery.data?.notifications ?? [];
  const notifications = isMember
    ? rawNotifications
    : rawNotifications
        .filter((n) => !guestClearedIds.includes(n.id))
        .map((n) => ({ ...n, read: guestReadIds.includes(n.id) }));
  const unreadCount = isMember
    ? (notificationsQuery.data?.unreadCount ?? 0)
    : notifications.filter((n) => !n.read).length;

  const markGuestRead = (id: string) => {
    setGuestReadIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      writeIdList(GUEST_READ_STORAGE_KEY, next);
      return next;
    });
  };

  const markAllGuestRead = () => {
    const allIds = notifications.map((n) => n.id);
    setGuestReadIds((prev) => {
      const next = [...new Set([...prev, ...allIds])];
      writeIdList(GUEST_READ_STORAGE_KEY, next);
      return next;
    });
  };

  const deleteGuestNotif = (id: string) => {
    setGuestClearedIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      writeIdList(GUEST_CLEARED_STORAGE_KEY, next);
      return next;
    });
  };

  const clearAllGuest = () => {
    const allIds = notifications.map((n) => n.id);
    setGuestClearedIds((prev) => {
      const next = [...new Set([...prev, ...allIds])];
      writeIdList(GUEST_CLEARED_STORAGE_KEY, next);
      return next;
    });
  };

  const allNavItems = [...(navQuery.data?.items ?? FALLBACK_NAV_ITEMS)].sort(
    (a, b) => a.order - b.order
  );

  const visibilityOpts = { isMember, isPro, isAdmin, showProMenu };

  const desktopNavItems = allNavItems
    .filter((item) => item.desktop && isMenuLinkVisibleForUser(item, visibilityOpts))
    .map((item) => ({
      id: item.id,
      to: item.isAccount ? (isMember ? '/profil' : '/auth') : item.path,
      label: item.label,
      exact: item.exact,
    }));

  const mobileDockItems = allNavItems
    .filter((item) => item.mobile && isMenuLinkVisibleForUser(item, visibilityOpts))
    .slice(0, 8)
    .map((item) => ({
      id: item.id,
      to: item.isAccount ? (isMember ? '/profil' : '/auth') : item.path,
      label: item.label,
      icon: getMenuIcon(item.icon),
      exact: item.exact,
      isAccount: Boolean(item.isAccount),
    }));

  const mobileGridClass =
    MOBILE_DOCK_GRID_COLS[Math.max(1, Math.min(8, mobileDockItems.length))] ?? 'grid-cols-6';

  const headerClassName = isOverlayRoute
    ? `fixed top-0 inset-x-0 z-40 transition-colors duration-200 ${
        isTransparent
          ? 'border-b border-transparent bg-transparent'
          : 'border-b border-border bg-background/95 backdrop-blur-md shadow-sm'
      }`
    : 'sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur transition-colors duration-200';

  const iconButtonClassName = isTransparent
    ? 'relative inline-flex size-10 items-center justify-center rounded-full border border-white/25 bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-black/60 hover:text-primary'
    : 'relative inline-flex size-10 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-accent hover:text-primary';

  return (
    <>
      <header className={headerClassName}>
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-4 py-3 sm:px-6">
          {/* Zone 1: Brand wordmark / logo (links to Accueil "/") */}
          <Link
            to="/"
            className={`inline-flex items-center font-display text-xl font-bold tracking-tight whitespace-nowrap shrink-0 sm:text-2xl ${
              isTransparent ? 'text-white drop-shadow-xs' : 'text-foreground'
            }`}
          >
            <BrandLogo />
          </Link>

          {/* Zone 2: Desktop Navigation Links */}
          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {desktopNavItems.map((item) => {
              const isExternal = /^https?:\/\//i.test(item.to);
              if (isExternal) {
                return (
                  <a
                    key={item.id}
                    href={item.to}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 border-transparent ${
                      isTransparent
                        ? 'text-white/85 hover:text-white hover:border-white/40'
                        : 'text-muted-foreground hover:text-foreground hover:border-border'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              }
              const isItemActive = item.exact
                ? location.pathname === item.to
                : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
              return (
                <NavLink
                  key={item.id}
                  to={item.to}
                  end={item.exact}
                  className={() =>
                    `whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                      isItemActive
                        ? isTransparent
                          ? 'border-primary text-white font-semibold'
                          : 'border-primary text-foreground font-semibold'
                        : isTransparent
                          ? 'border-transparent text-white/85 hover:text-white hover:border-white/40'
                          : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          {/* Zone 3: Right Icons — PWA Install, Notifications (members & guests), Loupe (Catalogue) & User Icon */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact overMedia={isTransparent} />
            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                aria-label="Notifications"
                aria-expanded={notifOpen}
                title="Notifications"
                onClick={() => setNotifOpen((prev) => !prev)}
                className={iconButtonClassName}
              >
                <Bell className="size-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 grid min-w-5 h-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground tabular-nums">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Centre de notifications"
                  className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl sm:absolute sm:inset-auto sm:right-0 sm:top-12 sm:w-96"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-foreground">
                        Notifications
                      </h2>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {unreadCount > 0
                          ? `${unreadCount} non lue${unreadCount > 1 ? 's' : ''}`
                          : 'Toutes lues'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isMember) markAllReadMutation.mutate();
                            else markAllGuestRead();
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-primary hover:bg-accent whitespace-nowrap"
                        >
                          <CheckCheck className="size-3.5" />
                          <span>Tout lire</span>
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          aria-label="Effacer les notifications"
                          onClick={() => {
                            if (isMember) clearNotifMutation.mutate();
                            else clearAllGuest();
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-destructive whitespace-nowrap"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Effacer</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {webPush.supported && (
                    <div className="flex items-center justify-between gap-2 border-b border-border bg-background/60 px-4 py-2 text-[11px]">
                      {webPush.isSubscribed ? (
                        <>
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
                            <BellRing className="size-3.5 shrink-0" />
                            <span>Notifications Push PWA actives</span>
                          </span>
                          <button
                            type="button"
                            disabled={webPush.loading}
                            onClick={async () => {
                              const ok = await webPush.unsubscribe();
                              if (ok) toast.success('Notifications Push désactivées sur cet appareil.');
                            }}
                            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
                          >
                            <BellOff className="size-3" />
                            <span>Désactiver</span>
                          </button>
                        </>
                      ) : webPush.iosNeedsInstall ? (
                        <span className="text-muted-foreground">
                          Sur iPhone/iPad, installez l’app sur l’écran d’accueil pour activer le Push.
                        </span>
                      ) : webPush.permission === 'denied' ? (
                        <span className="text-muted-foreground">
                          Notifications Push bloquées dans les réglages du navigateur.
                        </span>
                      ) : (
                        <>
                          <span className="text-muted-foreground truncate">
                            Alertes temps réel sur cet appareil
                          </span>
                          <button
                            type="button"
                            disabled={webPush.loading}
                            onClick={async () => {
                              const res = await webPush.subscribe();
                              if (res.ok) {
                                toast.success('Notifications Push PWA activées !');
                              } else if (res.reason) {
                                toast.error(res.reason);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <BellRing className="size-3" />
                            <span>{webPush.loading ? 'Activation…' : 'Activer Push'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                      Aucune notification pour le moment.
                    </div>
                  ) : (
                    <ul className="max-h-[70vh] sm:max-h-[32rem] divide-y divide-border overflow-y-auto">
                      {notifications.map((n) => (
                        <li
                          key={n.id}
                          className={`group flex items-start transition-colors hover:bg-accent/70 ${
                            !n.read ? 'bg-primary/5' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (!n.read) {
                                if (isMember) markReadMutation.mutate(n.id);
                                else markGuestRead(n.id);
                              }
                              setNotifOpen(false);
                              const targetLink = n.link || '/';
                              if (/^https?:\/\//i.test(targetLink)) {
                                window.open(targetLink, '_blank', 'noopener,noreferrer');
                              } else {
                                navigate(targetLink);
                              }
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-3 pl-4 pr-2 text-left"
                          >
                            <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-background">
                              {renderNotificationIcon(n.kind)}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="break-words text-xs font-semibold leading-snug text-foreground">
                                  {n.title}
                                </p>
                                {!n.read && (
                                  <span
                                    aria-label="Non lu"
                                    className="mt-1 size-2 shrink-0 rounded-full bg-primary"
                                  />
                                )}
                              </div>
                              <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                                {n.message}
                              </p>
                              <p className="text-[10px] text-muted-foreground/80 tabular-nums">
                                {new Date(n.createdAt).toLocaleString('fr-FR', {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            aria-label="Supprimer cette notification"
                            title="Supprimer cette notification"
                            disabled={isMember && deleteNotifMutation.isPending}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isMember) deleteNotifMutation.mutate(n.id);
                              else deleteGuestNotif(n.id);
                            }}
                            className="mr-2 mt-2.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive disabled:opacity-50 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <Link
              to="/catalogue"
              aria-label="Rechercher dans le catalogue"
              title="Rechercher dans le catalogue"
              className={iconButtonClassName}
            >
              <Search className="size-4.5" />
            </Link>

            <div className="hidden md:flex items-center">
              {!isMember ? (
                <Link
                  to="/auth"
                  aria-label="Se connecter"
                  title="Se connecter"
                  className={iconButtonClassName}
                >
                  <UserRound className="size-4.5" />
                </Link>
              ) : (
                <Link
                  to="/profil"
                  aria-label={user?.username || 'Mon compte'}
                  title={user?.username || 'Mon compte'}
                  className="inline-flex size-10 items-center justify-center rounded-full transition-transform hover:scale-105"
                >
                  <UserAvatar
                    avatar={user?.avatar}
                    seed={user?.id}
                    username={user?.username}
                    isPro={isPro}
                    size="sm"
                  />
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Top loading indicator matching original StreamWall PageLoadingIndicator */}
        <TopLoadingBar />
      </header>

      {/* Mobile Floating Bottom Navigation Dock */}
      {mobileDockItems.length > 0 && (
        <nav
          aria-label="Navigation mobile"
          className="fixed bottom-3 inset-x-3 z-40 mx-auto max-w-md rounded-2xl border border-border/90 bg-card/92 px-1 py-1.5 shadow-2xl backdrop-blur-md md:hidden"
        >
          <ul className={`grid ${mobileGridClass} items-center gap-0.5`}>
            {mobileDockItems.map((item) => {
              const Icon = item.icon;
              const isExternal = /^https?:\/\//i.test(item.to);
              const isActive =
                !isExternal &&
                (item.isAccount
                  ? location.pathname === '/profil' || location.pathname === '/auth'
                  : item.exact
                    ? location.pathname === item.to
                    : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`));

              const itemClassName = `flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl py-1 font-medium tracking-tight transition-colors ${
                mobileDockItems.length >= 7 ? 'px-0.5 text-[9.5px]' : 'px-1 text-[10px]'
              } ${
                isActive
                  ? 'bg-primary/12 text-primary font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`;

              return (
                <li key={item.id}>
                  {isExternal ? (
                    <a
                      href={item.to}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={itemClassName}
                    >
                      <Icon className="size-5 shrink-0" />
                      <span className="truncate max-w-full leading-none">{item.label}</span>
                    </a>
                  ) : (
                    <Link
                      to={item.to}
                      aria-current={isActive ? 'page' : undefined}
                      className={itemClassName}
                    >
                      {item.isAccount && isMember ? (
                        <UserAvatar
                          avatar={user?.avatar}
                          seed={user?.id}
                          username={user?.username}
                          isPro={isPro}
                          size="xs"
                        />
                      ) : (
                        <Icon className="size-5 shrink-0" />
                      )}
                      <span className="truncate max-w-full leading-none">{item.label}</span>
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </>
  );
}
