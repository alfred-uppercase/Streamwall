import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, useAuth } from '../lib/client';

const HEAD_MARKER_ATTR = 'data-sw-ad-head';
const BODY_MARKER_ATTR = 'data-sw-ad-body';

function cloneWithExecutableScripts(node: Node, markerAttr: string): Node | null {
  if (node.nodeType === Node.COMMENT_NODE) {
    return null;
  }

  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    return text.trim() ? document.createTextNode(text) : null;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tagName = el.tagName.toLowerCase();

  if (tagName === 'script') {
    const script = document.createElement('script');
    for (const attr of Array.from(el.attributes)) {
      script.setAttribute(attr.name, attr.value);
    }
    if (!script.getAttribute('src') && el.textContent) {
      script.textContent = el.textContent;
    }
    script.setAttribute(markerAttr, '1');
    return script;
  }

  const clone = document.createElement(tagName);
  for (const attr of Array.from(el.attributes)) {
    clone.setAttribute(attr.name, attr.value);
  }
  clone.setAttribute(markerAttr, '1');

  for (const child of Array.from(el.childNodes)) {
    const builtChild = cloneWithExecutableScripts(child, markerAttr);
    if (builtChild) {
      clone.appendChild(builtChild);
    }
  }
  return clone;
}

function clearInjectedNodes(container: HTMLElement, markerAttr: string): void {
  const existing = container.querySelectorAll(`[${markerAttr}="1"]`);
  for (const node of Array.from(existing)) {
    node.parentNode?.removeChild(node);
  }
}

function injectHtmlFragment(
  container: HTMLElement,
  htmlCode: string,
  markerAttr: string
): void {
  const trimmed = htmlCode.trim();
  if (!trimmed) return;

  const tpl = document.createElement('template');
  tpl.innerHTML = trimmed;

  const fragment = document.createDocumentFragment();
  for (const child of Array.from(tpl.content.childNodes)) {
    const cloned = cloneWithExecutableScripts(child, markerAttr);
    if (cloned) {
      if (cloned.nodeType === Node.TEXT_NODE) {
        const wrapper = document.createElement('span');
        wrapper.setAttribute(markerAttr, '1');
        wrapper.appendChild(cloned);
        fragment.appendChild(wrapper);
      } else {
        fragment.appendChild(cloned);
      }
    }
  }

  container.appendChild(fragment);
}

export function AdTagsManager() {
  const { pathname } = useLocation();
  const { user, loading: authLoading, isMember, isPro, isAdmin } = useAuth();
  const appliedSignatureRef = useRef<string>('');

  const adsQuery = useQuery({
    queryKey: [
      'ads-config',
      isMember ? (user?.id ?? 'member') : 'guest',
      isPro ? 'pro' : 'std',
      isAdmin ? 'admin' : 'user',
    ],
    queryFn: () => api.adsConfig(),
    enabled: !authLoading,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const data = adsQuery.data;
  const isAdminOrSetupRoute = pathname.startsWith('/admin') || pathname.startsWith('/setup');
  const blockedByAdminRoute = Boolean(data?.excludeAdminRoutes !== false && isAdminOrSetupRoute);

  const shouldInjectHead = Boolean(
    data && data.enabled && !blockedByAdminRoute && data.headEnabled && data.headCode.trim()
  );
  const shouldInjectBody = Boolean(
    data && data.enabled && !blockedByAdminRoute && data.bodyEnabled && data.bodyCode.trim()
  );

  const headSnippet = shouldInjectHead ? data!.headCode : '';
  const bodySnippet = shouldInjectBody ? data!.bodyCode : '';
  const nextSignature = `${shouldInjectHead ? headSnippet : ''}::${shouldInjectBody ? bodySnippet : ''}`;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (appliedSignatureRef.current === nextSignature) return;
    appliedSignatureRef.current = nextSignature;

    clearInjectedNodes(document.head, HEAD_MARKER_ATTR);
    clearInjectedNodes(document.body, BODY_MARKER_ATTR);

    if (headSnippet) {
      try {
        injectHtmlFragment(document.head, headSnippet, HEAD_MARKER_ATTR);
      } catch {
        // Ignore malformed ad HTML gracefully
      }
    }

    if (bodySnippet) {
      try {
        injectHtmlFragment(document.body, bodySnippet, BODY_MARKER_ATTR);
      } catch {
        // Ignore malformed ad HTML gracefully
      }
    }
  }, [nextSignature, headSnippet, bodySnippet]);

  useEffect(() => {
    return () => {
      if (typeof document === 'undefined') return;
      clearInjectedNodes(document.head, HEAD_MARKER_ATTR);
      clearInjectedNodes(document.body, BODY_MARKER_ATTR);
      appliedSignatureRef.current = '';
    };
  }, []);

  return null;
}
