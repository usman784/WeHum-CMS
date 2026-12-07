import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAdmin } from '../../hooks/useRole';
import { qk } from '../../lib/query';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Drawer } from '../../ui/Dialog';
import { NumberInput } from '../../ui/NumberInput';
import { Segmented } from '../../ui/Segmented';
import { ErrorState } from '../../ui/States';
import { Skeleton } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/Toast';
import {
  bugApi,
  SEVERITY_LABEL,
  TYPE_LABEL,
  useBugFixConfig,
  useBugReportConfig,
  type BugFixConfig,
  type BugReportConfig,
  type Flavor,
  type Severity,
} from './api';

const FLAVORS: { value: Flavor; label: string; hint: string }[] = [
  { value: 'prod', label: 'Production', hint: 'The App Store / Play Store app.' },
  { value: 'staging', label: 'Staging', hint: 'TestFlight / internal test builds.' },
  { value: 'dev', label: 'Dev', hint: 'Developer builds.' },
];
const FIX_TYPES = ['crash', 'bug', 'ui', 'audio', 'subscription', 'content', 'other'] as const;
const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low'];
const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));

/** Who sees the report button in the app, and in which app builds (bug-reporting spec §3, D13). */
export function BugSettingsDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const operator = !!useAdmin()?.operator;
  const qc = useQueryClient();
  const cfg = useBugReportConfig(open);
  const fix = useBugFixConfig(open && operator);
  const [draft, setDraft] = useState<BugReportConfig | null>(null);
  const [fixDraft, setFixDraft] = useState<BugFixConfig | null>(null);
  const [saving, setSaving] = useState(false);

  // a fresh copy when the drawer opens; later refetches never overwrite what is being edited
  useEffect(() => {
    if (!open) {
      setDraft(null);
      setFixDraft(null);
    }
  }, [open]);
  useEffect(() => {
    if (open && cfg.data) setDraft((d) => d ?? cfg.data.value);
  }, [open, cfg.data]);
  useEffect(() => {
    if (open && fix.data) setFixDraft((d) => d ?? fix.data.value);
  }, [open, fix.data]);

  const set = (p: Partial<BugReportConfig>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const setFix = (p: Partial<BugFixConfig>) => setFixDraft((d) => (d ? { ...d, ...p } : d));

  const save = async () => {
    if (!draft || !cfg.data) return;
    if (draft.enabled && draft.environments.length === 0) return toast.error('Pick at least one app build, or turn reporting off');
    setSaving(true);
    try {
      if (operator && fixDraft) await bugApi.saveFixConfig(fixDraft);
      await bugApi.saveConfig(draft, cfg.data.version);
      await qc.invalidateQueries({ queryKey: qk.config.all });
      await qc.invalidateQueries({ queryKey: qk.bugReport.all });
      toast.success('Settings saved');
      onOpenChange(false);
    } catch (e) {
      // a 409 means someone else saved first: load their version (my edits are dropped, the toast says why)
      if ((e as { status?: number }).status === 409) {
        setDraft(null);
        void cfg.refetch();
      }
      toast.apiError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="Bug report settings"
      description="Changes reach the app within a minute, without an update."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!draft}>
            Save
          </Button>
        </>
      }
    >
      {cfg.error ? (
        <ErrorState error={cfg.error} onRetry={() => void cfg.refetch()} />
      ) : !draft ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="flex flex-col gap-6">
          <Switch
            label="Bug reporting"
            description="Turn the whole feature on or off in the app."
            checked={draft.enabled}
            onCheckedChange={(v) => set({ enabled: v })}
          />

          <fieldset className="flex flex-col gap-2" disabled={!draft.enabled}>
            <legend className="mb-1 text-sm font-semibold">Show in app builds</legend>
            {FLAVORS.map((f) => (
              <Checkbox
                key={f.value}
                label={f.label}
                description={f.hint}
                checked={draft.environments.includes(f.value)}
                onChange={(e) => set({ environments: toggle(draft.environments, f.value, e.target.checked) })}
              />
            ))}
            <p className="rounded-lg bg-surface-alt p-3 text-xs text-text-muted">
              The app is not live yet, so Production is on. At public launch untick Production and keep Staging (and Dev) so only test
              builds show the button.
            </p>
          </fieldset>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Who can report</span>
            <Segmented
              label="Who can report"
              options={[
                { value: 'testers', label: 'Testers only' },
                { value: 'all', label: 'Everyone' },
              ]}
              value={draft.audience}
              onChange={(v) => set({ audience: v })}
              disabled={!draft.enabled}
            />
            <p className="text-xs text-text-muted">Testers are test accounts and people with an active beta grant.</p>
          </div>

          <Switch
            label="Floating report button"
            description="A small button on every screen. When off, reports are sent from Settings only."
            checked={draft.button}
            onCheckedChange={(v) => set({ button: v })}
            disabled={!draft.enabled}
          />
          <Switch
            label="Feature suggestions"
            description="Lets testers send ideas with “Suggest a feature”."
            checked={draft.suggestions}
            onCheckedChange={(v) => set({ suggestions: v })}
            disabled={!draft.enabled}
          />
          <NumberInput
            label="Images per report"
            min={1}
            max={5}
            value={draft.maxImages}
            onChange={(v) => set({ maxImages: v ?? 1 })}
            disabled={!draft.enabled}
          />

          {operator && fixDraft ? (
            <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-4">
              <legend className="px-1 text-sm font-semibold">Auto-fix (only you see this)</legend>
              <Switch label="Fix new reports with AI" checked={fixDraft.aiAutoFix} onCheckedChange={(v) => setFix({ aiAutoFix: v })} />
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {FIX_TYPES.map((t) => (
                  <Checkbox
                    key={t}
                    label={TYPE_LABEL[t]}
                    checked={fixDraft.autoFixTypes.includes(t)}
                    onChange={(e) => setFix({ autoFixTypes: toggle(fixDraft.autoFixTypes, t, e.target.checked) })}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {SEVERITIES.map((s) => (
                  <Checkbox
                    key={s}
                    label={SEVERITY_LABEL[s]}
                    checked={fixDraft.autoFixSeverities.includes(s)}
                    onChange={(e) => setFix({ autoFixSeverities: toggle(fixDraft.autoFixSeverities, s, e.target.checked) })}
                  />
                ))}
              </div>
              <Switch
                label="Merge without approval"
                description="When the checks pass, merge and deploy straight away."
                checked={fixDraft.autoMerge}
                onCheckedChange={(v) => setFix({ autoMerge: v })}
              />
              <NumberInput
                label="Runs per day"
                min={0}
                max={50}
                value={fixDraft.dailyRunCap}
                onChange={(v) => setFix({ dailyRunCap: v ?? 0 })}
                hint={fix.data ? `${fix.data.runsLeftToday} left today` : undefined}
              />
            </fieldset>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}
