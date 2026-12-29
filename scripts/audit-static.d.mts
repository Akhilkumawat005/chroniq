export interface AuditFinding {
  rule: string;
  file: string;
  detail: string;
}

export function auditWorkspace(targetRoot?: string): AuditFinding[];
