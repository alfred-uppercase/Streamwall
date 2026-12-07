import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Rocket,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, useAuth } from '../lib/client';
import { useDocumentTitle } from '../lib/siteConfig';
import type { SupabaseTestReport } from '../shared/types';

export function SetupPage() {
  useDocumentTitle('Configuration initiale');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { isAdmin, setSession } = useAuth();

  const previewMode = searchParams.get('preview') === '1';

  const statusQuery = useQuery({
    queryKey: ['setup-status'],
    queryFn: () => api.setupStatus(),
    staleTime: 10_000,
  });

  const [step, setStep] = useState<1 | 2>(1);
  const [authMode, setAuthMode] = useState<'local' | 'supabase'>('local');
  const [sbUrl, setSbUrl] = useState('');
  const [sbAnonKey, setSbAnonKey] = useState('');
  const [sbServiceKey, setSbServiceKey] = useState('');
  const [sbTestReport, setSbTestReport] = useState<SupabaseTestReport | null>(null);

  const [siteName, setSiteName] = useState('StreamWall');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const testSbMutation = useMutation({
    mutationFn: () =>
      api.setupTestSupabase({
        url: sbUrl.trim(),
        anonKey: sbAnonKey.trim(),
        serviceRoleKey: sbServiceKey.trim() || undefined,
      }),
    onSuccess: ({ report }) => {
      setSbTestReport(report);
      if (report.ok) toast.success(report.message);
      else toast.error(report.message);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Test Supabase impossible');
    },
  });

  const completeMutation = useMutation({
    mutationFn: () =>
      api.setupComplete({
        siteName: siteName.trim() || 'StreamWall',
        authMode,
        ...(authMode === 'supabase'
          ? {
              supabaseUrl: sbUrl.trim(),
              supabaseAnonKey: sbAnonKey.trim(),
              supabaseServiceRoleKey: sbServiceKey.trim() || undefined,
            }
          : {}),
        username: username.trim(),
        email: email.trim().toLowerCase(),
        password,
      }),
    onSuccess: async (res) => {
      setSession(res.token, res.user);
      await queryClient.invalidateQueries({ queryKey: ['site-config'] });
      await queryClient.invalidateQueries({ queryKey: ['setup-status'] });
      toast.success('Installation terminée ! Bienvenue dans la console d’administration.');
      navigate(res.redirectTo || '/admin?tab=api', { replace: true });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Impossible de finaliser l’installation.');
    },
  });

  const setupRequired = statusQuery.data?.setupRequired;

  if (statusQuery.isLoading) {
    return (
      <main className="mx-auto flex min-h-[70vh] max-w-2xl items-center justify-center px-4 py-12">
        <div className="rounded-xl border border-border bg-card px-6 py-8 text-center text-sm text-muted-foreground">
          Vérification de l’état d’installation…
        </div>
      </main>
    );
  }

  if (setupRequired === false && !(previewMode && isAdmin)) {
    return (
      <main className="mx-auto flex min-h-[70vh] max-w-xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-2xl border border-border bg-card p-6 text-center space-y-4">
          <CheckCircle2 className="mx-auto size-10 text-emerald-400" />
          <h1 className="font-display text-2xl font-bold text-foreground">
            Application déjà installée
          </h1>
          <p className="text-sm text-muted-foreground">
            La configuration initiale a déjà été effectuée sur ce serveur. Connectez-vous avec votre compte administrateur pour modifier les paramètres.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate(isAdmin ? '/admin' : '/auth', { replace: true })}
              className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90"
            >
              {isAdmin ? 'Ouvrir la console Admin' : 'Se connecter'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/', { replace: true })}
              className="rounded-lg border border-border bg-background px-5 py-2.5 text-sm font-medium text-foreground hover:bg-accent"
            >
              Retour à l’accueil
            </button>
          </div>
        </div>
      </main>
    );
  }

  const handleNextStep = () => {
    if (authMode === 'supabase') {
      if (!sbUrl.trim() || !sbAnonKey.trim()) {
        toast.error('Renseignez SUPABASE_URL et SUPABASE_ANON_KEY ou choisissez le mode autonome SQLite.');
        return;
      }
    }
    setStep(2);
  };

  const handleCompleteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewMode && setupRequired === false) {
      toast.info('Mode aperçu : l’installation est déjà active sur ce serveur.');
      navigate('/admin?tab=api');
      return;
    }
    if (username.trim().length < 3) {
      toast.error('Le pseudo administrateur doit contenir au moins 3 caractères.');
      return;
    }
    if (!email.trim().includes('@')) {
      toast.error('Adresse email invalide.');
      return;
    }
    if (password.length < 8) {
      toast.error('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('La confirmation du mot de passe ne correspond pas.');
      return;
    }
    completeMutation.mutate();
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-2xl sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
              <Rocket className="size-3.5" />
              <span>Installation autonome · Premier lancement</span>
            </span>
            <h1 className="mt-3 font-display text-2xl font-bold text-foreground sm:text-3xl">
              Configuration initiale du serveur
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Configurez Supabase (optionnel), créez le premier compte administrateur et accédez directement à la console d’administration.
            </p>
          </div>
          {previewMode && isAdmin && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
            >
              Fermer l’aperçu
            </button>
          )}
        </div>

        {/* Stepper */}
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors ${
              step === 1
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <span
              className={`grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold ${
                step === 1 ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground border border-border'
              }`}
            >
              1
            </span>
            <span>
              <span className="block text-xs font-semibold">Base & Supabase</span>
              <span className="block text-[11px] opacity-80">
                {authMode === 'supabase' ? 'Supabase cloud' : 'SQLite autonome'}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (authMode === 'supabase' && (!sbUrl.trim() || !sbAnonKey.trim())) return;
              setStep(2);
            }}
            className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors ${
              step === 2
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <span
              className={`grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold ${
                step === 2 ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground border border-border'
              }`}
            >
              2
            </span>
            <span>
              <span className="block text-xs font-semibold">Compte Administrateur</span>
              <span className="block text-[11px] opacity-80">
                Nom du site & accès console
              </span>
            </span>
          </button>
        </div>

        {step === 1 ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAuthMode('local')}
                className={`rounded-xl border p-4 text-left transition-all ${
                  authMode === 'local'
                    ? 'border-primary bg-primary/10 ring-1 ring-primary'
                    : 'border-border bg-background/60 hover:border-border/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Database className="size-5 text-primary" />
                  <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                    Recommandé · 100% autonome
                  </span>
                </div>
                <h2 className="mt-3 font-display text-base font-semibold text-foreground">
                  SQLite Local + APIs PHP
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Aucune dépendance cloud requise. Tous les comptes, favoris, offres et réglages tournent directement sur le serveur. Vous pourrez connecter Supabase plus tard en administration.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setAuthMode('supabase')}
                className={`rounded-xl border p-4 text-left transition-all ${
                  authMode === 'supabase'
                    ? 'border-primary bg-primary/10 ring-1 ring-primary'
                    : 'border-border bg-background/60 hover:border-border/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <ShieldCheck className="size-5 text-primary" />
                  <span className="rounded border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    Optionnel
                  </span>
                </div>
                <h2 className="mt-3 font-display text-base font-semibold text-foreground">
                  Connecter Supabase
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Active l’authentification et le stockage membres Supabase avec bascule automatique sur SQLite en cas d’indisponibilité Supabase.
                </p>
              </button>
            </div>

            {authMode === 'supabase' && (
              <div className="space-y-4 rounded-xl border border-border bg-background/60 p-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-xs sm:col-span-2">
                    <span className="font-medium text-foreground">SUPABASE_URL *</span>
                    <input
                      type="url"
                      value={sbUrl}
                      onChange={(e) => setSbUrl(e.target.value)}
                      placeholder="https://votre-projet.supabase.co"
                      className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5 text-xs">
                    <span className="font-medium text-foreground">SUPABASE_ANON_KEY *</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={sbAnonKey}
                      onChange={(e) => setSbAnonKey(e.target.value)}
                      placeholder="eyJ... ou sb_publishable_..."
                      className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5 text-xs">
                    <span className="font-medium text-foreground">
                      SUPABASE_SERVICE_ROLE_KEY (recommandé)
                    </span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={sbServiceKey}
                      onChange={(e) => setSbServiceKey(e.target.value)}
                      placeholder="sb_secret_... (création admin auto)"
                      className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>
                </div>

                {sbTestReport && (
                  <div
                    className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                      sbTestReport.ok
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-red-500/30 bg-red-500/10 text-red-300'
                    }`}
                  >
                    <p className="font-semibold">{sbTestReport.message}</p>
                    <p className="mt-1 text-[11px] opacity-85">
                      Auth : {sbTestReport.authHealthOk ? 'OK' : 'Échec'} · PostgREST :{' '}
                      {sbTestReport.restOk ? 'OK' : 'Échec'} · Latence : {sbTestReport.latencyMs} ms
                    </p>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={testSbMutation.isPending || !sbUrl.trim() || !sbAnonKey.trim()}
                    onClick={() => testSbMutation.mutate()}
                    className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
                  >
                    <RefreshCw className={`size-3.5 ${testSbMutation.isPending ? 'animate-spin' : ''}`} />
                    <span>Tester Supabase</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleNextStep}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90"
              >
                <span>Étape suivante : Compte Administrateur</span>
                <ArrowRight className="size-4" />
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCompleteSubmit} className="space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              <p className="font-semibold text-emerald-300">
                Offre Gratuit activée automatiquement par défaut
              </p>
              <p className="mt-0.5 opacity-90">
                Une fois ce compte créé, vous serez connecté automatiquement et redirigé vers la console d’administration avec la liste complète des paramètres restants à remplir (APIs, TMDB, Emails, etc.).
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-foreground">Nom de votre site *</span>
                <input
                  required
                  maxLength={60}
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="StreamWall"
                  className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-foreground">Pseudo Administrateur *</span>
                <input
                  required
                  minLength={3}
                  maxLength={30}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5 text-xs sm:col-span-2">
                <span className="font-medium text-foreground">Email Administrateur *</span>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@votredomaine.com"
                  className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </label>

              <div className="space-y-1.5 text-xs">
                <label className="block font-medium text-foreground">
                  Mot de passe (min. 8 caractères) *
                </label>
                <div className="relative">
                  <input
                    required
                    minLength={8}
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 pr-10 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Masquer' : 'Afficher'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-foreground">Confirmer le mot de passe *</span>
                <input
                  required
                  minLength={8}
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-accent"
              >
                <ArrowLeft className="size-4" />
                <span>Retour</span>
              </button>

              <button
                type="submit"
                disabled={completeMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                <UserPlus className="size-4" />
                <span>
                  {completeMutation.isPending
                    ? 'Installation en cours…'
                    : 'Créer l’admin et ouvrir la console'}
                </span>
              </button>
            </div>

            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Lock className="size-3.5 shrink-0" />
              <span>
                Cet assistant se verrouille définitivement une fois le premier administrateur créé.
              </span>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
