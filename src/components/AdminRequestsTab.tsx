import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ThemedSelect } from './ThemedSelect';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  Flag,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
  ThumbsUp,
  Trash2,
  Tv,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  BrokenReportRecord,
  BrokenReportStatus,
  ContentRequestRecord,
  ContentRequestStatus,
  StatusEmailNotificationsConfig,
} from '../shared/types';
import { getContentDetailPath, getContentTypeLabel, TYPE_LABELS } from '../shared/types';
import { api } from '../lib/client';

const DEFAULT_STATUS_NOTIFS: StatusEmailNotificationsConfig = {
  requestsEnabled: true,
  requestStatuses: ['in_progress', 'added', 'rejected'],
  reportsEnabled: true,
  reportStatuses: ['resolved', 'rejected'],
};

const REQUEST_STATUS_OPTIONS: Array<{ value: ContentRequestStatus; label: string }> = [
  { value: 'pending', label: 'À la création (En attente)' },
  { value: 'in_progress', label: 'En cours d’ajout' },
  { value: 'added', label: 'Ajouté au catalogue' },
  { value: 'rejected', label: 'Non disponible' },
];

const REPORT_STATUS_OPTIONS: Array<{ value: BrokenReportStatus; label: string }> = [
  { value: 'pending', label: 'À la création (En attente)' },
  { value: 'resolved', label: 'Corrigé / Résolu' },
  { value: 'rejected', label: 'Rejeté / Fermé' },
];

