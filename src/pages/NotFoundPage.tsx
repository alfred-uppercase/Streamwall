import React from 'react';
import { Link } from 'react-router-dom';
import { Compass, Film, Home, MessageSquare } from 'lucide-react';
import { useDocumentTitle, useSiteConfig } from '../lib/siteConfig';

export function NotFoundPage() {
  const { siteName } = useSiteConfig();
  useDocumentTitle('Page introuvable (404)', {
    description: `La page demandée n'existe pas ou a été déplacée sur ${siteName}. Retournez à l'accueil ou explorez le catalogue.`,
    noIndex: true,
  });

  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-3xl flex-col items-center justify-center px-4 py-16 text-center sm:px-6">
      <div className="relative mb-6 flex flex-col items-center">
        <div className="mb-4 grid size-16 place-items-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
          <Film className="size-8" />
        </div>
        <span className="font-display text-7xl font-bold tracking-tight text-foreground sm:text-8xl">
          4<span className="text-primary">0</span>4
        </span>
      </div>

      <h1 className="font-display text-2xl font-bold text-foreground sm:text-3xl">
        Page introuvable
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
        Ce lien ne mène à aucun film, série ou rubrique disponible sur {siteName}. Il a peut-être été déplacé ou supprimé.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
        >
          <Home className="size-4" />
          <span>Retour à l’accueil</span>
        </Link>
        <Link
          to="/catalogue"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          <Compass className="size-4" />
          <span>Explorer le catalogue</span>
        </Link>
        <Link
          to="/demandes"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card/60 px-5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <MessageSquare className="size-4" />
          <span>Demander un titre</span>
        </Link>
      </div>
    </main>
  );
}
