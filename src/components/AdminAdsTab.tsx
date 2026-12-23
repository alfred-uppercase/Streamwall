import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  Eye,
  Info,
  Megaphone,
  Play,
  RotateCcw,
  Save,
  Shield,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AdsAudienceRule, AdsConfig, SmartlinkTriggerMode } from '../shared/types';
import { api } from '../lib/client';
import {
  clearSmartlinkTestStorage,
  isAdminSmartlinkPreviewEnabled,
  setAdminSmartlinkPreviewEnabled,
} from '../lib/smartlink';

const AUDIENCE_OPTIONS: { value: AdsAudienceRule; label: string; hint: string }[] = [
  {
    value: 'guests_and_free',
    label: 'Visiteurs sans compte + Membres gratuits (Recommandé)',
    hint: 'Désactivé automatiquement pour les abonnés Pro et les administrateurs.',
  },
  {
    value: 'guests',
    label: 'Visiteurs sans compte uniquement',
    hint: 'Aucune publicité dès que l’utilisateur est connecté.',
  },
  {
    value: 'free',
    label: 'Membres gratuits connectés uniquement',
    hint: 'Affiché uniquement aux comptes gratuits.',
  },
  {
    value: 'all_except_pro',
    label: 'Tout le monde sauf membres Pro',
    hint: 'Cible tous les visiteurs et membres non-Pro.',
  },
  {
    value: 'all',
    label: 'Tous les utilisateurs (y compris Pro)',
    hint: 'Utile uniquement pour des balises analytiques ou de vérification.',
  },
];

const TRIGGER_MODE_OPTIONS: { value: SmartlinkTriggerMode; label: string; hint: string }[] = [
  {
    value: 'per_item',
    label: '1 fois par film / série (valable 30 min)',
    hint: '1er clic ouvre le Smartlink, 2e clic lance la vidéo ; fluide sur les épisodes.',
  },
  {
    value: 'cooldown_minutes',
    label: 'Intervalle minuté global (toutes les N minutes)',
    hint: 'Déclenche le Smartlink au maximum une fois par fenêtre temporelle sur tout le site.',
  },
  {
    value: 'per_session',
    label: '1 fois par session navigateur',
    hint: 'Une seule ouverture de Smartlink tant que l’onglet / session reste ouvert.',
  },
];

const DOWNLOAD_TRIGGER_MODE_OPTIONS: {
  value: SmartlinkTriggerMode;
  label: string;
  hint: string;
}[] = [
  {
    value: 'per_item',
    label: '1 fois par lien provider (valable 30 min)',
    hint: 'Chaque bouton provider (uqload, playmogo…) a son propre compteur 1/2 → 2/2 indépendant.',
  },
  {
    value: 'cooldown_minutes',
    label: 'Intervalle minuté global (toutes les N minutes)',
    hint: 'Déclenche le Smartlink au maximum une fois par fenêtre temporelle sur tout le site.',
  },
  {
    value: 'per_session',
    label: '1 fois par session navigateur',
    hint: 'Une seule ouverture de Smartlink tant que l’onglet / session reste ouvert.',
  },
];

const DEFAULT_DRAFT: AdsConfig = {
  enabled: false,
  excludeAdminRoutes: true,
  audience: 'guests_and_free',
  headEnabled: false,
  headCode: '',
  bodyEnabled: false,
  bodyCode: '',
  smartlink: {
    enabled: false,
    url: '',
    audience: 'guests_and_free',
    triggerMode: 'per_item',
    cooldownMinutes: 15,
    noticeTitle: 'Soutenez le site gratuitement',
    noticeMessage:
      'Pour garder le site gratuit, nous allons ouvrir un onglet publicitaire au premier clic. Cliquez une deuxième fois pour lancer votre vidéo.',
    firstClickLabel: 'Continuer vers la lecture (1/2)',
    secondClickLabel: 'Lancer la vidéo (Prêt · 2/2)',
    openInNewTab: true,
  },
  downloadSmartlink: {
    enabled: false,
    url: '',
    audience: 'guests_and_free',
    triggerMode: 'per_item',
    cooldownMinutes: 15,
    noticeTitle: 'Téléchargement direct gratuit',
    noticeMessage:
      'Le 1er clic ouvre un onglet publicitaire pour soutenir le site. Cliquez une deuxième fois pour ouvrir le lien Providers Download.',
    firstClickLabel: 'Continuer vers le lien',
    secondClickLabel: 'Télécharger maintenant',
    openInNewTab: true,
  },
  updatedAt: '',
};

