import { useEffect, useState } from 'react';
import { useSiteConfig } from '../lib/siteConfig';
import {
  parseBrandWordmarkSegments,
  stripBrandWordmarkTags,
  type SiteLogoMode,
} from '../shared/types';

export const LOGO_HEIGHT_CLASS_MAP: Record<number, string> = {
  24: 'h-6',
  28: 'h-7',
  32: 'h-8',
  36: 'h-9',
  40: 'h-10',
  44: 'h-11',
  48: 'h-12',
  56: 'h-14',
};

export const ALLOWED_LOGO_HEIGHT_OPTIONS = [24, 28, 32, 36, 40, 44, 48, 56] as const;

export function resolveLogoHeightClass(height?: number): string {
  if (!height || !Number.isFinite(height)) return LOGO_HEIGHT_CLASS_MAP[32];
  if (LOGO_HEIGHT_CLASS_MAP[height]) return LOGO_HEIGHT_CLASS_MAP[height];
  let best = 32;
  let minDiff = Infinity;
  for (const h of ALLOWED_LOGO_HEIGHT_OPTIONS) {
    const diff = Math.abs(height - h);
    if (diff < minDiff) {
      minDiff = diff;
      best = h;
    }
  }
  return LOGO_HEIGHT_CLASS_MAP[best];
}

function renderBrandWordmark(text: string) {
  const segments = parseBrandWordmarkSegments(text);
  return segments.map((seg, idx) =>
    seg.accent ? (
      <span key={idx} className="text-primary">
        {seg.text}
      </span>
    ) : (
      <span key={idx}>{seg.text}</span>
    )
  );
}

export function BrandLogo({
  mode,
  text,
  imageUrl,
  height,
  textClassName = '',
}: {
  mode?: SiteLogoMode;
  text?: string;
  imageUrl?: string;
  height?: number;
  textClassName?: string;
}) {
  const siteConfig = useSiteConfig();
  const resolvedMode = mode ?? siteConfig.logoMode ?? 'text';
  const resolvedText = (text ?? siteConfig.logoText ?? siteConfig.siteName ?? 'StreamWall').trim() || 'StreamWall';
  const resolvedUrl = (imageUrl ?? siteConfig.logoUrl ?? '').trim();
  const resolvedHeight = height ?? siteConfig.logoHeight ?? 32;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (resolvedMode === 'image' && resolvedUrl && !imgFailed) {
    const heightClass = resolveLogoHeightClass(resolvedHeight);
    return (
      <img
        src={resolvedUrl}
        alt={stripBrandWordmarkTags(resolvedText)}
        onError={() => setImgFailed(true)}
        className={`${heightClass} w-auto max-w-[180px] sm:max-w-[240px] object-contain shrink-0`}
      />
    );
  }

  return <span className={textClassName}>{renderBrandWordmark(resolvedText)}</span>;
}
