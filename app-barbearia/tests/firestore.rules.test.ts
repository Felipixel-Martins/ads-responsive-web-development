import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

describe('Auditoria Estática das Regras de Segurança Firestore (Dirty Dozen Invariants)', () => {
  const rulesText = fs.readFileSync(rulesPath, 'utf-8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8')) as {
    firestore: Record<string, unknown>;
  };

  it('possui catch-all global negando leitura e escrita por padrão', () => {
    expect(rulesText).toContain('match /{document=**}');
    expect(rulesText).toContain('allow read, write: if false;');
  });

  it('cobre todas as coleções declaradas no firebase-blueprint.json', () => {
    const collections = Object.keys(blueprint.firestore).map((p) =>
      p.split('/').filter(Boolean)[0]
    );
    for (const col of collections) {
      expect(rulesText).toContain(`match /${col}/`);
    }
  });

  it('exige email_verified == true e nunca confia em claims de cliente para isAdmin', () => {
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).not.toContain('request.auth.token.role');
    expect(rulesText).not.toContain('request.auth.token.admin');
  });

  it('protege coleções de PII e tokens contra listagem ou acesso indevido', () => {
    expect(rulesText).toMatch(/match \/cancellation_tokens\/\{tokenHash\}[\s\S]*allow list: if false;/);
    expect(rulesText).toMatch(/match \/appointments\/\{appointmentId\}[\s\S]*allow get: if isValidId\(appointmentId\) && isAdmin\(\);[\s\S]*allow list: if isAdmin\(\);/);
    expect(rulesText).toMatch(/match \/customers\/\{customerId\}[\s\S]*allow get: if isValidId\(customerId\) && isAdmin\(\);/);
    expect(rulesText).toMatch(/match \/audit_logs\/\{logId\}[\s\S]*allow update, delete: if false;/);
    expect(rulesText).toMatch(/match \/stock_movements\/\{movementId\}[\s\S]*allow update, delete: if false;/);
  });
});
