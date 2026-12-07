import { http } from 'msw';
import type { BugDetail, BugFixConfig, BugReportConfig, BugRow, BugStatus, FixRun } from '../features/bug-reports/api';
import type { ConfigDoc } from '../features/config/useConfigForm';
import { session } from '../lib/session';
import { body, fail, ok } from './overview';

/** In-memory API for Bug Reports, for tests and `VITE_MOCKS=1 pnpm dev`. `resetBugReports()` puts the seed back. */
const API = import.meta.env.VITE_API_URL as string;
const u = (path: string) => `${API}/v1/admin${path}`;
const role = () => session.admin?.role ?? '';
const is = (...roles: string[]) => roles.includes(role());
const operator = () => !!session.admin?.operator;
const denied = () => fail(403, 'FORBIDDEN', 'Your role cannot do this');
const notFound = () => fail(404, 'NOT_FOUND', 'Not found');
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
// what a client admin sees instead of the operator-only states (backend clientStatus)
const clientStatus = (s: BugStatus): BugStatus => (s === 'needs_approval' ? 'fixing' : s === 'deployed' ? 'resolved' : s);

type Seed = BugDetail & { appVersion: string | null };
export const bugs = {
  rows: [] as Seed[],
  config: null as unknown as ConfigDoc<BugReportConfig>,
  fix: null as unknown as BugFixConfig,
  calls: [] as { method: string; path: string; body?: unknown }[],
};

const run = (over: Partial<FixRun> = {}): FixRun => ({
  id: 'run-1',
  trigger: 'auto',
  state: 'needs_approval',
  hint: null,
  runUrl: 'https://github.com/example/actions/runs/1',
  summary: 'Guarded the null timer before reading it.',
  reason: null,
  gate: { ok: true, reasons: [] },
  releaseTarget: ['backend'],
  approvedBy: null,
  createdAt: ago(1),
  updatedAt: ago(1),
  finishedAt: null,
  prs: [
    {
      repo: 'backend',
      number: 41,
      url: 'https://github.com/example/pull/41',
      ci: 'success',
      additions: 6,
      deletions: 1,
      files: 2,
      merged: false,
      mergedAt: null,
      deployed: false,
      revertUrl: null,
    },
  ],
  ...over,
});

const seed = (n: number, over: Partial<Seed>): Seed => ({
  id: `0199b000-0000-7000-8000-${String(n).padStart(12, '0')}`,
  code: `BR-${String(n).padStart(4, '0')}`,
  type: 'bug',
  severity: 'high',
  title: null,
  description: 'The timer froze at 04:12.',
  screen: '/player',
  status: 'new',
  flavor: 'prod',
  appVersion: '1.2.0',
  context: { appVersion: '1.2.0', platform: 'ios', osVersion: '18.1', deviceModel: 'iPhone 15' },
  adminNote: null,
  duplicateOf: null,
  resolvedAt: null,
  user: { id: 'user-1', username: 'beta001', isTestAccount: true },
  images: [],
  createdAt: ago(n),
  updatedAt: ago(n),
  ...over,
});

export function resetBugReports() {
  bugs.rows = [
    seed(1, { severity: 'critical', type: 'crash', description: 'App closes when I open Together.' }),
    seed(2, { status: 'needs_approval', fix: { runs: [run()], runsLeftToday: 9 } }),
    seed(3, {
      code: 'FR-0003',
      type: 'feature',
      severity: null,
      title: 'Dark mode for the player',
      description: 'Darker screen at night.',
    }),
  ];
  bugs.config = {
    key: 'bugReport',
    version: 1,
    updatedAt: null,
    value: { enabled: true, environments: ['prod'], audience: 'testers', button: true, suggestions: true, maxImages: 5 },
  };
  bugs.fix = {
    aiAutoFix: true,
    autoFixTypes: ['bug', 'crash', 'ui'],
    autoFixSeverities: ['critical', 'high'],
    autoMerge: false,
    dailyRunCap: 10,
  };
  bugs.calls = [];
}
resetBugReports();

const forViewer = (r: Seed): BugDetail => {
  const { appVersion: _v, fix, ...rest } = r;
  return operator() ? { ...rest, fix: fix ?? { runs: [], runsLeftToday: 10 } } : { ...rest, status: clientStatus(r.status) };
};
const toRow = (r: Seed): BugRow => ({
  id: r.id,
  code: r.code,
  type: r.type,
  severity: r.severity,
  title: r.title,
  description: r.description,
  screen: r.screen,
  status: operator() ? r.status : clientStatus(r.status),
  flavor: r.flavor,
  appVersion: r.appVersion,
  user: { id: r.user.id, username: r.user.username },
  thumbUrl: null,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});
const find = (id: string) => bugs.rows.find((r) => r.id === id);
const byRun = (runId: string) => bugs.rows.find((r) => r.fix?.runs.some((x) => x.id === runId));
const setRun = (runId: string, patch: Partial<FixRun>, status?: BugStatus) => {
  const r = byRun(runId);
  if (!r?.fix) return null;
  r.fix.runs = r.fix.runs.map((x) => (x.id === runId ? { ...x, ...patch } : x));
  if (status) r.status = status;
  return ok(forViewer(r));
};