function ReportRow({
  report,
  onSave,
  onReply,
  onDelete,
  saving,
  replying,
}: {
  report: BrokenReportRecord;
  onSave: (status: BrokenReportStatus, adminNote: string) => void;
  onReply: (body: string) => Promise<void> | void;
  onDelete: () => void;
  saving: boolean;
  replying: boolean;
}) {
  const [status, setStatus] = useState<BrokenReportStatus>(report.status);
  const [adminNote, setAdminNote] = useState(report.adminNote);
  const [threadOpen, setThreadOpen] = useState(false);
  const [replyText, setReplyText] = useState('');

  useEffect(() => {
    setStatus(report.status);
  }, [report.status]);

  useEffect(() => {
    setAdminNote(report.adminNote);
  }, [report.adminNote]);

  const messages = report.messages ?? [];
  const messageCount = report.messageCount ?? messages.length;

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed) return;
    await onReply(trimmed);
    setReplyText('');
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={getContentDetailPath(report.itemType, report.itemId)}
              className="inline-flex items-center gap-1.5 font-display text-base font-semibold text-foreground hover:text-primary"
            >
              <span>{report.itemTitle}</span>
              <ExternalLink className="size-3.5 text-primary" />
            </Link>
            <span className="text-xs font-medium text-primary">
              {getContentTypeLabel(report.itemType)}
              {report.season && report.episode
                ? ` · S${report.season}·É${report.episode}`
                : ''}
            </span>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            Motif : <strong className="text-foreground">{report.reason}</strong> · Signalé par{' '}
            <span className="text-foreground font-medium">{report.username}</span> le{' '}
            {new Date(report.createdAt).toLocaleString('fr-FR', {
              dateStyle: 'short',
              timeStyle: 'short',
            })}
          </p>
          {report.comment && !threadOpen && (
            <p className="rounded-lg border border-border bg-background/60 px-3 py-2 text-xs text-foreground/90 line-clamp-2">
              {report.comment}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setThreadOpen((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              threadOpen
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-border bg-background text-foreground hover:bg-accent'
            }`}
          >
            <MessageSquare className="size-3.5" />
            <span>Ticket ({messageCount})</span>
            {threadOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>

          <button
            type="button"
            onClick={onDelete}
            aria-label="Supprimer ce signalement"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
            <span>Supprimer</span>
          </button>
        </div>
      </div>

      {threadOpen && (
        <div className="space-y-3 rounded-xl border border-border bg-background/60 p-3.5">
          {messages.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucun message dans ce ticket pour le moment. Envoyez un message au membre ci-dessous.
            </p>
          ) : (
            <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {messages.map((msg) => {
                const isAdminMsg = msg.authorRole === 'admin';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                        isAdminMsg
                          ? 'border-primary/35 bg-primary/10 text-foreground'
                          : 'border-border bg-card text-foreground'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 text-[10px]">
                        <span className={`font-semibold ${isAdminMsg ? 'text-primary' : 'text-foreground'}`}>
                          {isAdminMsg ? `Équipe · ${msg.authorName}` : msg.authorName}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {new Date(msg.createdAt).toLocaleString('fr-FR', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSendReply} className="flex flex-col gap-2 sm:flex-row sm:items-end pt-1">
            <textarea
              rows={2}
              maxLength={1500}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Répondre au membre dans ce ticket…"
              className="flex-1 resize-none rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={replying || !replyText.trim()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="size-3.5" />
              <span>{replying ? 'Envoi…' : 'Répondre'}</span>
            </button>
          </form>
        </div>
      )}

      <div className="grid gap-2.5 sm:grid-cols-[180px_1fr_auto] items-center pt-1">
        <ThemedSelect
          ariaLabel="Statut du signalement"
          size="sm"
          surface="background"
          className="w-full font-medium"
          value={status}
          onChange={(val) => setStatus(val as BrokenReportStatus)}
          options={[
            { value: 'pending', label: 'En attente' },
            { value: 'resolved', label: 'Corrigé / Résolu' },
            { value: 'rejected', label: 'Rejeté / Faux positif' },
          ]}
        />

        <input
          type="text"
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder="Note de résolution (envoyée au membre si résolu)…"
          maxLength={300}
          className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
        />

        <button
          type="button"
          disabled={saving}
          onClick={() => onSave(status, adminNote)}
          className="h-9 cursor-pointer rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          Mettre à jour
        </button>
      </div>
    </div>
  );
}

function RequestRow({
  request,
  onSave,
  onDelete,
  saving,
}: {
  request: ContentRequestRecord;
  onSave: (status: ContentRequestStatus, adminNote: string, resolvedItemUrl: string) => void;
  onDelete: () => void;
  saving: boolean;
}) {
  const [status, setStatus] = useState<ContentRequestStatus>(request.status);
  const [adminNote, setAdminNote] = useState(request.adminNote);
  const [resolvedUrl, setResolvedUrl] = useState(request.resolvedItemUrl || '');

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="h-18 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-background">
            {request.tmdbPosterUrl ? (
              <img
                src={request.tmdbPosterUrl}
                alt={request.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="grid h-full w-full place-items-center text-muted-foreground">
                {request.mediaType === 'film' ? (
                  <Film className="size-5" />
                ) : (
                  <Tv className="size-5" />
                )}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-semibold text-foreground">
                {request.title}
              </h3>
              <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                <ThumbsUp className="size-3" />
                <span>{request.votes}</span>
              </span>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {TYPE_LABELS[request.mediaType]}
              {request.year ? ` · ${request.year}` : ''}
              {request.tmdbId ? ` · TMDB #${request.tmdbId}` : ' · Saisie manuelle'} · Par{' '}
              <span className="text-foreground font-medium">{request.username}</span> ·{' '}
              {new Date(request.createdAt).toLocaleString('fr-FR', {
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </p>
            {request.note && (
              <p className="rounded-lg border border-border bg-background/60 px-3 py-1.5 text-xs text-foreground/90">
                {request.note}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onDelete}
          aria-label="Supprimer cette demande"
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
          <span>Supprimer</span>
        </button>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-[170px_1fr_1fr_auto] items-center pt-1">
        <ThemedSelect
          ariaLabel="Statut de la demande"
          size="sm"
          surface="background"
          className="w-full font-medium"
          value={status}
          onChange={(val) => setStatus(val as ContentRequestStatus)}
          options={[
            { value: 'pending', label: 'En attente' },
            { value: 'in_progress', label: 'En cours d’ajout' },
            { value: 'added', label: 'Ajouté au catalogue' },
            { value: 'rejected', label: 'Non disponible' },
          ]}
        />

        <input
          type="text"
          value={resolvedUrl}
          onChange={(e) => setResolvedUrl(e.target.value)}
          placeholder="Lien fiche ajoutée (ex: /film/24417)"
          maxLength={200}
          className="h-9 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
        />

        <input
          type="text"
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder="Message pour le demandeur…"
          maxLength={300}
          className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
        />

        <button
          type="button"
          disabled={saving}
          onClick={() => onSave(status, adminNote, resolvedUrl)}
          className="h-9 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          Enregistrer
        </button>
      </div>
    </div>
  );
}

export function AdminRequestsTab() {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState<'reports' | 'requests'>('reports');
  const [emailConfigOpen, setEmailConfigOpen] = useState(false);

  const query = useQuery({
    queryKey: ['admin-requests'],
    queryFn: () => api.adminRequests(),
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => api.adminSettings(),
  });

  const serverStatusNotifs = settingsQuery.data?.smtp?.statusNotifications;
  const [emailDraft, setEmailDraft] = useState<StatusEmailNotificationsConfig>(DEFAULT_STATUS_NOTIFS);

  useEffect(() => {
    if (serverStatusNotifs) {
      setEmailDraft({
        requestsEnabled: serverStatusNotifs.requestsEnabled,
        requestStatuses: [...serverStatusNotifs.requestStatuses],
        reportsEnabled: serverStatusNotifs.reportsEnabled,
        reportStatuses: [...serverStatusNotifs.reportStatuses],
      });
    }
  }, [serverStatusNotifs]);

  const saveEmailNotifsMutation = useMutation({
    mutationFn: (cfg: StatusEmailNotificationsConfig) =>
      api.adminSaveSmtp({ statusNotifications: cfg }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      toast.success('Paramètres d’emails de statut enregistrés');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Erreur'),
  });

  const toggleRequestStatus = (st: ContentRequestStatus) => {
    setEmailDraft((prev) => ({
      ...prev,
      requestStatuses: prev.requestStatuses.includes(st)
        ? prev.requestStatuses.filter((item) => item !== st)
        : [...prev.requestStatuses, st],
    }));
  };

  const toggleReportStatus = (st: BrokenReportStatus) => {
    setEmailDraft((prev) => ({
      ...prev,
      reportStatuses: prev.reportStatuses.includes(st)
        ? prev.reportStatuses.filter((item) => item !== st)
        : [...prev.reportStatuses, st],
    }));
  };

  const updateReportMutation = useMutation({
    mutationFn: ({
      id,
      status,
      adminNote,
    }: {
      id: string;
      status: BrokenReportStatus;
      adminNote: string;
    }) => api.adminUpdateReport(id, { status, adminNote }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-requests'] });
      toast.success('Signalement mis à jour');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Erreur'),
  });

  const replyReportMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api.adminReplyReport(id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-requests'] });
      toast.success('Réponse envoyée dans le ticket');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Erreur'),
  });

  const deleteReportMutation = useMutation({
    mutationFn: (id: string) => api.adminDeleteReport(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-requests'] });
      toast.success('Signalement supprimé');
    },
  });

  const updateRequestMutation = useMutation({
    mutationFn: ({
      id,
      status,
      adminNote,
      resolvedItemUrl,
    }: {
      id: string;
      status: ContentRequestStatus;
      adminNote: string;
      resolvedItemUrl: string;
    }) =>
      api.adminUpdateRequest(id, {
        status,
        adminNote,
        resolvedItemUrl: resolvedItemUrl.trim() || null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['content-requests'] });
      toast.success('Demande mise à jour');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Erreur'),
  });

  const deleteRequestMutation = useMutation({
    mutationFn: (id: string) => api.adminDeleteRequest(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['content-requests'] });
      toast.success('Demande supprimée');
    },
  });

  const reports = query.data?.brokenReports ?? [];
  const requests = query.data?.contentRequests ?? [];
  const counts = query.data?.counts ?? { pendingReports: 0, pendingRequests: 0, totalPending: 0 };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Flag className="size-4 text-amber-400" />
            <span>Signalements en attente</span>
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-foreground tabular-nums">
            {counts.pendingReports}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock className="size-4 text-primary" />
            <span>Demandes en attente</span>
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-foreground tabular-nums">
            {counts.pendingRequests}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2 className="size-4 text-emerald-400" />
            <span>Signalements traités</span>
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-foreground tabular-nums">
            {reports.filter((r) => r.status === 'resolved').length}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Sparkles className="size-4 text-emerald-400" />
            <span>Titres ajoutés</span>
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-foreground tabular-nums">
            {requests.filter((r) => r.status === 'added').length}
          </p>
        </div>
      </div>

      {/* Configurable status email notifications */}
      <section className="rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => setEmailConfigOpen((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-accent/30 rounded-xl"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-background text-primary">
              <Mail className="size-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                Emails de statut aux membres
              </p>
              <p className="truncate text-xs text-muted-foreground">
                Demandes : {emailDraft.requestsEnabled ? `${emailDraft.requestStatuses.length} statut(s) actif(s)` : 'Désactivé'} · Signalements : {emailDraft.reportsEnabled ? `${emailDraft.reportStatuses.length} statut(s) actif(s)` : 'Désactivé'}
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span>{emailConfigOpen ? 'Masquer' : 'Configurer'}</span>
            {emailConfigOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </span>
        </button>

        {emailConfigOpen && (
          <div className="space-y-4 border-t border-border px-4 py-4">
            {!settingsQuery.data?.smtp?.enabled && (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-foreground">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
                <span>
                  L’envoi d’emails est actuellement inactif. Activez votre passerelle (Brevo, Resend ou SMTP) dans l’onglet <strong>Emails &amp; Logs</strong> pour que ces emails soient délivrés.
                </span>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Requests email settings */}
              <div className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Demandes de titres
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={emailDraft.requestsEnabled}
                      onChange={(e) =>
                        setEmailDraft((prev) => ({
                          ...prev,
                          requestsEnabled: e.target.checked,
                        }))
                      }
                      className="size-4 accent-primary cursor-pointer"
                    />
                    <span>{emailDraft.requestsEnabled ? 'Activé' : 'Désactivé'}</span>
                  </label>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {REQUEST_STATUS_OPTIONS.map((opt) => (
                    <label
                      key={opt.value}
                      className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                        emailDraft.requestsEnabled
                          ? 'border-border bg-card text-foreground hover:border-primary/60'
                          : 'border-border/50 bg-card/40 text-muted-foreground opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!emailDraft.requestsEnabled}
                        checked={emailDraft.requestStatuses.includes(opt.value)}
                        onChange={() => toggleRequestStatus(opt.value)}
                        className="size-3.5 accent-primary cursor-pointer"
                      />
                      <span className="truncate">{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Reports email settings */}
              <div className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Signalements lecteurs
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={emailDraft.reportsEnabled}
                      onChange={(e) =>
                        setEmailDraft((prev) => ({
                          ...prev,
                          reportsEnabled: e.target.checked,
                        }))
                      }
                      className="size-4 accent-primary cursor-pointer"
                    />
                    <span>{emailDraft.reportsEnabled ? 'Activé' : 'Désactivé'}</span>
                  </label>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {REPORT_STATUS_OPTIONS.map((opt) => (
                    <label
                      key={opt.value}
                      className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                        emailDraft.reportsEnabled
                          ? 'border-border bg-card text-foreground hover:border-primary/60'
                          : 'border-border/50 bg-card/40 text-muted-foreground opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!emailDraft.reportsEnabled}
                        checked={emailDraft.reportStatuses.includes(opt.value)}
                        onChange={() => toggleReportStatus(opt.value)}
                        className="size-3.5 accent-primary cursor-pointer"
                      />
                      <span className="truncate">{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-muted-foreground">
                Les textes et couleurs de ces emails se personnalisent dans <strong>Emails &amp; Logs → Templates</strong> (<em>Statut demande de titre</em> et <em>Statut signalement lecteur</em>).
              </p>
              <button
                type="button"
                disabled={saveEmailNotifsMutation.isPending}
                onClick={() => saveEmailNotifsMutation.mutate(emailDraft)}
                className="h-9 cursor-pointer rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {saveEmailNotifsMutation.isPending ? 'Enregistrement…' : 'Enregistrer ces règles'}
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setSubTab('reports')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            subTab === 'reports'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          <Flag className="size-4" />
          <span>Signalements lecteurs ({reports.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('requests')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            subTab === 'requests'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sparkles className="size-4" />
          <span>Demandes de titres ({requests.length})</span>
        </button>
      </div>

      {query.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-xl border border-border bg-card" />
          ))}
        </div>
      ) : subTab === 'reports' ? (
        reports.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            Aucun signalement de lecteur reçu pour le moment.
          </div>
        ) : (
          <div className="space-y-3">
            {reports.map((report) => (
              <ReportRow
                key={report.id}
                report={report}
                saving={updateReportMutation.isPending}
                replying={replyReportMutation.isPending}
                onSave={(status, adminNote) =>
                  updateReportMutation.mutate({ id: report.id, status, adminNote })
                }
                onReply={async (body) => {
                  await replyReportMutation.mutateAsync({ id: report.id, body });
                }}
                onDelete={() => deleteReportMutation.mutate(report.id)}
              />
            ))}
          </div>
        )
      ) : requests.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          Aucune demande de titre manquant pour le moment.
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <RequestRow
              key={req.id}
              request={req}
              saving={updateRequestMutation.isPending}
              onSave={(status, adminNote, resolvedItemUrl) =>
                updateRequestMutation.mutate({
                  id: req.id,
                  status,
                  adminNote,
                  resolvedItemUrl,
                })
              }
              onDelete={() => deleteRequestMutation.mutate(req.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
