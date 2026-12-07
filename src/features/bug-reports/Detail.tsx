import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAdmin, useCan } from '../../hooks/useRole';
import { api } from '../../lib/api';
import { formatDateTime, formatRelative } from '../../lib/format';
import { qk } from '../../lib/query';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ConfirmDialog, Drawer } from '../../ui/Dialog';
import { Input, Textarea } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { ErrorState } from '../../ui/States';
import { Skeleton } from '../../ui/Skeleton';
import { toast } from '../../ui/Toast';
import {
  bugApi,
  FEATURE_STATUS_LABEL,
  PROBLEM_STATUS_LABEL,
  SEVERITY_LABEL,
  statusLabel,
  TYPE_LABEL,
  useBugReport,
  type BugDetail,
  type BugPatch,
  type BugRow,
  type BugStatus,
  type BugType,
  type FixRun,
  type Severity,
} from './api';
import { SEVERITY_TONE, STATUS_TONE } from './tones';

const PROBLEM_TYPES: BugType[] = ['crash', 'bug', 'ui', 'audio', 'subscription', 'content', 'other'];
// statuses an admin may set by hand (the operator's pipeline sets the others)
const PROBLEM_SETTABLE: BugStatus[] = ['new', 'fixing', 'fixed_pending_release', 'resolved', 'rejected'];
const FEATURE_SETTABLE: BugStatus[] = ['new', 'planned', 'resolved', 'rejected'];

/** Right-side panel for one report. Client admins get a plain tracker; the operator also gets the fix panel. */
export function BugDetailDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useBugReport(id);
  const r = q.data;
  return (
    <Drawer
      open={!!id}
      onOpenChange={(o) => !o && onClose()}
      title={r ? `${r.code} · ${r.title ?? TYPE_LABEL[r.type]}` : 'Report'}
      size="lg"
    >
      {q.isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-64" />
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : r ? (
        <Body r={r} />
      ) : null}
    </Drawer>
  );
}

function Body({ r }: { r: BugDetail }) {
  const operator = !!useAdmin()?.operator;
  const isFeature = r.type === 'feature';
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{statusLabel(r)}</Badge>
        {!isFeature ? <Badge tone="neutral">{TYPE_LABEL[r.type]}</Badge> : <Badge tone="lilac">Feature suggestion</Badge>}
        {r.severity ? <Badge tone={SEVERITY_TONE[r.severity]}>{SEVERITY_LABEL[r.severity]}</Badge> : null}
        {r.flavor !== 'prod' ? <Badge tone="info">{r.flavor} build</Badge> : null}
      </div>
      <p className="text-sm text-text-muted">
        From{' '}
        <Link to={`/users/${r.user.id}`} className="font-semibold text-text underline-offset-2 hover:underline">
          {r.user.username ?? 'a guest'}
        </Link>
        {r.user.isTestAccount ? ' (test account)' : ''} · {formatDateTime(r.createdAt)}
        {r.screen ? ` · on ${r.screen}` : ''}
      </p>

      {r.images.length ? <Gallery images={r.images} /> : null}

      <section aria-label="Description">
        <h3 className="mb-1.5 text-sm font-semibold">{isFeature ? 'The idea' : 'What happened'}</h3>
        <p className="whitespace-pre-wrap text-body">{r.description}</p>
      </section>

      {!isFeature ? <Context context={r.context} /> : null}
      {operator && r.fix ? <FixPanel r={r} /> : null}
      <Timeline r={r} />
      <Edit r={r} />
    </div>
  );
}