export const bugReportHandlers = [
  http.get(u('/bug-reports/counts'), () => {
    if (!is('owner', 'admin', 'editor')) return denied();
    const problems = bugs.rows.filter((r) => r.type !== 'feature');
    return ok({
      newProblems: problems.filter((r) => r.status === 'new').length,
      newFeatures: bugs.rows.filter((r) => r.type === 'feature' && r.status === 'new').length,
      ...(operator() ? { needsApproval: problems.filter((r) => r.status === 'needs_approval').length } : {}),
    });
  }),
  http.get(u('/bug-reports'), ({ request }) => {
    if (!is('owner', 'admin', 'editor')) return denied();
    const p = new URL(request.url).searchParams;
    const q = p.get('q')?.toLowerCase();
    const items = bugs.rows
      .filter((r) => (p.get('kind') === 'feature' ? r.type === 'feature' : r.type !== 'feature'))
      .filter((r) => !p.get('status') || (operator() ? r.status : clientStatus(r.status)) === p.get('status'))
      .filter((r) => !p.get('type') || r.type === p.get('type'))
      .filter((r) => !p.get('severity') || r.severity === p.get('severity'))
      .filter((r) => !q || `${r.code} ${r.title ?? ''} ${r.description} ${r.user.username ?? ''}`.toLowerCase().includes(q))
      .map(toRow);
    return ok({ items, nextCursor: null });
  }),
  http.get(u('/bug-reports/:id'), ({ params }) => {
    if (!is('owner', 'admin', 'editor')) return denied();
    const r = find(params.id as string);
    return r ? ok(forViewer(r)) : notFound();
  }),
  http.patch(u('/bug-reports/:id'), async ({ params, request }) => {
    if (!is('owner', 'admin')) return denied();
    const r = find(params.id as string);
    if (!r) return notFound();
    const b = await body(request);
    bugs.calls.push({ method: 'PATCH', path: `/bug-reports/${r.id}`, body: b });
    Object.assign(r, b, { updatedAt: new Date().toISOString() });
    return ok(forViewer(r));
  }),

  // operator only: everyone else gets 404, as on the backend
  http.post(u('/bug-reports/:id/fix'), async ({ params, request }) => {
    const r = find(params.id as string);
    if (!operator() || !r) return notFound();
    const b = await body(request);
    bugs.calls.push({ method: 'POST', path: `/bug-reports/${r.id}/fix`, body: b });
    const runs = r.fix?.runs ?? [];
    r.fix = {
      runs: [
        run({
          id: `run-${r.id}-${runs.length + 1}`,
          trigger: 'admin',
          state: 'queued',
          hint: (b.hint as string) ?? null,
          prs: [],
          summary: null,
        }),
        ...runs,
      ],
      runsLeftToday: 9,
    };
    r.status = 'fixing';
    return ok(forViewer(r));
  }),
  http.post(u('/bug-fix-runs/:runId/approve'), ({ params }) => {
    if (!operator()) return notFound();
    bugs.calls.push({ method: 'POST', path: `/bug-fix-runs/${params.runId}/approve` });
    return setRun(params.runId as string, { state: 'merging', approvedBy: session.admin?.id ?? null }, 'fixing') ?? notFound();
  }),
  http.post(u('/bug-fix-runs/:runId/reject'), async ({ params, request }) => {
    if (!operator()) return notFound();
    const b = await body(request);
    bugs.calls.push({ method: 'POST', path: `/bug-fix-runs/${params.runId}/reject`, body: b });
    return setRun(params.runId as string, { state: 'rejected', reason: b.reason as string }, 'new') ?? notFound();
  }),
  http.post(u('/bug-fix-runs/:runId/revert'), ({ params }) => {
    if (!operator()) return notFound();
    bugs.calls.push({ method: 'POST', path: `/bug-fix-runs/${params.runId}/revert` });
    return setRun(params.runId as string, { state: 'reverted' }, 'new') ?? notFound();
  }),
  http.get(u('/config/bugFix'), () => (operator() ? ok({ value: bugs.fix, runsLeftToday: 9 }) : notFound())),
  http.put(u('/config/bugFix'), async ({ request }) => {
    if (!operator()) return notFound();
    bugs.fix = (await body(request)) as unknown as BugFixConfig;
    bugs.calls.push({ method: 'PUT', path: '/config/bugFix', body: bugs.fix });
    return ok({ value: bugs.fix, runsLeftToday: 9 });
  }),
  http.put(u('/config/bugReport'), async ({ request }) => {
    if (!is('owner', 'admin')) return denied();
    if (Number(request.headers.get('if-match')?.match(/\d+/)?.[0]) !== bugs.config.version)
      return fail(409, 'CONFLICT_VERSION', 'Changed by someone else', { current: bugs.config });
    const value = (await body(request)) as unknown as BugReportConfig;
    bugs.config = { ...bugs.config, value, version: bugs.config.version + 1, updatedAt: new Date().toISOString() };
    bugs.calls.push({ method: 'PUT', path: '/config/bugReport', body: value });
    return ok(bugs.config);
  }),
];