export function AdminAdsTab() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<AdsConfig>(DEFAULT_DRAFT);
  const [initialized, setInitialized] = useState(false);
  const [previewStep, setPreviewStep] = useState<1 | 2>(1);
  const [dlPreviewSteps, setDlPreviewSteps] = useState<Record<string, 1 | 2>>({
    uqload: 1,
    playmogo: 1,
  });
  const [lastDlArmed, setLastDlArmed] = useState<string | null>(null);
  const [dlPreviewModalProvider, setDlPreviewModalProvider] = useState<string | null>(null);
  const [adminPreviewGuest, setAdminPreviewGuest] = useState<boolean>(() =>
    isAdminSmartlinkPreviewEnabled()
  );

  const adsQuery = useQuery({
    queryKey: ['admin-ads'],
    queryFn: () => api.adminAds(),
  });

  useEffect(() => {
    if (adsQuery.data?.config && !initialized) {
      setDraft({
        ...DEFAULT_DRAFT,
        ...adsQuery.data.config,
        downloadSmartlink: {
          ...DEFAULT_DRAFT.downloadSmartlink,
          ...(adsQuery.data.config.downloadSmartlink ?? {}),
        },
      });
      setInitialized(true);
    }
  }, [adsQuery.data?.config, initialized]);

  const savedConfig = adsQuery.data?.config;
  const hasUnsavedChanges = Boolean(
    initialized &&
      savedConfig &&
      (draft.enabled !== savedConfig.enabled ||
        draft.excludeAdminRoutes !== savedConfig.excludeAdminRoutes ||
        draft.audience !== savedConfig.audience ||
        draft.headEnabled !== savedConfig.headEnabled ||
        draft.headCode !== savedConfig.headCode ||
        draft.bodyEnabled !== savedConfig.bodyEnabled ||
        draft.bodyCode !== savedConfig.bodyCode ||
        JSON.stringify(draft.smartlink) !== JSON.stringify(savedConfig.smartlink) ||
        JSON.stringify(draft.downloadSmartlink) !==
          JSON.stringify(savedConfig.downloadSmartlink ?? DEFAULT_DRAFT.downloadSmartlink))
  );

  const saveMutation = useMutation({
    mutationFn: (payload: AdsConfig) => api.adminSaveAds(payload),
    onSuccess: (res) => {
      setDraft(res.config);
      void queryClient.invalidateQueries({ queryKey: ['admin-ads'] });
      void queryClient.invalidateQueries({ queryKey: ['ads-config'] });
      void queryClient.invalidateQueries({ queryKey: ['site-config'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-cache'] });
      toast.success('Publicités & Smartlink enregistrés et propagés aux navigateurs');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Enregistrement impossible');
    },
  });

  function toggleAdminPreviewGuest(next: boolean) {
    setAdminSmartlinkPreviewEnabled(next);
    setAdminPreviewGuest(next);
    void queryClient.invalidateQueries({ queryKey: ['ads-config'] });
    toast.success(
      next
        ? 'Mode test visiteur activé sur ce navigateur : ouvrez un film ou une série pour tester le Smartlink.'
        : 'Mode test visiteur désactivé.'
    );
  }

  function handleResetClicks() {
    clearSmartlinkTestStorage();
    setPreviewStep(1);
    setDlPreviewSteps({ uqload: 1, playmogo: 1 });
    setLastDlArmed(null);
    toast.success('Compteurs Smartlink (1/2) réinitialisés pour ce navigateur.');
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    saveMutation.mutate({
      ...draft,
      smartlink: {
        ...draft.smartlink,
        url: draft.smartlink.url.trim(),
      },
      downloadSmartlink: {
        ...draft.downloadSmartlink,
        url: draft.downloadSmartlink.url.trim(),
      },
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Header & Master Switches */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
              <Megaphone className="size-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-foreground">
                Système Publicitaire, Balises & Smartlink
              </h2>
              <p className="text-xs text-muted-foreground">
                Injectez des balises <code className="font-mono text-primary">&lt;head&gt;</code> /{' '}
                <code className="font-mono text-primary">&lt;/body&gt;</code> et activez le
                Smartlink en 2 clics au lancement des vidéos.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasUnsavedChanges && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-400">
                <AlertTriangle className="size-3.5" />
                <span>Modifications non enregistrées</span>
              </span>
            )}
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="size-4" />
              <span>{saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer la configuration'}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="flex items-start gap-3 rounded-lg border border-border bg-background/60 p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="mt-1 size-4 accent-primary"
            />
            <div>
              <span className="block text-sm font-semibold text-foreground">
                Activer l’injection des balises publicitaires
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Diffuse les scripts &lt;head&gt; et &lt;/body&gt; selon l’audience ci-contre.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 rounded-lg border border-border bg-background/60 p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.excludeAdminRoutes}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, excludeAdminRoutes: e.target.checked }))
              }
              className="mt-1 size-4 accent-primary"
            />
            <div>
              <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Shield className="size-3.5 text-emerald-400" />
                <span>Protéger /admin et /setup (Recommandé)</span>
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                N’injecte jamais de scripts tiers ni de Smartlink dans la console d’administration.
              </span>
            </div>
          </label>
        </div>

        <label className="block text-sm">
          <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
            Audience des scripts &lt;head&gt; et &lt;/body&gt;
          </span>
          <select
            value={draft.audience}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, audience: e.target.value as AdsAudienceRule }))
            }
            className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
          >
            {AUDIENCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted-foreground">
            {AUDIENCE_OPTIONS.find((o) => o.value === draft.audience)?.hint}
          </span>
        </label>
      </section>

      {/* Head & Body Tag Editors */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Code2 className="size-4 text-primary" />
              <h3 className="font-display text-base font-semibold text-foreground">
                Code dans <code className="font-mono text-primary">&lt;head&gt;</code>
              </h3>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={draft.headEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, headEnabled: e.target.checked }))
                }
                className="size-4 accent-primary"
              />
              <span>Activer</span>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            Idéal pour balises de vérification (<code className="font-mono">&lt;meta&gt;</code>),
            AdSense, Monetag ou scripts globaux à charger dans l’en-tête.
          </p>
          <textarea
            rows={8}
            value={draft.headCode}
            onChange={(e) => setDraft((prev) => ({ ...prev, headCode: e.target.value }))}
            placeholder={'<meta name="monetag" content="..." />\n<script async src="https://..."></script>'}
            spellCheck={false}
            className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
          />
          <p className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
            {draft.headCode.length.toLocaleString('fr-FR')} / 50 000 caractères
          </p>
        </section>

        <section className="rounded-xl border border-border bg-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Code2 className="size-4 text-primary" />
              <h3 className="font-display text-base font-semibold text-foreground">
                Code avant fermeture <code className="font-mono text-primary">&lt;/body&gt;</code>
              </h3>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={draft.bodyEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, bodyEnabled: e.target.checked }))
                }
                className="size-4 accent-primary"
              />
              <span>Activer</span>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            Idéal pour Popunder, Social Bar, scripts bannière ou trackers chargés en fin de page.
          </p>
          <textarea
            rows={8}
            value={draft.bodyCode}
            onChange={(e) => setDraft((prev) => ({ ...prev, bodyCode: e.target.value }))}
            placeholder={'<script src="https://exemple.com/social-bar.js" async></script>'}
            spellCheck={false}
            className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
          />
          <p className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
            {draft.bodyCode.length.toLocaleString('fr-FR')} / 50 000 caractères
          </p>
        </section>
      </div>

      {/* Smartlink 2-Click Video Gate */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-semibold text-foreground">
                Smartlink au lancement des vidéos (Règle des 2 clics)
              </h3>
              {savedConfig?.smartlink.enabled && savedConfig?.smartlink.url ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                  <CheckCircle2 className="size-3" />
                  <span>Actif sur le site</span>
                </span>
              ) : (
                <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Inactif
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Avertit le visiteur avant de lancer la lecture : le 1er clic sur « Regarder » ouvre
              l’onglet publicitaire Smartlink, et le 2e clic démarre immédiatement la vidéo.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={draft.smartlink.enabled}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  smartlink: { ...prev.smartlink, enabled: e.target.checked },
                }))
              }
              className="size-4 accent-primary"
            />
            <span>Activer le Smartlink</span>
          </label>
        </div>

        {/* Admin Testing & Audience Clarification */}
        <div className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 text-xs">
            <p className="font-semibold text-foreground flex items-center gap-1.5">
              <Eye className="size-3.5 text-amber-400" />
              <span>Pourquoi je ne le vois pas en étant connecté Admin ?</span>
            </p>
            <p className="text-muted-foreground">
              Avec le ciblage « Visiteurs + Membres gratuits », les administrateurs et abonnés Pro
              sont automatiquement exclus. Activez le mode test visiteur ci-contre pour simuler un
              visiteur dans ce navigateur après avoir enregistré.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => toggleAdminPreviewGuest(!adminPreviewGuest)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                adminPreviewGuest
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                  : 'border-border bg-background text-foreground hover:bg-accent'
              }`}
            >
              <Eye className="size-3.5" />
              <span>{adminPreviewGuest ? 'Test visiteur actif' : 'Tester en visiteur'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetClicks}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground whitespace-nowrap"
            >
              <RotateCcw className="size-3" />
              <span>Réinitialiser 1/2</span>
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-sm md:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              URL du Smartlink (https://...)
            </span>
            <input
              type="text"
              inputMode="url"
              value={draft.smartlink.url}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  smartlink: { ...prev.smartlink, url: e.target.value },
                }))
              }
              placeholder="https://votre-regie-pub.com/smartlink/..."
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Qui doit passer par le Smartlink ?
            </span>
            <select
              value={draft.smartlink.audience}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  smartlink: {
                    ...prev.smartlink,
                    audience: e.target.value as AdsAudienceRule,
                  },
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              {AUDIENCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Fréquence d’ouverture
              </span>
              <select
                value={draft.smartlink.triggerMode}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    smartlink: {
                      ...prev.smartlink,
                      triggerMode: e.target.value as SmartlinkTriggerMode,
                    },
                  }))
                }
                className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                {TRIGGER_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Délai (minutes)
              </span>
              <input
                type="number"
                min={1}
                max={1440}
                disabled={draft.smartlink.triggerMode !== 'cooldown_minutes'}
                value={draft.smartlink.cooldownMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    smartlink: {
                      ...prev.smartlink,
                      cooldownMinutes: Math.max(1, Number(e.target.value) || 15),
                    },
                  }))
                }
                className="w-full rounded-lg border border-input bg-background px-3 py-2.5 font-mono text-sm text-foreground tabular-nums disabled:opacity-50 focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          <label className="block text-sm">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Titre de l’avertissement utilisateur
            </span>
            <input
              type="text"
              maxLength={140}
              value={draft.smartlink.noticeTitle}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  smartlink: { ...prev.smartlink, noticeTitle: e.target.value },
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Libellé du 2e clic (bouton prêt à jouer)
            </span>
            <input
              type="text"
              maxLength={80}
              value={draft.smartlink.secondClickLabel}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  smartlink: { ...prev.smartlink, secondClickLabel: e.target.value },
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block text-sm md:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Message d’avertissement affiché sous le bouton Regarder
            </span>
            <textarea
              rows={2}
              maxLength={450}
              value={draft.smartlink.noticeMessage}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  smartlink: { ...prev.smartlink, noticeMessage: e.target.value },
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>
        </div>

        {/* Live 2-Click Interactive Preview */}
        <div className="rounded-xl border border-border bg-background/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Aperçu du compteur sur le bouton Play (sans popup)
            </span>
            <button
              type="button"
              onClick={() => setPreviewStep(1)}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <RotateCcw className="size-3" />
              <span>Réinitialiser le test</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (previewStep === 1) {
                  setPreviewStep(2);
                } else {
                  toast.success('2e clic : la vidéo se lance immédiatement !');
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap"
            >
              <Play className="size-4 fill-current" />
              <span>
                {previewStep === 1
                  ? 'Regarder maintenant'
                  : draft.smartlink.secondClickLabel || 'Lancer la vidéo'}
              </span>
              <span className="tabular-nums">
                {previewStep === 1 ? '1/2' : '2/2'}
              </span>
            </button>

            {previewStep === 2 && draft.smartlink.url && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <ExternalLink className="size-3.5 text-primary" />
                <span>Onglet pub ouvert discrètement : {draft.smartlink.url.slice(0, 48)}</span>
              </span>
            )}
          </div>

          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            {previewStep === 1 ? (
              <>
                <Info className="size-3.5 shrink-0 text-amber-400" />
                <span>{draft.smartlink.noticeMessage}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                <span>
                  L’écran reste sur la page streaming — le compteur sur le bouton passe à{' '}
                  <strong className="text-foreground">2/2</strong> pour lancer le film ou l’épisode.
                </span>
              </>
            )}
          </p>
        </div>
      </section>

      {/* Smartlink Ads before Providers Download */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
              <Download className="size-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-semibold text-foreground">
                  Smartlink Ads avant Providers Download
                </h3>
                {savedConfig?.downloadSmartlink?.enabled && savedConfig?.downloadSmartlink?.url ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                    <CheckCircle2 className="size-3" />
                    <span>Actif sur le site</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    Inactif
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Ouvre un onglet publicitaire Smartlink avant l’ouverture des liens directs{' '}
                <strong className="text-foreground">Providers Download</strong> (uqload, playmogo, etc.) pour les films et épisodes. Les liens 1fichier restent protégés par Link Protect.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={draft.downloadSmartlink.enabled}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  downloadSmartlink: { ...prev.downloadSmartlink, enabled: e.target.checked },
                }))
              }
              className="size-4 accent-primary"
            />
            <span>Activer avant Providers Download</span>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="download-smartlink-url"
                className="text-xs font-medium text-muted-foreground"
              >
                URL du Smartlink Providers Download (https://...)
              </label>
              {draft.smartlink.url.trim() && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      downloadSmartlink: {
                        ...prev.downloadSmartlink,
                        url: prev.smartlink.url,
                      },
                    }))
                  }
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Copier l’URL du Smartlink vidéo
                </button>
              )}
            </div>
            <input
              id="download-smartlink-url"
              type="text"
              inputMode="url"
              value={draft.downloadSmartlink.url}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  downloadSmartlink: { ...prev.downloadSmartlink, url: e.target.value },
                }))
              }
              placeholder="https://votre-regie-pub.com/smartlink-download/..."
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          <label className="block text-sm">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Audience ciblée (Providers Download)
            </span>
            <select
              value={draft.downloadSmartlink.audience}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  downloadSmartlink: {
                    ...prev.downloadSmartlink,
                    audience: e.target.value as AdsAudienceRule,
                  },
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              {AUDIENCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Fréquence d’ouverture
              </span>
              <select
                value={draft.downloadSmartlink.triggerMode}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    downloadSmartlink: {
                      ...prev.downloadSmartlink,
                      triggerMode: e.target.value as SmartlinkTriggerMode,
                    },
                  }))
                }
                className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                {DOWNLOAD_TRIGGER_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Délai (minutes)
              </span>
              <input
                type="number"
                min={1}
                max={1440}
                disabled={draft.downloadSmartlink.triggerMode !== 'cooldown_minutes'}
                value={draft.downloadSmartlink.cooldownMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    downloadSmartlink: {
                      ...prev.downloadSmartlink,
                      cooldownMinutes: Math.max(1, Number(e.target.value) || 15),
                    },
                  }))
                }
                className="w-full rounded-lg border border-input bg-background px-3 py-2.5 font-mono text-sm text-foreground tabular-nums disabled:opacity-50 focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          <label className="block text-sm md:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Titre du popup d’alerte (Providers Download)
            </span>
            <input
              type="text"
              maxLength={120}
              value={draft.downloadSmartlink.noticeTitle}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  downloadSmartlink: {
                    ...prev.downloadSmartlink,
                    noticeTitle: e.target.value,
                  },
                }))
              }
              placeholder="Téléchargement direct gratuit"
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block text-sm md:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Instructions affichées dans le popup (Providers Download)
            </span>
            <textarea
              rows={2}
              maxLength={450}
              value={draft.downloadSmartlink.noticeMessage}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  downloadSmartlink: {
                    ...prev.downloadSmartlink,
                    noticeMessage: e.target.value,
                  },
                }))
              }
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Libellé du bouton 1er clic (avec compteur 1/2)
            </span>
            <input
              type="text"
              maxLength={80}
              value={draft.downloadSmartlink.firstClickLabel}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  downloadSmartlink: {
                    ...prev.downloadSmartlink,
                    firstClickLabel: e.target.value,
                  },
                }))
              }
              placeholder="Continuer vers le lien"
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Libellé du bouton 2e clic (avec compteur 2/2)
            </span>
            <input
              type="text"
              maxLength={80}
              value={draft.downloadSmartlink.secondClickLabel}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  downloadSmartlink: {
                    ...prev.downloadSmartlink,
                    secondClickLabel: e.target.value,
                  },
                }))
              }
              placeholder="Télécharger maintenant"
              className="w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>
        </div>

        {/* Live Preview for Providers Download Popup (counter inside alert popup) */}
        <div className="rounded-xl border border-border bg-background/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Aperçu du popup Providers Download (compteur 1/2 → 2/2 dans le popup)
            </span>
            <button
              type="button"
              onClick={() => {
                setDlPreviewSteps({ uqload: 1, playmogo: 1 });
                setLastDlArmed(null);
                setDlPreviewModalProvider(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <RotateCcw className="size-3" />
              <span>Réinitialiser le test</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {(['uqload', 'playmogo'] as const).map((provider) => {
              const step = dlPreviewSteps[provider] ?? 1;
              return (
                <button
                  key={provider}
                  type="button"
                  onClick={() => {
                    if (step === 1) {
                      setDlPreviewModalProvider(provider);
                    } else {
                      toast.success(`Lien ${provider} déjà débloqué : ouverture directe !`);
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-4 py-2.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/70 hover:bg-accent whitespace-nowrap"
                >
                  <Download className="size-3.5 shrink-0 text-primary" />
                  <span>{provider}</span>
                  <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                    VFQ
                  </span>
                  <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                </button>
              );
            })}

            {lastDlArmed && draft.downloadSmartlink.url && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <ExternalLink className="size-3.5 text-primary" />
                <span>
                  Dernier onglet pub simulé pour {lastDlArmed} :{' '}
                  {draft.downloadSmartlink.url.slice(0, 42)}
                </span>
              </span>
            )}
          </div>

          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Info className="size-3.5 shrink-0 text-amber-400" />
            <span>
              Cliquez sur <strong>uqload</strong> ou <strong>playmogo</strong> ci-dessus pour ouvrir le popup d’alerte avec le bouton compteur.
            </span>
          </p>
        </div>

        {dlPreviewModalProvider && (() => {
          const modalStep = dlPreviewSteps[dlPreviewModalProvider] ?? 1;
          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="dl-smartlink-preview-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
              onClick={() => setDlPreviewModalProvider(null)}
            >
              <div
                className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                      <Download className="size-5" />
                    </div>
                    <div className="space-y-1">
                      <h3
                        id="dl-smartlink-preview-title"
                        className="font-display text-base font-bold text-foreground"
                      >
                        {draft.downloadSmartlink.noticeTitle || 'Téléchargement direct gratuit'}
                      </h3>
                      <p className="text-xs font-medium capitalize text-primary">
                        Aperçu · {dlPreviewModalProvider} (VFQ)
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Fermer l’aperçu"
                    onClick={() => setDlPreviewModalProvider(null)}
                    className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {draft.downloadSmartlink.noticeMessage ||
                    'Le 1er clic ouvre un onglet publicitaire pour soutenir le site. Cliquez une deuxième fois pour ouvrir le lien.'}
                </p>

                {modalStep === 2 && (
                  <p className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
                    <CheckCircle2 className="size-3.5 shrink-0" />
                    <span>Onglet publicitaire ouvert — cliquez sur le bouton 2/2 pour télécharger.</span>
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDlPreviewModalProvider(null)}
                    className="cursor-pointer rounded-lg border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    Fermer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (modalStep === 1) {
                        setDlPreviewSteps((prev) => ({
                          ...prev,
                          [dlPreviewModalProvider]: 2,
                        }));
                        setLastDlArmed(dlPreviewModalProvider);
                      } else {
                        toast.success(
                          `2e clic : le lien ${dlPreviewModalProvider} s’ouvre et le téléchargement est comptabilisé 1 seule fois !`
                        );
                        setDlPreviewModalProvider(null);
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                  >
                    {modalStep === 1 ? (
                      <ExternalLink className="size-3.5 shrink-0" />
                    ) : (
                      <Download className="size-3.5 shrink-0" />
                    )}
                    <span>
                      {modalStep === 1
                        ? draft.downloadSmartlink.firstClickLabel || 'Continuer vers le lien'
                        : draft.downloadSmartlink.secondClickLabel || 'Télécharger maintenant'}
                    </span>
                    <span className="rounded bg-black/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums">
                      {modalStep === 1 ? '1/2' : '2/2'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
          {hasUnsavedChanges && (
            <span className="text-xs font-medium text-amber-400">
              Pensez à enregistrer pour appliquer vos réglages Smartlink
            </span>
          )}
          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="size-4" />
            <span>{saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer la configuration'}</span>
          </button>
        </div>
      </section>
    </form>
  );
}
