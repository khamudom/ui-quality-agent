import type { Browser } from 'playwright';
import type { AuditConfig, AuditorId } from '../config/schema.js';
import type { AuditResult } from '../reporting/schema.js';
import type { EvidenceStore } from './evidence.js';

export interface AuditContext {
  config: AuditConfig;
  root: string;
  evidence: EvidenceStore;
  origins: ReadonlySet<string>;
  signal: AbortSignal;
  browser(): Promise<Browser>;
  allowCommands: boolean;
  allowInteractions: boolean;
}

export interface AuditCheck {
  route?: string;
  label?: string;
  execute(): Promise<
    Pick<AuditResult, 'findings' | 'evidence'> &
      Partial<Omit<AuditResult, 'auditor' | 'route' | 'label' | 'durationMs'>>
  >;
}

export interface Auditor {
  id: AuditorId;
  plan(context: AuditContext): AuditCheck[];
}
