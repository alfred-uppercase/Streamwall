import React, { createContext, useContext, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SiteConfig } from '../shared/types';
import { api } from './client';

const DEFAULT_SITE_CONFIG: SiteConfig = {
  siteName: 'StreamWall',
  faviconUrl: '/favicon.ico',
  logoMode: 'text',
  logoText: 'StreamWall',
  logoUrl: '',
  logoHeight: 32,
  showTopWeekPlays: true,
};

const SiteConfigContext = createContext<SiteConfig>(DEFAULT_SITE_CONFIG);

function syncDocumentFavicon(faviconUrl: string): void {
  if (typeof document === 'undefined') return;
  const href = faviconUrl.trim() || '/favicon.ico';
  const rels = ['icon', 'shortcut icon'];
  for (const rel of rels) {
    let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement('link');
      link.rel = rel;
      document.head.appendChild(link);
    }
    if (link.getAttribute('href') !== href) {
      link.setAttribute('href', href);
    }
  }
}

const DEFAULT_META_DESCRIPTION =
  "Découvrez films, séries et animes en streaming HD sur StreamWall. Catalogue enrichi, lecteur intégré, suivi d'épisodes et favoris personnalisés.";

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  if (el.getAttribute('content') !== content) {
    el.setAttribute('content', content);
  }
}

function upsertCanonical(href: string): void {
  if (typeof document === 'undefined') return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  if (link.getAttribute('href') !== href) {
    link.setAttribute('href', href);
  }
}

export function SiteConfigProvider({ children }: { children: React.ReactNode }) {
  const siteQuery = useQuery({
    queryKey: ['site-config'],
    queryFn: () => api.siteConfig(),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });

  const config = siteQuery.data ?? DEFAULT_SITE_CONFIG;

  useEffect(() => {
    syncDocumentFavicon(config.faviconUrl);
    const cleanSite = (config.siteName || 'StreamWall').trim();
    upsertMeta('property', 'og:site_name', cleanSite);
    upsertMeta('name', 'apple-mobile-web-app-title', cleanSite);
    if (typeof window !== 'undefined') {
      const absoluteOgImage = `${window.location.origin}/og-image.jpg`;
      upsertMeta('property', 'og:image', absoluteOgImage);
      upsertMeta('name', 'twitter:image', absoluteOgImage);
    }
  }, [config.faviconUrl, config.siteName]);

  return (
    <SiteConfigContext.Provider value={config}>{children}</SiteConfigContext.Provider>
  );
}

export function useSiteConfig(): SiteConfig {
  return useContext(SiteConfigContext);
}

export function useDocumentTitle(
  pageTitle?: string | null,
  options?: { description?: string; noIndex?: boolean }
): void {
  const { siteName } = useSiteConfig();
  const customDescription = options?.description;
  const noIndex = options?.noIndex ?? false;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const cleanSite = (siteName || 'StreamWall').trim();
    const cleanPage = pageTitle?.trim();
    const fullTitle = cleanPage
      ? `${cleanPage} — ${cleanSite}`
      : `${cleanSite} – Streaming Films, Séries & Animes HD`;
    const metaDesc = (customDescription || DEFAULT_META_DESCRIPTION)
      .replace(/StreamWall/g, cleanSite)
      .trim();

    document.title = fullTitle;
    upsertMeta('name', 'description', metaDesc);
    upsertMeta('property', 'og:title', fullTitle);
    upsertMeta('property', 'og:description', metaDesc);
    upsertMeta('name', 'twitter:title', fullTitle);
    upsertMeta('name', 'twitter:description', metaDesc);
    upsertMeta('name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow');

    if (typeof window !== 'undefined') {
      const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
      upsertMeta('property', 'og:url', canonicalUrl);
      upsertCanonical(canonicalUrl);
    }
  }, [pageTitle, siteName, customDescription, noIndex]);
}
