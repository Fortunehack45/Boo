import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  FlaskConical,
  Flag,
  History,
  Layers,
  LayoutTemplate,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Sliders,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { apiRequest, formatRelativeTime } from '../api';
import {
  DEFAULT_CLIENT_CONTROL_CONFIG,
  useControlPlane,
  type ControlConfig,
  type SduiComponent,
} from '../lib/controlPlane';
import { SduiRenderer } from './SduiRenderer';

type SubTab = 'overview' | 'config' | 'flags' | 'sdui' | 'segments' | 'schedules' | 'history';

interface FlagRow {
  id: string;
  flagKey: string;
  name: string;
  description: string;
  valueType: 'boolean' | 'string' | 'number' | 'json';
  defaultValue: unknown;
  enabled: boolean;
  rolloutPercentage: number;
  targeting: Record<string, unknown>;
  killSwitch: boolean;
  updatedAt: string;
}

interface SegmentRow {
  id: string;
  segmentKey: string;
  name: string;
  description: string;
  rules: Record<string, unknown>;
}

interface ExperimentRow {
  id: string;
  experimentKey: string;
  name: string;
  flagKey: string;
  variations: Array<{ key: string; weight: number }>;
  status: 'draft' | 'running' | 'paused' | 'completed';
  exposures: Record<string, number>;
}

interface ScheduleRow {
  id: string;
  resourceType: 'config' | 'ui_screen';
  resourceId: string;
  publishAt: string;
  status: string;
  createdBy: string;
}

interface ConfigRevision {
  id: string;
  revision: number;
  changeSummary: string;
  createdBy: string;
  createdAt: string;
}

interface AuditLogRow {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
}

