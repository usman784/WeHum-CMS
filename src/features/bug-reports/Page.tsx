import { useQueryClient } from '@tanstack/react-query';
import { Settings } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDebounced } from '../../hooks/useDebounced';
import { useSocketEvent } from '../../hooks/useLive';
import { useAdmin, useCan } from '../../hooks/useRole';
import { formatRelative } from '../../lib/format';
import { qk } from '../../lib/query';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { DataTable, type Column } from '../../ui/DataTable';
import { SearchInput } from '../../ui/Input';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { EmptyState } from '../../ui/States';
import { TabPills } from '../../ui/TabPills';
import { SEVERITY_LABEL, statusLabel, TYPE_LABEL, useBugCounts, useBugReports, type BugFilter, type BugRow } from './api';
import { BugDetailDrawer } from './Detail';
import { BugSettingsDrawer } from './SettingsDrawer';
import { SEVERITY_TONE, STATUS_TONE } from './tones';

type Tab = {
  value: string;
  label: string;
  filter: Omit<BugFilter, 'q' | 'type' | 'severity'>;
  count?: (c: ReturnType<typeof useBugCounts>['data']) => number | undefined;
};
const CLIENT_TABS: Tab[] = [
  { value: 'new', label: 'New', filter: { kind: 'problem', status: 'new' }, count: (c) => c?.newProblems },
  { value: 'progress', label: 'In progress', filter: { kind: 'problem', status: 'fixing' } },
  { value: 'release', label: 'Next app update', filter: { kind: 'problem', status: 'fixed_pending_release' } },
  { value: 'fixed', label: 'Fixed', filter: { kind: 'problem', status: 'resolved' } },
  { value: 'closed', label: 'Closed', filter: { kind: 'problem', status: 'rejected' } },
  { value: 'all', label: 'All problems', filter: { kind: 'problem' } },
  { value: 'features', label: 'Feature requests', filter: { kind: 'feature' }, count: (c) => c?.newFeatures },
];
const OPERATOR_TABS: Tab[] = [
  { value: 'approval', label: 'Needs approval', filter: { kind: 'problem', status: 'needs_approval' }, count: (c) => c?.needsApproval },
  { value: 'new', label: 'New', filter: { kind: 'problem', status: 'new' }, count: (c) => c?.newProblems },
  { value: 'progress', label: 'Fixing', filter: { kind: 'problem', status: 'fixing' } },
  { value: 'release', label: 'Waiting app release', filter: { kind: 'problem', status: 'fixed_pending_release' } },
  { value: 'live', label: 'Live', filter: { kind: 'problem', status: 'deployed' } },
  { value: 'fixed', label: 'Done', filter: { kind: 'problem', status: 'resolved' } },
  { value: 'all', label: 'All problems', filter: { kind: 'problem' } },
  { value: 'features', label: 'Feature requests', filter: { kind: 'feature' }, count: (c) => c?.newFeatures },
];
const TYPE_OPTIONS = [
  { value: '', label: 'Any type' },
  ...(['crash', 'bug', 'ui', 'audio', 'subscription', 'content', 'other'] as const).map((t) => ({ value: t, label: TYPE_LABEL[t] })),
];
const SEVERITY_OPTIONS = [
  { value: '', label: 'Any severity' },
  ...(['critical', 'high', 'medium', 'low'] as const).map((s) => ({ value: s, label: SEVERITY_LABEL[s] })),
];
const FEATURE_STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'new', label: 'New' },
  { value: 'planned', label: 'Planned' },
  { value: 'resolved', label: 'Shipped' },
  { value: 'rejected', label: 'Declined' },
];

