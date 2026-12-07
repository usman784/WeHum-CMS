import type { BadgeTone } from '../../ui/Badge';
import type { BugStatus, Severity } from './api';

export const SEVERITY_TONE: Record<Severity, BadgeTone> = { critical: 'danger', high: 'ember', medium: 'warning', low: 'success' };
export const STATUS_TONE: Partial<Record<BugStatus, BadgeTone>> = {
  new: 'info',
  planned: 'lilac',
  fixing: 'warning',
  needs_approval: 'ember',
  fixed_pending_release: 'teal',
  deployed: 'success',
  resolved: 'success',
  rejected: 'neutral',
  duplicate: 'neutral',
};
