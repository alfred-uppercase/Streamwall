import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, Download, Film, Globe, Play, ShieldCheck, Tv, Users } from 'lucide-react';
import { api } from '../lib/client';
import type {
  AnalyticsPeriodKey,
  TopDownloadedItem,
  TopPlayedItem,
} from '../shared/analyticsTypes';

const PLAY_PERIOD_OPTIONS: { key: AnalyticsPeriodKey; label: string }[] = [
  { key: 'today', label: "Aujourd'hui" },
  { key: 'yesterday', label: 'Hier' },
  { key: '7d', label: '7 derniers jours' },
  { key: '30d', label: '30 derniers jours' },
  { key: '90d', label: '90 derniers jours' },
  { key: 'year', label: 'Cette année' },
  { key: 'custom', label: 'Personnalisée' },
];

function formatNumber(n: number): string {
  return n.toLocaleString('fr-FR');
}

function PlayPosterThumb({
  src,
  alt,
  kind,
}: {
  src: string | null;
  alt: string;
  kind: 'movie' | 'series';
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="grid size-11 shrink-0 place-items-center rounded-md border border-border bg-background text-muted-foreground">
        {kind === 'series' ? <Tv className="size-4" /> : <Film className="size-4" />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="size-11 shrink-0 rounded-md border border-border bg-background object-cover"
    />
  );
}

function RankedPlayCard({
  title,
  emptyLabel,
  items,
  totalKindPlays,
  kind,
  loading,
}: {
  title: string;
  emptyLabel: string;
  items: TopPlayedItem[];
  totalKindPlays: number;
  kind: 'movie' | 'series';
  loading: boolean;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="font-display text-base font-semibold text-foreground sm:text-lg">
          {title}
        </h3>
        <span className="text-xs font-medium text-muted-foreground tabular-nums whitespace-nowrap">
          {formatNumber(totalKindPlays)} {totalKindPlays > 1 ? 'lectures' : 'lecture'}
        </span>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="flex items-center justify-between gap-3 py-1">
              <div className="flex items-center gap-3">
                <div className="size-11 animate-pulse rounded-md bg-background" />
                <div className="h-4 w-36 animate-pulse rounded bg-background" />
              </div>
              <div className="h-3.5 w-16 animate-pulse rounded bg-background" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="py-10 text-center text-xs text-muted-foreground">{emptyLabel}</div>
      ) : (
        <div className="max-h-[24rem] overflow-y-auto pr-1">
          <ul className="divide-y divide-border/60">
            {items.map((item) => (
              <li key={item.key}>
                <Link
                  to={item.path}
                  className="group flex items-center justify-between gap-3 rounded-lg px-1.5 py-2.5 transition-colors hover:bg-accent/50"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PlayPosterThumb src={item.poster} alt={item.title} kind={kind} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                        {item.title}
                      </p>
                      {(item.itemType === 'anime' ||
                        item.itemType === 'pinoy' ||
                        item.itemType === 'custom') && (
                        <p className="text-[11px] text-muted-foreground">
                          {item.itemType === 'anime'
                            ? 'Anime'
                            : item.itemType === 'pinoy'
                              ? 'Pinoy'
                              : 'Module API'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-foreground tabular-nums whitespace-nowrap">
                    <Play className="size-3 fill-current text-muted-foreground group-hover:text-primary" />
                    <span>
                      {formatNumber(item.plays)} {item.plays > 1 ? 'lectures' : 'lecture'}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function PlayReportPanel({
  period: controlledPeriod,
  customStart: controlledStart,
  customEnd: controlledEnd,
  showPeriodFilter = true,
}: {
  period?: AnalyticsPeriodKey;
  customStart?: string;
  customEnd?: string;
  showPeriodFilter?: boolean;
}) {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const sevenDaysAgoIso = useMemo(
    () => new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10),
    []
  );

  const [localPeriod, setLocalPeriod] = useState<AnalyticsPeriodKey>('7d');
  const [localStart, setLocalStart] = useState<string>(sevenDaysAgoIso);
  const [localEnd, setLocalEnd] = useState<string>(todayIso);
  const [dlKindFilter, setDlKindFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [dlSearch, setDlSearch] = useState('');

  const activePeriod = controlledPeriod ?? localPeriod;
  const activeStart = controlledStart ?? localStart;
  const activeEnd = controlledEnd ?? localEnd;

  const playQuery = useQuery({
    queryKey: [
      'admin-play-report',
      activePeriod,
      activePeriod === 'custom' ? activeStart : '',
      activePeriod === 'custom' ? activeEnd : '',
    ],
    queryFn: () =>
      api.adminPlayReport({
        period: activePeriod,
        start: activePeriod === 'custom' ? activeStart : undefined,
        end: activePeriod === 'custom' ? activeEnd : undefined,
      }),
    refetchInterval: 30_000,
  });

  const downloadQuery = useQuery({
    queryKey: [
      'admin-download-report',
      activePeriod,
      activePeriod === 'custom' ? activeStart : '',
      activePeriod === 'custom' ? activeEnd : '',
    ],
    queryFn: () =>
      api.adminDownloadReport({
        period: activePeriod,
        start: activePeriod === 'custom' ? activeStart : undefined,
        end: activePeriod === 'custom' ? activeEnd : undefined,
      }),
    refetchInterval: 30_000,
  });

  const report = playQuery.data;
  const downloadReport = downloadQuery.data;

  const filteredDownloadItems: TopDownloadedItem[] = useMemo(() => {
    const q = dlSearch.trim().toLowerCase();
    return (downloadReport?.topItems ?? []).filter((item) => {
      if (dlKindFilter !== 'all' && item.mediaKind !== dlKindFilter) return false;
      if (q && !item.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [downloadReport?.topItems, dlKindFilter, dlSearch]);

  return (
    <div className="space-y-6">
      {showPeriodFilter && (
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-foreground">
                Play Report
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                {report
                  ? `Événements du bouton « Regarder » du ${new Date(report.period.startDate).toLocaleDateString('fr-FR')} au ${new Date(report.period.endDate).toLocaleDateString('fr-FR')} · Stockage local SQLite`
                  : 'Suivi local des lancements de lecture (bouton Regarder)…'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PLAY_PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setLocalPeriod(opt.key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    localPeriod === opt.key
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {localPeriod === 'custom' && (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-4 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
                <Calendar className="size-3.5 text-primary" />
                Plage personnalisée :
              </span>
              <label className="flex items-center gap-2">
                <span className="text-muted-foreground">Du</span>
                <input
                  type="date"
                  value={localStart}
                  max={localEnd}
                  onChange={(e) => setLocalStart(e.target.value)}
                  className="rounded-md border border-input bg-background px-2.5 py-1 text-xs text-foreground"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="text-muted-foreground">Au</span>
                <input
                  type="date"
                  value={localEnd}
                  min={localStart}
                  max={todayIso}
                  onChange={(e) => setLocalEnd(e.target.value)}
                  className="rounded-md border border-input bg-background px-2.5 py-1 text-xs text-foreground"
                />
              </label>
            </div>
          )}
        </section>
      )}

      {/* Plays Area Chart Card */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-foreground">
              Plays
            </h3>
            <p className="text-xs text-muted-foreground">
              Clics enregistrés sur le bouton « Regarder » (stockés localement)
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
            <span>
              Films : <strong className="font-semibold text-foreground">{formatNumber(report?.moviePlays ?? 0)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Séries : <strong className="font-semibold text-foreground">{formatNumber(report?.seriesPlays ?? 0)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-foreground">
              {formatNumber(report?.totalPlays ?? 0)} total plays
            </span>
          </div>
        </div>

        <div className="h-72 w-full sm:h-80">
          {playQuery.isLoading && !report ? (
            <div className="grid h-full place-items-center text-xs text-muted-foreground">
              Chargement du graphique des lectures…
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={report?.timeline ?? []}
                margin={{ top: 10, right: 14, left: 0, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="playReportGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f97316" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#f97316" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="currentColor" strokeOpacity={0.08} />
                <XAxis
                  dataKey="label"
                  stroke="currentColor"
                  strokeOpacity={0.35}
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  stroke="currentColor"
                  strokeOpacity={0.35}
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                  tickLine={false}
                  width={42}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0]?.payload as {
                      fullLabel?: string;
                      plays?: number;
                      moviePlays?: number;
                      seriesPlays?: number;
                    };
                    return (
                      <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg tabular-nums">
                        <p className="font-semibold capitalize text-foreground">
                          {pt.fullLabel}
                        </p>
                        <p className="mt-1 font-semibold text-orange-400">
                          {formatNumber(pt.plays ?? 0)} {(pt.plays ?? 0) > 1 ? 'lectures' : 'lecture'}
                        </p>
                        <p className="mt-0.5 text-muted-foreground">
                          Films : {formatNumber(pt.moviePlays ?? 0)} · Séries :{' '}
                          {formatNumber(pt.seriesPlays ?? 0)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="plays"
                  name="Plays"
                  stroke="#f97316"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#playReportGradient)"
                  dot={{ r: 4, fill: '#f97316', strokeWidth: 0 }}
                  activeDot={{ r: 6, fill: '#f97316', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Most Played Series & Most Played Movies */}
      <div className="grid gap-6 lg:grid-cols-2">
        <RankedPlayCard
          title="Séries les plus jouées"
          emptyLabel="Aucune série ou anime lancé sur cette période."
          items={report?.mostPlayedSeries ?? []}
          totalKindPlays={report?.seriesPlays ?? 0}
          kind="series"
          loading={playQuery.isLoading && !report}
        />

        <RankedPlayCard
          title="Films les plus joués"
          emptyLabel="Aucun film lancé sur cette période."
          items={report?.mostPlayedMovies ?? []}
          totalKindPlays={report?.moviePlays ?? 0}
          kind="movie"
          loading={playQuery.isLoading && !report}
        />
      </div>

      {/* Download Report (Link Protect vs Providers) */}
      <section className="rounded-xl border border-border bg-card p-5 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-semibold text-foreground">
              <Download className="size-4 text-primary" />
              <span>Téléchargements (Link Protect &amp; Providers)</span>
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Compteur réel sans double comptage Smartlink · Distinction Link Protect (1fichier) et Providers Download
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums">
            <span>
              Link Protect :{' '}
              <strong className="font-semibold text-amber-400">
                {formatNumber(downloadReport?.linkProtectClicks ?? 0)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Providers :{' '}
              <strong className="font-semibold text-emerald-400">
                {formatNumber(downloadReport?.providerClicks ?? 0)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-foreground">
              {formatNumber(downloadReport?.totalClicks ?? 0)} clics
            </span>
          </div>
        </div>

        {/* 4 Summary KPI Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Download className="size-3.5 text-primary" />
              <span>Total téléchargements</span>
            </div>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {formatNumber(downloadReport?.totalClicks ?? 0)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 text-amber-400" />
              <span>Link Protect (1fichier)</span>
            </div>
            <p className="mt-1 font-display text-xl font-bold text-amber-400 tabular-nums">
              {formatNumber(downloadReport?.linkProtectClicks ?? 0)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Globe className="size-3.5 text-emerald-400" />
              <span>Providers Download</span>
            </div>
            <p className="mt-1 font-display text-xl font-bold text-emerald-400 tabular-nums">
              {formatNumber(downloadReport?.providerClicks ?? 0)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Users className="size-3.5 text-sky-400" />
              <span>Personnes uniques</span>
            </div>
            <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
              {formatNumber(downloadReport?.uniqueDownloaders ?? 0)}
            </p>
          </div>
        </div>

        {/* Downloads Area Chart */}
        <div className="h-64 w-full sm:h-72">
          {downloadQuery.isLoading && !downloadReport ? (
            <div className="grid h-full place-items-center text-xs text-muted-foreground">
              Chargement du graphique des téléchargements…
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={downloadReport?.timeline ?? []}
                margin={{ top: 10, right: 14, left: 0, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="dlProtectGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.03} />
                  </linearGradient>
                  <linearGradient id="dlProvidersGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="currentColor" strokeOpacity={0.08} />
                <XAxis
                  dataKey="label"
                  stroke="currentColor"
                  strokeOpacity={0.35}
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  stroke="currentColor"
                  strokeOpacity={0.35}
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                  tickLine={false}
                  width={42}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0]?.payload as {
                      fullLabel?: string;
                      totalClicks?: number;
                      linkProtectClicks?: number;
                      providerClicks?: number;
                    };
                    return (
                      <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg tabular-nums">
                        <p className="font-semibold capitalize text-foreground">{pt.fullLabel}</p>
                        <p className="mt-1 font-semibold text-foreground">
                          {formatNumber(pt.totalClicks ?? 0)}{' '}
                          {(pt.totalClicks ?? 0) > 1 ? 'téléchargements' : 'téléchargement'}
                        </p>
                        <p className="mt-0.5 text-amber-400">
                          Link Protect : {formatNumber(pt.linkProtectClicks ?? 0)}
                        </p>
                        <p className="text-emerald-400">
                          Providers : {formatNumber(pt.providerClicks ?? 0)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="linkProtectClicks"
                  name="Link Protect"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#dlProtectGradient)"
                />
                <Area
                  type="monotone"
                  dataKey="providerClicks"
                  name="Providers"
                  stroke="#10b981"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#dlProvidersGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Filter & Per-Title Download Table */}
        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Tous' },
                  { id: 'movie', label: 'Films' },
                  { id: 'series', label: 'Séries & Animes' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDlKindFilter(opt.id)}
                  className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    dlKindFilter === opt.id
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={dlSearch}
              onChange={(e) => setDlSearch(e.target.value)}
              placeholder="Rechercher un titre téléchargé…"
              className="h-8 w-full sm:w-64 rounded-lg border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </div>

          {filteredDownloadItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Aucun téléchargement enregistré sur cette période.
            </div>
          ) : (
            <div className="max-h-[26rem] overflow-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-border bg-background/95 text-muted-foreground backdrop-blur-xs">
                  <tr>
                    <th className="py-2.5 pl-4 pr-3 font-medium">Film / Série</th>
                    <th className="py-2.5 px-3 text-right font-medium">Link Protect</th>
                    <th className="py-2.5 px-3 text-right font-medium">Providers</th>
                    <th className="py-2.5 px-3 text-right font-medium">Total clics</th>
                    <th className="py-2.5 pl-3 pr-4 text-right font-medium">Personnes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredDownloadItems.map((item) => {
                    const providerEntries = Object.entries(item.providersBreakdown ?? {})
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 4);
                    return (
                      <tr key={item.key} className="hover:bg-accent/40">
                        <td className="py-2.5 pl-4 pr-3">
                          <Link
                            to={item.path}
                            className="group flex min-w-0 items-center gap-3 cursor-pointer"
                          >
                            <PlayPosterThumb
                              src={item.poster}
                              alt={item.title}
                              kind={item.mediaKind}
                            />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground transition-colors group-hover:text-primary">
                                {item.title}
                              </p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {item.mediaKind === 'series' ? 'Série' : 'Film'}
                                {providerEntries.length > 0 &&
                                  ` · ${providerEntries
                                    .map(([p, c]) => `${p}: ${c}`)
                                    .join(' · ')}`}
                              </p>
                            </div>
                          </Link>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-amber-400 tabular-nums whitespace-nowrap">
                          {formatNumber(item.linkProtectClicks)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                          {formatNumber(item.providerClicks)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground tabular-nums whitespace-nowrap">
                          {formatNumber(item.totalClicks)}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right font-mono text-muted-foreground tabular-nums whitespace-nowrap">
                          {formatNumber(item.uniqueDownloaders)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