/** Feedback from testers: problem reports and feature suggestions, live, with a detail drawer and the settings. */
export function BugReportsPage() {
  const operator = !!useAdmin()?.operator;
  const canManage = useCan('bugs.manage');
  const tabs = operator ? OPERATOR_TABS : CLIENT_TABS;
  const [params, setParams] = useSearchParams();
  const tab = tabs.find((t) => t.value === params.get('tab')) ?? tabs[operator ? 1 : 0]!;
  const openId = params.get('id');
  const setParam = (k: string, v: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );

  const [type, setType] = useState('');
  const [severity, setSeverity] = useState('');
  const [featureStatus, setFeatureStatus] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 300);
  const isFeature = tab.filter.kind === 'feature';
  const filter: BugFilter = {
    ...tab.filter,
    ...(isFeature ? { status: featureStatus || undefined } : { type: type || undefined, severity: severity || undefined }),
    q: q.trim() || undefined,
  };
  const list = useBugReports(filter);
  const counts = useBugCounts();
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  // live: a new report slides in highlighted; a change refreshes the list and the open report
  const qc = useQueryClient();
  const [highlight, setHighlight] = useState<Set<string>>(new Set());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useSocketEvent('bugreport:new', (p) => {
    void qc.invalidateQueries({ queryKey: qk.bugReport.all });
    setHighlight((s) => new Set(s).add(p.id));
    timers.current.push(
      setTimeout(
        () =>
          setHighlight((s) => {
            const n = new Set(s);
            n.delete(p.id);
            return n;
          }),
        2000,
      ),
    );
  });
  useSocketEvent('bugreport:changed', () => void qc.invalidateQueries({ queryKey: qk.bugReport.all }));

  const [settings, setSettings] = useState(false);

  const columns = useMemo<Column<BugRow>[]>(
    () => [
      {
        id: 'code',
        header: 'Code',
        width: '96px',
        hideable: false,
        cell: (r) => <span className="font-mono text-sm font-semibold">{r.code}</span>,
      },
      {
        id: 'shot',
        header: 'Screenshot',
        width: '64px',
        cell: (r) =>
          r.thumbUrl ? (
            <img src={r.thumbUrl} alt="" className="h-10 w-7 rounded object-cover" />
          ) : (
            <span className="text-text-muted">–</span>
          ),
      },
      {
        id: 'text',
        header: isFeature ? 'Suggestion' : 'Description',
        width: '3fr',
        hideable: false,
        cell: (r) => (
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold">{r.title ?? r.description.split('\n')[0]}</span>
            <span className="truncate text-xs text-text-muted">
              {[r.screen, r.appVersion && `v${r.appVersion}`, r.flavor !== 'prod' && r.flavor].filter(Boolean).join(' · ')}
            </span>
          </span>
        ),
      },
      ...(isFeature
        ? []
        : [
            { id: 'type', header: 'Type', width: '1fr', cell: (r: BugRow) => <span className="text-sm">{TYPE_LABEL[r.type]}</span> },
            {
              id: 'severity',
              header: 'Severity',
              width: '1fr',
              cell: (r: BugRow) =>
                r.severity ? (
                  <Badge tone={SEVERITY_TONE[r.severity]} size="sm">
                    {SEVERITY_LABEL[r.severity]}
                  </Badge>
                ) : null,
            },
          ]),
      {
        id: 'tester',
        header: 'Tester',
        width: '1.2fr',
        cell: (r) => <span className="truncate text-sm">{r.user.username ?? 'Guest'}</span>,
      },
      {
        id: 'status',
        header: 'Status',
        width: '1.4fr',
        cell: (r) => (
          <Badge tone={STATUS_TONE[r.status] ?? 'neutral'} size="sm">
            {statusLabel(r)}
          </Badge>
        ),
      },
      {
        id: 'age',
        header: 'Age',
        width: '80px',
        align: 'right',
        cell: (r) => <span className="text-sm text-text-muted">{formatRelative(r.createdAt)}</span>,
      },
    ],
    [isFeature],
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Bug Reports"
        subtitle="What testers send from the app: problems with a screenshot and device details, and feature suggestions."
        actions={
          canManage ? (
            <Button variant="secondary" onClick={() => setSettings(true)}>
              <Settings size={16} aria-hidden /> Settings
            </Button>
          ) : null
        }
      />
      <TabPills
        label="Report status"
        options={tabs.map((t) => ({ value: t.value, label: t.label, count: t.count?.(counts.data) || undefined }))}
        value={tab.value}
        onChange={(v) => setParam('tab', v)}
      />
      <div className="flex flex-wrap items-end gap-3">
        {isFeature ? (
          <Select
            label="Status"
            inline
            size="sm"
            options={FEATURE_STATUS_OPTIONS}
            value={featureStatus}
            onChange={(e) => setFeatureStatus(e.target.value)}
          />
        ) : (
          <>
            <Select label="Type" inline size="sm" options={TYPE_OPTIONS} value={type} onChange={(e) => setType(e.target.value)} />
            <Select
              label="Severity"
              inline
              size="sm"
              options={SEVERITY_OPTIONS}
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            />
          </>
        )}
        <SearchInput
          label="Search reports"
          placeholder="Text, tester or code (BR-0012)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-64 flex-1"
        />
      </div>
      <DataTable
        label="Bug reports"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => void list.refetch()}
        onRowClick={(r) => setParam('id', r.id)}
        highlight={highlight}
        empty={
          <EmptyState
            title={isFeature ? 'No suggestions here' : 'No reports here'}
            description="Reports from testers appear here as soon as they are sent."
          />
        }
        onNext={list.hasNextPage ? () => void list.fetchNextPage() : undefined}
      />
      <BugDetailDrawer id={openId} onClose={() => setParam('id', null)} />
      {canManage ? <BugSettingsDrawer open={settings} onOpenChange={setSettings} /> : null}
    </div>
  );
}