function Gallery({ images }: { images: BugDetail['images'] }) {
  const [i, setI] = useState(0);
  const cur = images[Math.min(i, images.length - 1)]!;
  return (
    <section aria-label="Screenshots" className="flex flex-col gap-2">
      <a href={cur.url} target="_blank" rel="noreferrer" className="block self-start" aria-label="Open the image full size">
        <img
          src={cur.url}
          alt={cur.auto ? 'Screenshot taken by the app' : 'Image added by the tester'}
          className="max-h-[420px] rounded-tile border border-border object-contain"
        />
      </a>
      {images.length > 1 ? (
        <div className="flex gap-2">
          {images.map((img, n) => (
            <button
              key={img.url}
              type="button"
              onClick={() => setI(n)}
              aria-label={`Image ${n + 1}`}
              aria-pressed={n === i}
              className={n === i ? 'rounded ring-2 ring-ember' : 'rounded opacity-70 hover:opacity-100'}
            >
              <img src={img.url} alt="" className="h-14 w-10 rounded object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

const CONTEXT_LABEL: Record<string, string> = {
  appVersion: 'App version',
  buildNumber: 'Build',
  flavor: 'Build flavor',
  platform: 'Platform',
  osVersion: 'OS',
  deviceModel: 'Device',
  locale: 'Language',
  timezone: 'Time zone',
  network: 'Network',
  screen: 'Screen',
  sentryEventId: 'Sentry event',
};

function Context({ context }: { context: Record<string, unknown> }) {
  const entries = Object.entries(context).filter(([k, v]) => k !== 'logs' && v !== null && v !== '' && typeof v !== 'object');
  const logs = Array.isArray(context.logs)
    ? (context.logs as unknown[]).map(String)
    : typeof context.logs === 'string'
      ? [context.logs]
      : [];
  if (!entries.length && !logs.length) return null;
  return (
    <details className="rounded-tile border border-border p-3">
      <summary className="cursor-pointer text-sm font-semibold">Device & context</summary>
      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
        {entries.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-text-muted">{CONTEXT_LABEL[k] ?? k}</dt>
            <dd className="break-all">{String(v)}</dd>
          </div>
        ))}
      </dl>
      {logs.length ? <pre className="mt-3 max-h-60 overflow-auto rounded bg-bg p-2 text-xs">{logs.join('\n')}</pre> : null}
    </details>
  );
}

function Timeline({ r }: { r: BugDetail }) {
  const steps = [
    { label: 'Reported', at: r.createdAt },
    ...(r.status !== 'new' && r.updatedAt !== r.createdAt ? [{ label: statusLabel(r), at: r.resolvedAt ?? r.updatedAt }] : []),
  ];
  return (
    <section aria-label="Timeline">
      <h3 className="mb-1.5 text-sm font-semibold">Timeline</h3>
      <ol className="flex flex-col gap-1 text-sm">
        {steps.map((s) => (
          <li key={s.label}>
            <span className="font-semibold">{s.label}</span> <span className="text-text-muted">· {formatDateTime(s.at)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function useSaveDetail() {
  const qc = useQueryClient();
  return (d: BugDetail) => {
    qc.setQueryData(qk.bugReport.detail(d.id), d);
    void qc.invalidateQueries({ queryKey: qk.bugReport.all });
  };
}

function Edit({ r }: { r: BugDetail }) {
  const canManage = useCan('bugs.manage');
  const saved = useSaveDetail();
  const isFeature = r.type === 'feature';
  const [type, setType] = useState(r.type);
  const [severity, setSeverity] = useState<Severity | ''>(r.severity ?? '');
  const [status, setStatus] = useState<BugStatus>(r.status);
  const [note, setNote] = useState(r.adminNote ?? '');
  const [dup, setDup] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setType(r.type);
    setSeverity(r.severity ?? '');
    setStatus(r.status);
    setNote(r.adminNote ?? '');
    // only when the report itself changed: image URLs are re-signed on every refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id, r.updatedAt]);
  if (!canManage)
    return r.adminNote ? (
      <p className="text-sm">
        <span className="font-semibold">Note:</span> {r.adminNote}
      </p>
    ) : null;

  const settable = isFeature ? FEATURE_SETTABLE : PROBLEM_SETTABLE;
  const labels = isFeature ? FEATURE_STATUS_LABEL : PROBLEM_STATUS_LABEL;
  const statusOptions = [...new Set([r.status, ...settable])].map((s) => ({
    value: s,
    label: labels[s] ?? s,
    disabled: !settable.includes(s),
  }));
  const patch: BugPatch = {
    ...(type !== r.type && { type }),
    ...(!isFeature && severity !== (r.severity ?? '') && { severity: severity || null }),
    ...(status !== r.status && { status }),
    ...(note !== (r.adminNote ?? '') && { adminNote: note || null }),
  };
  const dirty = Object.keys(patch).length > 0;
  const run = async (fn: () => Promise<BugDetail>, done: string) => {
    setBusy(true);
    try {
      saved(await fn());
      toast.success(done);
    } catch (e) {
      toast.apiError(e);
    } finally {
      setBusy(false);
    }
  };
  const markDuplicate = () =>
    run(async () => {
      const code = dup.trim().toUpperCase();
      if (!/^(BR|FR)-?\d+$/.test(code)) throw new Error('Enter a report code, like BR-0012');
      const found = await api<{ items: BugRow[] }>('/v1/admin/bug-reports', {
        query: { q: code, kind: isFeature ? 'feature' : 'problem', limit: 2 },
      });
      const original = found.data.items.find((x) => x.id !== r.id);
      if (!original) throw new Error(`No other report ${code}`);
      return bugApi.patch(r.id, { duplicateOf: original.id });
    }, 'Marked as duplicate');

  return (
    <section aria-label="Manage" className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Manage</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        {!isFeature ? (
          <>
            <Select
              label="Type"
              options={PROBLEM_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
              value={type}
              onChange={(e) => setType(e.target.value as BugType)}
            />
            <Select
              label="Severity"
              options={(['critical', 'high', 'medium', 'low'] as const).map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))}
              value={severity}
              onChange={(e) => setSeverity(e.target.value as Severity)}
            />
          </>
        ) : null}
        <Select label="Status" options={statusOptions} value={status} onChange={(e) => setStatus(e.target.value as BugStatus)} />
      </div>
      <Textarea
        label="Internal note"
        hint="Only admins see this."
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={2000}
      />
      <div className="flex justify-end">
        <Button disabled={!dirty} loading={busy} onClick={() => void run(() => bugApi.patch(r.id, patch), 'Saved')}>
          Save changes
        </Button>
      </div>
      {r.status !== 'duplicate' ? (
        <div className="flex items-end gap-2">
          <Input
            label="Duplicate of"
            placeholder={isFeature ? 'FR-0012' : 'BR-0012'}
            value={dup}
            onChange={(e) => setDup(e.target.value)}
            className="flex-1"
          />
          <Button variant="secondary" disabled={!dup.trim()} loading={busy} onClick={() => void markDuplicate()}>
            Mark duplicate
          </Button>
        </div>
      ) : null}
    </section>
  );
}

// ───────────── operator only ─────────────

const RUN_LABEL: Record<FixRun['state'], string> = {
  queued: 'Queued',
  running: 'Claude is working',
  pr_open: 'PR open, waiting for CI',
  needs_approval: 'Needs approval',
  merging: 'Merging',
  merged: 'Merged, waiting for deploy',
  deployed: 'Live',
  failed: 'Failed',
  needs_human: 'Needs a human',
  rejected: 'Rejected',
  reverted: 'Reverted',
};
const RELEASE_LABEL = { backend: 'Backend · auto deploy', cms: 'CMS · auto deploy', app: 'App · store update needed' } as const;

function FixPanel({ r }: { r: BugDetail }) {
  const saved = useSaveDetail();
  const run = r.fix!.runs[0];
  const [hint, setHint] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<BugDetail>, done: string) => {
    setBusy(true);
    try {
      saved(await fn());
      toast.success(done);
      return true;
    } catch (e) {
      toast.apiError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const canStart = !run || ['failed', 'needs_human', 'rejected', 'reverted', 'deployed'].includes(run.state);
  return (
    <section aria-label="Fix with AI" className="flex flex-col gap-3 rounded-tile border border-ember/40 bg-ember/5 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Fix with AI</h3>
        <span className="text-xs text-text-muted">{r.fix!.runsLeftToday} runs left today</span>
      </div>
      {run ? (
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                run.state === 'deployed'
                  ? 'success'
                  : run.state === 'needs_approval'
                    ? 'ember'
                    : ['failed', 'needs_human', 'rejected'].includes(run.state)
                      ? 'danger'
                      : 'warning'
              }
            >
              {RUN_LABEL[run.state]}
            </Badge>
            <span className="text-text-muted">
              {run.trigger === 'auto' ? 'Started automatically' : 'Started by you'} · {formatRelative(run.createdAt)}
            </span>
            {run.runUrl ? (
              <a
                href={run.runUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
              >
                View run <ExternalLink size={12} aria-hidden />
              </a>
            ) : null}
          </div>
          {run.reason ? <p className="whitespace-pre-wrap rounded bg-bg p-2">{run.reason}</p> : null}
          {run.summary ? (
            <div>
              <p className="font-semibold">Claude's summary</p>
              <p className="whitespace-pre-wrap">{run.summary}</p>
            </div>
          ) : null}
          {run.prs.length ? (
            <ul className="flex flex-col gap-1">
              {run.prs.map((p) => (
                <li key={p.url} className="flex flex-wrap items-center gap-2">
                  <a href={p.url} target="_blank" rel="noreferrer" className="font-semibold underline-offset-2 hover:underline">
                    {p.repo} PR #{p.number}
                  </a>
                  <span className="text-success-text">+{p.additions}</span>
                  <span className="text-danger-text">−{p.deletions}</span>
                  <span className="text-text-muted">
                    · {p.files} files · CI {p.ci}
                    {p.merged ? ' · merged' : ''}
                    {p.deployed ? ' · live' : ''}
                  </span>
                  {p.revertUrl ? (
                    <a href={p.revertUrl} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                      revert PR
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {run.releaseTarget.length ? (
            <div className="flex flex-wrap gap-1.5">
              {run.releaseTarget.map((t) => (
                <Badge key={t} tone={t === 'app' ? 'warning' : 'teal'} size="sm">
                  {RELEASE_LABEL[t]}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-text-muted">No fix has been started for this report.</p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {run && ['needs_approval', 'pr_open'].includes(run.state) ? (
          <>
            {run.state === 'needs_approval' ? (
              <Button loading={busy} onClick={() => void act(() => bugApi.approve(run.id), 'Merging the fix')}>
                Approve & ship
              </Button>
            ) : null}
            <Button variant="secondary" disabled={busy} onClick={() => setRejecting(true)}>
              Reject
            </Button>
          </>
        ) : null}
        {run && ['merged', 'deployed'].includes(run.state) ? (
          <Button variant="secondary" loading={busy} onClick={() => void act(() => bugApi.revert(run.id), 'Revert PR opened')}>
            Revert
          </Button>
        ) : null}
        {canStart ? (
          <>
            <Input
              label={run ? 'Hint for the retry (optional)' : 'Hint (optional)'}
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              className="min-w-56 flex-1"
            />
            <Button
              loading={busy}
              disabled={r.fix!.runsLeftToday < 1}
              onClick={() => void act(() => bugApi.startFix(r.id, hint.trim() || undefined), 'Fix started')}
            >
              {run ? 'Retry fix' : 'Start fix with AI'}
            </Button>
          </>
        ) : null}
      </div>
      <ConfirmDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title="Reject this fix?"
        description="The pull requests are closed and the report goes back to New."
        confirmLabel="Reject"
        danger
        loading={busy}
        onConfirm={() => {
          if (reason.trim().length < 3) return toast.error('Write a short reason');
          void act(() => bugApi.reject(run!.id, reason.trim()), 'Fix rejected').then((ok) => ok && setRejecting(false));
        }}
      >
        <Textarea label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
      </ConfirmDialog>
    </section>
  );
}
