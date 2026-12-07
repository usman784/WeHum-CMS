import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { qk } from '../../lib/query';
import type { ConfigDoc } from '../config/useConfigForm';

/** Tester feedback (backend `/v1/admin/bug-reports`, bug-reporting spec §4). */
export type BugType = 'crash' | 'bug' | 'ui' | 'audio' | 'subscription' | 'content' | 'other' | 'feature';
export type Severity = 'critical' | 'high' | 'medium' | 'low';
/** Client admins get the plain ones; the operator also sees needs_approval and deployed. */
export type BugStatus = 'new' | 'planned' | 'fixing' | 'needs_approval' | 'fixed_pending_release' | 'deployed' | 'resolved' | 'rejected' | 'duplicate';

export type BugRow = {
  id: string;
  code: string;
  type: BugType;
  severity: Severity | null;
  title: string | null;
  description: string;
  screen: string | null;
  status: BugStatus;
  flavor: 'prod' | 'staging' | 'dev';
  appVersion: string | null;
  user: { id: string; username: string | null };
  thumbUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type FixPr = {
  repo: 'backend' | 'cms' | 'app';
  number: number;
  url: string;
  ci: 'pending' | 'success' | 'failure';
  additions: number;
  deletions: number;
  files: number;
  merged: boolean;
  mergedAt: string | null;
  deployed: boolean;
  revertUrl: string | null;
};
export type FixRun = {
  id: string;
  trigger: 'auto' | 'admin';
  state: 'queued' | 'running' | 'pr_open' | 'needs_approval' | 'merging' | 'merged' | 'deployed' | 'failed' | 'needs_human' | 'rejected' | 'reverted';
  hint: string | null;
  runUrl: string | null;
  summary: string | null;
  reason: string | null;
  gate: { ok: boolean; reasons: string[] } | null;
  releaseTarget: ('backend' | 'cms' | 'app')[];
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  prs: FixPr[];
};

export type BugDetail = Omit<BugRow, 'thumbUrl' | 'appVersion' | 'user'> & {
  context: Record<string, unknown>;
  adminNote: string | null;
  duplicateOf: string | null;
  resolvedAt: string | null;
  user: { id: string; username: string | null; isTestAccount: boolean };
  images: { url: string; auto: boolean }[];
  /** Operator only. */
  fix?: { runs: FixRun[]; runsLeftToday: number };
};

export type BugFilter = { kind: 'problem' | 'feature'; status?: string; type?: string; severity?: string; q?: string };
export type BugCounts = { newProblems: number; newFeatures: number; needsApproval?: number };
export type BugPatch = Partial<{ type: BugType; severity: Severity | null; status: BugStatus; adminNote: string | null; duplicateOf: string | null }>;

export type Flavor = 'prod' | 'staging' | 'dev';
export type BugReportConfig = { enabled: boolean; environments: Flavor[]; audience: 'testers' | 'all'; button: boolean; suggestions: boolean; maxImages: number };
export type BugFixConfig = { aiAutoFix: boolean; autoFixTypes: string[]; autoFixSeverities: Severity[]; autoMerge: boolean; dailyRunCap: number };

const key = qk.bugReport;

export function useBugReports(f: BugFilter) {
  return useInfiniteQuery({
    queryKey: key.list(f),
    queryFn: ({ pageParam }) =>
      api<{ items: BugRow[]; nextCursor: string | null }>('/v1/admin/bug-reports', { query: { ...f, q: f.q?.trim() || undefined, limit: 50, cursor: pageParam } }).then(
        (r) => r.data,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export function useBugReport(id: string | null) {
  return useQuery({
    queryKey: key.detail(id ?? ''),
    queryFn: () => api<BugDetail>(`/v1/admin/bug-reports/${id}`).then((r) => r.data),
    enabled: !!id,
  });
}

export function useBugCounts(enabled = true) {
  return useQuery({
    queryKey: [...key.all, 'counts'],
    queryFn: () => api<BugCounts>('/v1/admin/bug-reports/counts').then((r) => r.data),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useBugReportConfig(enabled: boolean) {
  return useQuery({
    queryKey: [...qk.config.all, 'bugReport'],
    queryFn: () => api<{ bugReport: ConfigDoc<BugReportConfig> }>('/v1/admin/config').then((r) => r.data.bugReport),
    enabled,
  });
}

export function useBugFixConfig(enabled: boolean) {
  return useQuery({
    queryKey: [...key.all, 'fix-config'],
    queryFn: () => api<{ value: BugFixConfig; runsLeftToday: number }>('/v1/admin/config/bugFix').then((r) => r.data),
    enabled,
  });
}

export const bugApi = {
  patch: (id: string, b: BugPatch) => api<BugDetail>(`/v1/admin/bug-reports/${id}`, { method: 'PATCH', body: b }).then((r) => r.data),
  saveConfig: (value: BugReportConfig, version: number) =>
    api<ConfigDoc<BugReportConfig>>('/v1/admin/config/bugReport', { method: 'PUT', body: value, ifMatch: version }).then((r) => r.data),
  // operator only
  startFix: (id: string, hint?: string) => api<BugDetail>(`/v1/admin/bug-reports/${id}/fix`, { method: 'POST', body: hint ? { hint } : {} }).then((r) => r.data),
  approve: (runId: string) => api<BugDetail>(`/v1/admin/bug-fix-runs/${runId}/approve`, { method: 'POST', body: {} }).then((r) => r.data),
  reject: (runId: string, reason: string) => api<BugDetail>(`/v1/admin/bug-fix-runs/${runId}/reject`, { method: 'POST', body: { reason } }).then((r) => r.data),
  revert: (runId: string) => api<BugDetail>(`/v1/admin/bug-fix-runs/${runId}/revert`, { method: 'POST', body: {} }).then((r) => r.data),
  saveFixConfig: (value: BugFixConfig) => api<{ value: BugFixConfig; runsLeftToday: number }>('/v1/admin/config/bugFix', { method: 'PUT', body: value }).then((r) => r.data),
};

export const TYPE_LABEL: Record<BugType, string> = {
  crash: 'Crash', bug: 'Bug', ui: 'Design / UI', audio: 'Audio', subscription: 'Subscription', content: 'Content', other: 'Other', feature: 'Feature',
};
export const SEVERITY_LABEL: Record<Severity, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
export const PROBLEM_STATUS_LABEL: Partial<Record<BugStatus, string>> = {
  new: 'New', fixing: 'In progress', needs_approval: 'Needs approval', fixed_pending_release: 'Fixed, in next app update',
  deployed: 'Fixed (live)', resolved: 'Fixed', rejected: 'Closed', duplicate: 'Duplicate',
};
export const FEATURE_STATUS_LABEL: Partial<Record<BugStatus, string>> = { new: 'New', planned: 'Planned', resolved: 'Shipped', rejected: 'Declined', duplicate: 'Duplicate' };
export const statusLabel = (r: { type: BugType; status: BugStatus }) =>
  (r.type === 'feature' ? FEATURE_STATUS_LABEL : PROBLEM_STATUS_LABEL)[r.status] ?? r.status;
