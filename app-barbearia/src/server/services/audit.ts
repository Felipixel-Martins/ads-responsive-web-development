import crypto from 'node:crypto';
import { adminDb } from '../firebaseAdmin.ts';
import type { AuditLog } from '../../shared/types.ts';

export async function writeAuditLog(params: {
  action: string;
  entityType: string;
  entityId: string;
  actorUid: string;
  actorEmail: string;
  summary: string;
}): Promise<void> {
  try {
    const id = crypto.randomUUID();
    const entry: AuditLog = {
      id,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      summary: params.summary.slice(0, 400),
      createdAt: new Date().toISOString(),
    };
    await adminDb.collection('audit_logs').doc(id).set(entry);
  } catch (err) {
    console.error('Falha ao registrar log de auditoria:', err);
  }
}