export const ControlPlanePanel: React.FC = () => {
  const { refresh: refreshClientControl } = useControlPlane();
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Overview
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);

  // Config
  const [draftConfig, setDraftConfig] = useState<ControlConfig>(DEFAULT_CLIENT_CONTROL_CONFIG);
  const [publishedRevision, setPublishedRevision] = useState<number>(1);
  const [publishSummary, setPublishSummary] = useState('');
  const [revisions, setRevisions] = useState<ConfigRevision[]>([]);

  // Flags
  const [flags, setFlags] = useState<FlagRow[]>([]);
  const [newFlag, setNewFlag] = useState({
    flagKey: '',
    name: '',
    description: '',
    rolloutPercentage: 100,
    enabled: true,
    platform: '',
    city: '',
    verifiedOnly: false,
  });
  const [previewResult, setPreviewResult] = useState<string | null>(null);

  // SDUI
  const [screenKey, setScreenKey] = useState('home');
  const [screenTitle, setScreenTitle] = useState('Home Feed Surface');
  const [sduiComponents, setSduiComponents] = useState<SduiComponent[]>([]);
  const [sduiJsonText, setSduiJsonText] = useState('[]');

  // Segments & Experiments
  const [segments, setSegments] = useState<SegmentRow[]>([]);
  const [experiments, setExperiments] = useState<ExperimentRow[]>([]);
  const [newSeg, setNewSeg] = useState({ segmentKey: '', name: '', cities: '', verifiedOnly: false });
  const [newExp, setNewExp] = useState({ experimentKey: '', name: '', flagKey: '' });

  // Schedules
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [schedPublishAt, setSchedPublishAt] = useState('');

  // Audit
  const [audits, setAudits] = useState<AuditLogRow[]>([]);

  const showMsg = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice(null), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, cfg, flg, ui, seg, exp, sch, rev, aud] = await Promise.all([
        apiRequest<Record<string, unknown>>('/api/admin/control/overview'),
        apiRequest<{ draft: ControlConfig; publishedRevision: number }>('/api/admin/control/config'),
        apiRequest<{ flags: FlagRow[] }>('/api/admin/control/flags'),
        apiRequest<{ title: string; draftComponents: SduiComponent[] }>(`/api/admin/control/ui/${screenKey}`),
        apiRequest<{ segments: SegmentRow[] }>('/api/admin/control/segments'),
        apiRequest<{ experiments: ExperimentRow[] }>('/api/admin/control/experiments'),
        apiRequest<{ schedules: ScheduleRow[] }>('/api/admin/control/schedules'),
        apiRequest<{ revisions: ConfigRevision[] }>('/api/admin/control/config/revisions'),
        apiRequest<{ logs: AuditLogRow[] }>('/api/admin/control/audit-logs?limit=50'),
      ]);
      setOverview(ov);
      setDraftConfig({
        app: { ...DEFAULT_CLIENT_CONTROL_CONFIG.app, ...(cfg.draft?.app || {}) },
        ui: { ...DEFAULT_CLIENT_CONTROL_CONFIG.ui, ...(cfg.draft?.ui || {}) },
        behavior: { ...DEFAULT_CLIENT_CONTROL_CONFIG.behavior, ...(cfg.draft?.behavior || {}) },
        platforms: cfg.draft?.platforms || {},
      });
      setPublishedRevision(cfg.publishedRevision || 1);
      setFlags(flg.flags || []);
      setScreenTitle(ui.title || 'Home Feed Surface');
      setSduiComponents(ui.draftComponents || []);
      setSduiJsonText(JSON.stringify(ui.draftComponents || [], null, 2));
      setSegments(seg.segments || []);
      setExperiments(exp.experiments || []);
      setSchedules(sch.schedules || []);
      setRevisions(rev.revisions || []);
      setAudits(aud.logs || []);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to load Control Plane');
    } finally {
      setLoading(false);
    }
  }, [screenKey]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveDraft = async () => {
    try {
      await apiRequest('/api/admin/control/config/draft', {
        method: 'PUT',
        body: { config: draftConfig },
      });
      showMsg('ok', 'Draft saved. Publish when ready to push live.');
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to save draft');
    }
  };

  const handlePublishConfig = async () => {
    try {
      const res = await apiRequest<{ revision: number }>('/api/admin/control/config/publish', {
        method: 'POST',
        body: {
          config: draftConfig,
          summary: publishSummary || 'Published from Admin Control Plane',
        },
      });
      setPublishedRevision(res.revision);
      setPublishSummary('');
      showMsg('ok', `Published Revision #${res.revision} live to all Boo clients!`);
      await Promise.all([loadAll(), refreshClientControl(true)]);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to publish config');
    }
  };

  const handleRollbackConfig = async (revision: number) => {
    try {
      await apiRequest('/api/admin/control/config/rollback', {
        method: 'POST',
        body: { revision },
      });
      showMsg('ok', `Rolled back to Revision #${revision}`);
      await Promise.all([loadAll(), refreshClientControl(true)]);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Rollback failed');
    }
  };

  const handleCreateFlag = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targeting: {
        operator: 'AND' | 'OR';
        platforms: string[];
        conditions: Array<{ field: string; op: string; value: string }>;
      } = {
        operator: 'AND',
        platforms: newFlag.platform ? [newFlag.platform] : [],
        conditions: [],
      };
      if (newFlag.city.trim()) {
        targeting.conditions.push({ field: 'city', op: 'eq', value: newFlag.city.trim() });
      }
      if (newFlag.verifiedOnly) {
        targeting.conditions.push({ field: 'kycStatus', op: 'eq', value: 'VERIFIED' });
      }

      await apiRequest('/api/admin/control/flags', {
        method: 'POST',
        body: {
          flagKey: newFlag.flagKey.trim(),
          name: newFlag.name.trim(),
          description: newFlag.description.trim(),
          valueType: 'boolean',
          defaultValue: false,
          enabled: newFlag.enabled,
          rolloutPercentage: Number(newFlag.rolloutPercentage),
          targeting,
        },
      });
      setNewFlag({ flagKey: '', name: '', description: '', rolloutPercentage: 100, enabled: true, platform: '', city: '', verifiedOnly: false });
      showMsg('ok', 'Feature flag created');
      await Promise.all([loadAll(), refreshClientControl(true)]);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to create flag');
    }
  };

  const handleToggleFlag = async (flag: FlagRow) => {
    try {
      await apiRequest(`/api/admin/control/flags/${flag.flagKey}`, {
        method: 'PATCH',
        body: { enabled: !flag.enabled },
      });
      await Promise.all([loadAll(), refreshClientControl(true)]);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to update flag');
    }
  };

  const handleKillFlag = async (flag: FlagRow) => {
    try {
      await apiRequest(`/api/admin/control/flags/${flag.flagKey}/kill`, {
        method: 'POST',
        body: { killSwitch: !flag.killSwitch },
      });
      showMsg('ok', !flag.killSwitch ? `Kill switch engaged on ${flag.flagKey}` : `Kill switch released on ${flag.flagKey}`);
      await Promise.all([loadAll(), refreshClientControl(true)]);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Kill switch failed');
    }
  };

  const handlePreviewFlag = async (flagKey: string) => {
    try {
      const res = await apiRequest<{ result: { enabled: boolean; reason: string } }>(
        `/api/admin/control/flags/${flagKey}/preview`,
        { method: 'POST', body: { platform: 'android', city: 'Lagos', isVerified: true } }
      );
      setPreviewResult(`${flagKey}: ${res.result.enabled ? 'ENABLED' : 'DISABLED'} (${res.result.reason})`);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const handleDeleteFlag = async (flagKey: string) => {
    try {
      await apiRequest(`/api/admin/control/flags/${flagKey}`, { method: 'DELETE' });
      await Promise.all([loadAll(), refreshClientControl(true)]);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const addSduiPreset = (type: 'banner' | 'announcement' | 'promo') => {
    const id = `cmp_${Date.now().toString(36)}`;
    const preset: SduiComponent =
      type === 'banner'
        ? {
            id,
            type: 'banner',
            visible: true,
            platforms: ['all'],
            props: {
              title: 'New Boo Feature Drop',
              subtitle: 'Controlled remotely without an APK update.',
              label: 'Explore Now',
              actionTab: 'explore',
            },
          }
        : type === 'announcement'
        ? {
            id,
            type: 'announcement',
            visible: true,
            platforms: ['all'],
            props: { title: 'Notice', body: 'Real-time announcement from Control Plane.', tone: 'emerald' },
          }
        : {
            id,
            type: 'promo',
            visible: true,
            platforms: ['all'],
            props: { title: 'Verify Your Account', subtitle: 'Unlock Communities & Group Chats today.', label: 'Verify', actionTab: 'settings' },
          };
    const next = [...sduiComponents, preset];
    setSduiComponents(next);
    setSduiJsonText(JSON.stringify(next, null, 2));
  };

  const handleSaveSdui = async (publish: boolean) => {
    try {
      const parsed = JSON.parse(sduiJsonText) as SduiComponent[];
      setSduiComponents(parsed);
      await apiRequest(`/api/admin/control/ui/${screenKey}/draft`, {
        method: 'PUT',
        body: { title: screenTitle, components: parsed },
      });
      if (publish) {
        await apiRequest(`/api/admin/control/ui/${screenKey}/publish`, {
          method: 'POST',
          body: { components: parsed },
        });
        showMsg('ok', `SDUI screen "${screenKey}" published live!`);
        await refreshClientControl(true);
      } else {
        showMsg('ok', `SDUI draft saved for "${screenKey}".`);
      }
      await loadAll();
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Invalid SDUI JSON or save error');
    }
  };

  const handleCreateSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cities = newSeg.cities.split(',').map((s) => s.trim()).filter(Boolean);
      const conditions: Array<{ field: string; op: string; value: string | string[] }> = [];
      if (cities.length > 0) conditions.push({ field: 'city', op: 'in', value: cities });
      if (newSeg.verifiedOnly) conditions.push({ field: 'kycStatus', op: 'eq', value: 'VERIFIED' });
      await apiRequest('/api/admin/control/segments', {
        method: 'POST',
        body: {
          segmentKey: newSeg.segmentKey.trim(),
          name: newSeg.name.trim(),
          rules: { operator: 'AND', conditions },
        },
      });
      setNewSeg({ segmentKey: '', name: '', cities: '', verifiedOnly: false });
      showMsg('ok', 'Segment created');
      await loadAll();
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to create segment');
    }
  };

  const handleCreateExperiment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/control/experiments', {
        method: 'POST',
        body: {
          experimentKey: newExp.experimentKey.trim(),
          name: newExp.name.trim(),
          flagKey: newExp.flagKey.trim(),
          variations: [{ key: 'control', weight: 50 }, { key: 'variant_a', weight: 50 }],
          status: 'running',
        },
      });
      setNewExp({ experimentKey: '', name: '', flagKey: '' });
      showMsg('ok', 'A/B experiment started');
      await loadAll();
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to create experiment');
    }
  };

  const handleScheduleConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedPublishAt) return;
    try {
      await apiRequest('/api/admin/control/schedules', {
        method: 'POST',
        body: {
          resourceType: 'config',
          payload: draftConfig,
          publishAt: new Date(schedPublishAt).toISOString(),
        },
      });
      setSchedPublishAt('');
      showMsg('ok', 'Scheduled release queued');
      await loadAll();
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to schedule release');
    }
  };

  const handleRunDueSchedules = async () => {
    try {
      const res = await apiRequest<{ published: number }>('/api/admin/control/schedules/run-due', { method: 'POST' });
      showMsg('ok', `Processed due schedules (${res.published} published)`);
      await Promise.all([loadAll(), refreshClientControl(true)]);
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : 'Failed to run schedules');
    }
  };

  const subTabs: Array<{ id: SubTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Activity className="h-3.5 w-3.5" /> },
    { id: 'config', label: 'Remote Config', icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: 'flags', label: 'Feature Flags', icon: <Flag className="h-3.5 w-3.5" /> },
    { id: 'sdui', label: 'UI Builder', icon: <LayoutTemplate className="h-3.5 w-3.5" /> },
    { id: 'segments', label: 'Segments & A/B', icon: <Users className="h-3.5 w-3.5" /> },
    { id: 'schedules', label: 'Schedules', icon: <CalendarClock className="h-3.5 w-3.5" /> },
    { id: 'history', label: 'Revisions & Audit', icon: <History className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <Layers className="h-4 w-4 text-violet-400" />
            Boo Control Plane
          </h3>
          <p className="text-xs text-zinc-400">
            Live remote configuration, feature flags, kill switches & server-driven UI · Rev #{publishedRevision}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
            notice.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              subTab === t.id
                ? 'bg-violet-600 text-white'
                : 'border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'overview' && overview && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: 'Config Revision', val: `#${String(overview.configRevision ?? 1)}` },
            { label: 'Active Flags', val: `${String(overview.flagsEnabled ?? 0)} / ${String(overview.flagsTotal ?? 0)}` },
            { label: 'Kill Switches', val: String(overview.killSwitchesActive ?? 0) },
            { label: 'Maintenance', val: overview.maintenanceMode ? 'ON' : 'OFF' },
            { label: 'SDUI Screens', val: String(overview.screensCount ?? 1) },
            { label: 'Segments', val: String(overview.segmentsCount ?? 0) },
            { label: 'Pending Schedules', val: String(overview.pendingSchedules ?? 0) },
            { label: 'Running A/B', val: String(overview.runningExperiments ?? 0) },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
              <div className="text-[11px] text-zinc-400">{k.label}</div>
              <div className="mt-1 text-lg font-bold text-white">{k.val}</div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'config' && (
        <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
              <span className="font-medium text-zinc-200">Maintenance Mode</span>
              <input
                type="checkbox"
                checked={draftConfig.app.maintenanceMode}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, app: { ...draftConfig.app, maintenanceMode: e.target.checked } })
                }
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
              <span className="font-medium text-zinc-200">Force App Update</span>
              <input
                type="checkbox"
                checked={draftConfig.app.forceUpdate}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, app: { ...draftConfig.app, forceUpdate: e.target.checked } })
                }
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
              <span className="font-medium text-zinc-200">Registration Enabled</span>
              <input
                type="checkbox"
                checked={draftConfig.app.registrationEnabled}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, app: { ...draftConfig.app, registrationEnabled: e.target.checked } })
                }
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
              <span className="font-medium text-zinc-200">Global Announcement Banner</span>
              <input
                type="checkbox"
                checked={draftConfig.app.announcementVisible}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, app: { ...draftConfig.app, announcementVisible: e.target.checked } })
                }
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Minimum Supported Version</label>
              <input
                value={draftConfig.app.minimumVersion}
                onChange={(e) => setDraftConfig({ ...draftConfig, app: { ...draftConfig.app, minimumVersion: e.target.value } })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Homepage Banner Title</label>
              <input
                value={draftConfig.ui.homepageBannerTitle}
                onChange={(e) => setDraftConfig({ ...draftConfig, ui: { ...draftConfig.ui, homepageBannerTitle: e.target.value } })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] text-zinc-400">Announcement Text</label>
              <input
                value={draftConfig.app.announcementText}
                onChange={(e) => setDraftConfig({ ...draftConfig, app: { ...draftConfig.app, announcementText: e.target.value } })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Default Feed Page Size</label>
              <input
                type="number"
                value={draftConfig.behavior.feedPageSize}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    behavior: { ...draftConfig.behavior, feedPageSize: Number(e.target.value) || 40 },
                  })
                }
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Poll Refresh Interval (ms)</label>
              <input
                type="number"
                value={draftConfig.behavior.pollRefreshMs}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    behavior: { ...draftConfig.behavior, pollRefreshMs: Number(e.target.value) || 60000 },
                  })
                }
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <input
              placeholder="Change summary for revision log..."
              value={publishSummary}
              onChange={(e) => setPublishSummary(e.target.value)}
              className="min-w-[200px] flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="button"
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-700"
            >
              <Save className="h-3.5 w-3.5" /> Save Draft
            </button>
            <button
              type="button"
              onClick={() => void handlePublishConfig()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
            >
              <Send className="h-3.5 w-3.5" /> Publish Live
            </button>
          </div>
        </div>
      )}

      {subTab === 'flags' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateFlag} className="grid gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3.5 sm:grid-cols-3">
            <input
              required
              placeholder="flag_key (e.g. new_poll_ui)"
              value={newFlag.flagKey}
              onChange={(e) => setNewFlag({ ...newFlag, flagKey: e.target.value })}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
            <input
              required
              placeholder="Display Name"
              value={newFlag.name}
              onChange={(e) => setNewFlag({ ...newFlag, name: e.target.value })}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
            <input
              type="number"
              min={0}
              max={100}
              placeholder="Rollout %"
              value={newFlag.rolloutPercentage}
              onChange={(e) => setNewFlag({ ...newFlag, rolloutPercentage: Number(e.target.value) })}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
            <select
              value={newFlag.platform}
              onChange={(e) => setNewFlag({ ...newFlag, platform: e.target.value })}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              <option value="">All Platforms</option>
              <option value="android">Android Only</option>
              <option value="web">Web Only</option>
            </select>
            <input
              placeholder="City filter (optional)"
              value={newFlag.city}
              onChange={(e) => setNewFlag({ ...newFlag, city: e.target.value })}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"
            >
              <Plus className="h-3.5 w-3.5" /> Create Flag
            </button>
          </form>

          {previewResult && (
            <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs text-violet-200">
              Preview (Android · Lagos · Verified): <strong>{previewResult}</strong>
            </div>
          )}

          <div className="space-y-2">
            {flags.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-white">{f.flagKey}</span>
                    <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">{f.rolloutPercentage}%</span>
                    {f.killSwitch && (
                      <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">KILLED</span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-400">{f.name}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePreviewFlag(f.flagKey)}
                    className="rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFlag(f)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      f.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {f.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleKillFlag(f)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      f.killSwitch ? 'bg-rose-600 text-white' : 'border border-rose-500/40 text-rose-300 hover:bg-rose-500/10'
                    }`}
                  >
                    <ShieldAlert className="h-3 w-3" />
                    {f.killSwitch ? 'Release' : 'Kill'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteFlag(f.flagKey)}
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                    aria-label="Delete flag"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'sdui' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={screenKey}
                onChange={(e) => setScreenKey(e.target.value)}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-white"
              >
                <option value="home">home (Home Feed)</option>
                <option value="explore">explore (Explore)</option>
                <option value="profile">profile (Profile)</option>
              </select>
              <button type="button" onClick={() => addSduiPreset('banner')} className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-[11px] text-white hover:bg-zinc-700">
                + Banner
              </button>
              <button type="button" onClick={() => addSduiPreset('announcement')} className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-[11px] text-white hover:bg-zinc-700">
                + Announcement
              </button>
              <button type="button" onClick={() => addSduiPreset('promo')} className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-[11px] text-white hover:bg-zinc-700">
                + Promo Card
              </button>
            </div>
            <textarea
              rows={12}
              value={sduiJsonText}
              onChange={(e) => {
                setSduiJsonText(e.target.value);
                try {
                  const parsed = JSON.parse(e.target.value);
                  if (Array.isArray(parsed)) setSduiComponents(parsed);
                } catch {
                  // Allow typing
                }
              }}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-zinc-200"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleSaveSdui(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Save className="h-3.5 w-3.5" /> Save Draft
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSdui(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white"
              >
                <Send className="h-3.5 w-3.5" /> Publish Screen
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Live SDUI Preview ({screenKey})</span>
              <Zap className="h-3.5 w-3.5 text-violet-400" />
            </div>
            <SduiRenderer components={sduiComponents} />
            {sduiComponents.length === 0 && (
              <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                Add a Banner, Announcement, or Promo Card to preview how it renders on Boo.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'segments' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">User Segments</h4>
            <form onSubmit={handleCreateSegment} className="space-y-2">
              <input
                required
                placeholder="segment_key (e.g. lagos_verified)"
                value={newSeg.segmentKey}
                onChange={(e) => setNewSeg({ ...newSeg, segmentKey: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
              <input
                required
                placeholder="Segment Name"
                value={newSeg.name}
                onChange={(e) => setNewSeg({ ...newSeg, name: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
              <input
                placeholder="Cities (comma-separated, e.g. Lagos, Abuja)"
                value={newSeg.cities}
                onChange={(e) => setNewSeg({ ...newSeg, cities: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
              <button type="submit" className="rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white">
                Add Segment
              </button>
            </form>
            <div className="space-y-1.5">
              {segments.map((s) => (
                <div key={s.id} className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-xs">
                  <div className="font-semibold text-white">{s.name} <span className="font-mono text-zinc-400">({s.segmentKey})</span></div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
              <FlaskConical className="h-3.5 w-3.5 text-violet-400" /> A/B Experiments
            </h4>
            <form onSubmit={handleCreateExperiment} className="space-y-2">
              <input
                required
                placeholder="experiment_key"
                value={newExp.experimentKey}
                onChange={(e) => setNewExp({ ...newExp, experimentKey: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
              <input
                required
                placeholder="Experiment Name"
                value={newExp.name}
                onChange={(e) => setNewExp({ ...newExp, name: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
              <input
                required
                placeholder="Linked flag_key"
                value={newExp.flagKey}
                onChange={(e) => setNewExp({ ...newExp, flagKey: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
              />
              <button type="submit" className="rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white">
                Launch 50/50 Experiment
              </button>
            </form>
            <div className="space-y-1.5">
              {experiments.map((ex) => (
                <div key={ex.id} className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{ex.name}</span>
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">{ex.status}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-400">Exposures: {JSON.stringify(ex.exposures)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'schedules' && (
        <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
          <form onSubmit={handleScheduleConfig} className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              required
              value={schedPublishAt}
              onChange={(e) => setSchedPublishAt(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
            <button type="submit" className="rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white">
              Schedule Current Draft Config
            </button>
            <button
              type="button"
              onClick={() => void handleRunDueSchedules()}
              className="rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-200"
            >
              Run Due Now
            </button>
          </form>
          <div className="space-y-2">
            {schedules.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs">
                <div>
                  <span className="font-semibold text-white">{s.resourceType}</span> · {new Date(s.publishAt).toLocaleString()}
                </div>
                <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-[10px] font-semibold text-zinc-300">{s.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Config Revisions</h4>
            {revisions.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-xs">
                <div>
                  <div className="font-semibold text-white">Rev #{r.revision} · {r.changeSummary}</div>
                  <div className="text-[11px] text-zinc-400">{r.createdBy} · {formatRelativeTime(r.createdAt)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRollbackConfig(r.revision)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                >
                  <RotateCcw className="h-3 w-3" /> Rollback
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">Audit Logs</h4>
            <div className="max-h-96 space-y-1.5 overflow-y-auto">
              {audits.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-xs">
                  <div>
                    <span className="font-semibold text-violet-300">{a.action}</span>{' '}
                    <span className="text-zinc-400">{a.resourceType}:{a.resourceId}</span>
                    <div className="text-[11px] text-zinc-500">{a.actorEmail}</div>
                  </div>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
