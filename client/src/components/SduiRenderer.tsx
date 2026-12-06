import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Info,
  Sparkles,
  X,
} from 'lucide-react';
import { useControlPlane, type SduiComponent, type SduiComponentProps } from '../lib/controlPlane';

interface SduiRendererProps {
  components: SduiComponent[];
  onNavigate?: (target: string) => void;
  className?: string;
}

function str(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function num(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export const SduiRenderer: React.FC<SduiRendererProps> = ({
  components,
  onNavigate,
  className = '',
}) => {
  const { platform, isFeatureEnabled } = useControlPlane();
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());

  if (!Array.isArray(components) || components.length === 0) {
    return null;
  }

  const triggerPropsAction = (props: SduiComponentProps) => {
    if (props.actionTab && onNavigate) {
      onNavigate(props.actionTab);
      return;
    }
    if (props.actionUrl) {
      try {
        const parsed = new URL(props.actionUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
        }
      } catch {
        // Ignore invalid URLs
      }
    }
  };

  const renderNode = (node: SduiComponent): React.ReactNode => {
    if (!node || node.visible === false || dismissedIds.has(node.id)) return null;
    if (node.featureFlag && !isFeatureEnabled(node.featureFlag, false)) return null;
    if (Array.isArray(node.platforms) && node.platforms.length > 0 && !node.platforms.includes('all') && !node.platforms.includes(platform)) {
      return null;
    }

    const p: SduiComponentProps = node.props || {};
    const label = str(p.label);

    switch (node.type) {
      case 'banner': {
        return (
          <div
            key={node.id}
            className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-zinc-900 via-zinc-900 to-zinc-950 p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {p.title && <h3 className="text-base font-bold text-white">{p.title}</h3>}
                {p.subtitle && <p className="mt-1 text-xs text-zinc-400">{p.subtitle}</p>}
                {p.body && <p className="mt-1 text-xs text-zinc-300">{p.body}</p>}
              </div>
              <button
                type="button"
                onClick={() => setDismissedIds((prev) => new Set(prev).add(node.id))}
                className="rounded-full p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                aria-label="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {label && (
              <button
                type="button"
                onClick={() => triggerPropsAction(p)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                {label}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      }

      case 'announcement': {
        const tone = p.tone || 'emerald';
        const styles =
          tone === 'amber'
            ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
            : tone === 'emerald'
            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
            : 'border-zinc-700 bg-zinc-900 text-zinc-200';
        const Icon = tone === 'amber' ? AlertTriangle : Info;
        return (
          <div key={node.id} className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${styles}`}>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              {p.title && <div className="font-semibold">{p.title}</div>}
              {(p.body || p.subtitle) && <div className="opacity-90">{p.body || p.subtitle}</div>}
            </div>
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => new Set(prev).add(node.id))}
              className="rounded p-0.5 opacity-70 hover:opacity-100"
              aria-label="Close announcement"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      }

      case 'promo':
      case 'card':
      case 'feature_entry':
      case 'profile_info': {
        return (
          <div
            key={node.id}
            className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-3.5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {node.type === 'promo' && <Sparkles className="h-3.5 w-3.5 text-emerald-400" />}
                {p.title && <div className="text-sm font-semibold text-white">{p.title}</div>}
              </div>
              {(p.subtitle || p.body) && <div className="mt-0.5 text-xs text-zinc-400">{p.subtitle || p.body}</div>}
            </div>
            {label && (
              <button
                type="button"
                onClick={() => triggerPropsAction(p)}
                className="shrink-0 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                {label}
              </button>
            )}
          </div>
        );
      }

      case 'section': {
        return (
          <div key={node.id} className="flex items-baseline justify-between px-1 pt-2">
            <h4 className="text-sm font-bold tracking-tight text-white">{str(p.title)}</h4>
            {p.subtitle && <span className="text-xs text-zinc-400">{p.subtitle}</span>}
          </div>
        );
      }

      case 'text': {
        return (
          <div key={node.id} className="px-1 text-xs text-zinc-300">
            {p.title && <div className="font-semibold text-white">{p.title}</div>}
            {(p.body || p.subtitle) && <p className="mt-0.5">{p.body || p.subtitle}</p>}
          </div>
        );
      }

      case 'button': {
        return (
          <button
            key={node.id}
            type="button"
            onClick={() => triggerPropsAction(p)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
          >
            <span>{label || str(p.title, 'Continue')}</span>
            {p.actionUrl ? <ExternalLink className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
          </button>
        );
      }

      case 'spacer': {
        const height = Math.min(80, Math.max(4, num(p.height, 12)));
        return <div key={node.id} style={{ height }} aria-hidden="true" />;
      }

      case 'divider': {
        return <hr key={node.id} className="border-zinc-800/80" />;
      }

      case 'image': {
        const imageUrl = str(p.imageUrl);
        if (!imageUrl || (!imageUrl.startsWith('https://') && !imageUrl.startsWith('http://'))) {
          return null;
        }
        return (
          <div
            key={node.id}
            onClick={() => triggerPropsAction(p)}
            className="cursor-pointer overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900"
          >
            <img src={imageUrl} alt={str(p.title, 'Featured')} className="h-40 w-full object-cover" loading="lazy" />
            {(p.title || p.subtitle) && (
              <div className="p-3">
                {p.title && <div className="text-sm font-semibold text-white">{p.title}</div>}
                {p.subtitle && <div className="mt-0.5 text-xs text-zinc-400">{p.subtitle}</div>}
              </div>
            )}
          </div>
        );
      }

      case 'list':
      case 'carousel': {
        const items = Array.isArray(p.items) ? p.items : [];
        return (
          <div key={node.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3">
            {p.title && <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">{p.title}</div>}
            <div className={node.type === 'carousel' ? 'flex gap-2.5 overflow-x-auto pb-1' : 'space-y-2'}>
              {items.map((item, idx) => (
                <div
                  key={item.id || idx}
                  onClick={() => item.actionTab && onNavigate?.(item.actionTab)}
                  className="min-w-[160px] cursor-pointer rounded-xl border border-zinc-800 bg-zinc-950/70 p-2.5"
                >
                  <div className="text-xs font-semibold text-white">{item.title}</div>
                  {item.subtitle && <div className="mt-0.5 text-[11px] text-zinc-400">{item.subtitle}</div>}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'empty_state': {
        return (
          <div key={node.id} className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center">
            <div className="text-sm font-semibold text-zinc-200">{str(p.title, 'Nothing here yet')}</div>
            {p.subtitle && <div className="mt-1 text-xs text-zinc-400">{p.subtitle}</div>}
          </div>
        );
      }

      default:
        // Graceful fallback: ignore unknown component types from newer server schemas
        return null;
    }
  };

  return <div className={`space-y-2.5 ${className}`}>{components.map((comp) => renderNode(comp))}</div>;
};
