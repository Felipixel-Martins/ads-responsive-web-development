import { AsyncLocalStorage } from 'node:async_hooks';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export interface DecodedFirebaseUser {
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

const tokenContext = new AsyncLocalStorage<string | undefined>();

export function runWithAuthToken<T>(token: string | undefined, fn: () => T): T {
  return tokenContext.run(token, fn);
}

export function getCurrentAuthToken(): string | undefined {
  return tokenContext.getStore();
}

export function hasCurrentAuthToken(): boolean {
  return Boolean(tokenContext.getStore());
}

const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const FIRESTORE_DOC_PREFIX = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/`;

type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

function encodeValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeFields(obj: Record<string, unknown>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = encodeValue(v);
    }
  }
  return fields;
}

function decodeValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => decodeValue(v));
  }
  if ('mapValue' in val) {
    return decodeFields(val.mapValue.fields || {});
  }
  return undefined;
}

function decodeFields(fields: Record<string, FirestoreRestValue> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeValue(v);
  }
  return out;
}

interface RawRestDocument {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
  updateTime?: string;
}

function docNameToId(name: string): string {
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

function docPathFromFullName(name: string): string {
  return name.startsWith(FIRESTORE_DOC_PREFIX)
    ? name.slice(FIRESTORE_DOC_PREFIX.length)
    : name;
}

async function firestoreFetch(
  pathOrAction: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<{ status: number; json: unknown }> {
  const token = getCurrentAuthToken();
  const sep = pathOrAction.includes('?') ? '&' : '?';
  const url = `${FIRESTORE_BASE_URL}${pathOrAction}${sep}key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }
  return { status: res.status, json };
}

function makeFirestoreError(status: number, json: unknown, context: string): Error {
  const errObj = (json as { error?: { message?: string; status?: string } })?.error;
  const msg = errObj?.message || `Firestore REST ${status}`;
  const err = new Error(`${context}: ${msg}`) as Error & { code?: number; status?: string };
  err.code = status;
  err.status = errObj?.status;
  return err;
}

export class RestDocSnapshot {
  readonly id: string;
  readonly exists: boolean;
  readonly ref: RestDocRef;
  readonly updateTime?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly payload: Record<string, any> | undefined;

  constructor(
    ref: RestDocRef,
    exists: boolean,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    payload?: Record<string, any>,
    updateTime?: string
  ) {
    this.ref = ref;
    this.id = ref.id;
    this.exists = exists;
    this.payload = payload;
    this.updateTime = updateTime;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data(): Record<string, any> | undefined {
    return this.payload;
  }
}

export class RestQuerySnapshot {
  readonly docs: RestDocSnapshot[];
  readonly empty: boolean;
  readonly size: number;

  constructor(docs: RestDocSnapshot[]) {
    this.docs = docs;
    this.empty = docs.length === 0;
    this.size = docs.length;
  }
}

type WhereFilter = {
  field: string;
  op: '==' | '<' | '<=' | '>' | '>=';
  value: unknown;
};

const OP_MAP: Record<WhereFilter['op'], string> = {
  '==': 'EQUAL',
  '<': 'LESS_THAN',
  '<=': 'LESS_THAN_OR_EQUAL',
  '>': 'GREATER_THAN',
  '>=': 'GREATER_THAN_OR_EQUAL',
};

interface RestWriteOp {
  update?: {
    name: string;
    fields: Record<string, FirestoreRestValue>;
  };
  updateMask?: { fieldPaths: string[] };
  currentDocument?: { exists?: boolean; updateTime?: string };
  delete?: string;
}

export class RestDocRef {
  readonly collectionName: string;
  readonly id: string;
  readonly path: string;
  readonly fullName: string;

  constructor(collectionName: string, id: string) {
    this.collectionName = collectionName;
    this.id = id;
    this.path = `${collectionName}/${id}`;
    this.fullName = `${FIRESTORE_DOC_PREFIX}${this.path}`;
  }

  async get(): Promise<RestDocSnapshot> {
    const { status, json } = await firestoreFetch(`/${this.path}`);
    if (status === 404) {
      return new RestDocSnapshot(this, false, undefined, undefined);
    }
    if (status < 200 || status >= 300) {
      throw makeFirestoreError(status, json, `GET ${this.path}`);
    }
    const raw = json as RawRestDocument;
    return new RestDocSnapshot(this, true, decodeFields(raw.fields), raw.updateTime);
  }

  async set(data: object): Promise<void> {
    const writes: RestWriteOp[] = [
      {
        update: {
          name: this.fullName,
          fields: encodeFields(data as Record<string, unknown>),
        },
      },
    ];
    await commitWrites(writes, `SET ${this.path}`);
  }

  async update(patch: object): Promise<void> {
    const entries = Object.entries(patch as Record<string, unknown>).filter(
      ([, v]) => v !== undefined
    );
    if (!entries.length) return;
    const obj = Object.fromEntries(entries);
    const writes: RestWriteOp[] = [
      {
        update: {
          name: this.fullName,
          fields: encodeFields(obj),
        },
        updateMask: { fieldPaths: Object.keys(obj) },
        currentDocument: { exists: true },
      },
    ];
    await commitWrites(writes, `UPDATE ${this.path}`);
  }

  async delete(): Promise<void> {
    const writes: RestWriteOp[] = [{ delete: this.fullName }];
    await commitWrites(writes, `DELETE ${this.path}`);
  }
}

export class RestQuery {
  protected readonly collectionName: string;
  protected readonly filters: WhereFilter[];
  protected readonly limitCount?: number;

  constructor(collectionName: string, filters: WhereFilter[] = [], limitCount?: number) {
    this.collectionName = collectionName;
    this.filters = filters;
    this.limitCount = limitCount;
  }

  where(field: string, op: WhereFilter['op'], value: unknown): RestQuery {
    return new RestQuery(
      this.collectionName,
      [...this.filters, { field, op, value }],
      this.limitCount
    );
  }

  limit(n: number): RestQuery {
    return new RestQuery(this.collectionName, this.filters, n);
  }

  async get(): Promise<RestQuerySnapshot> {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: this.collectionName }],
    };

    if (this.filters.length === 1) {
      const f = this.filters[0];
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: f.field },
          op: OP_MAP[f.op],
          value: encodeValue(f.value),
        },
      };
    } else if (this.filters.length > 1) {
      structuredQuery.where = {
        compositeFilter: {
          op: 'AND',
          filters: this.filters.map((f) => ({
            fieldFilter: {
              field: { fieldPath: f.field },
              op: OP_MAP[f.op],
              value: encodeValue(f.value),
            },
          })),
        },
      };
    }

    if (this.limitCount !== undefined) {
      structuredQuery.limit = this.limitCount;
    }

    const { status, json } = await firestoreFetch(':runQuery', {
      method: 'POST',
      body: { structuredQuery },
    });

    if (status < 200 || status >= 300) {
      throw makeFirestoreError(status, json, `QUERY ${this.collectionName}`);
    }

    const rows = Array.isArray(json) ? (json as Array<{ document?: RawRestDocument }>) : [];
    const docs: RestDocSnapshot[] = [];
    for (const row of rows) {
      if (!row.document) continue;
      const docPath = docPathFromFullName(row.document.name);
      const id = docNameToId(docPath);
      const col = docPath.slice(0, docPath.length - id.length - 1);
      const ref = new RestDocRef(col || this.collectionName, id);
      docs.push(
        new RestDocSnapshot(
          ref,
          true,
          decodeFields(row.document.fields),
          row.document.updateTime
        )
      );
    }
    return new RestQuerySnapshot(docs);
  }
}

export class RestCollectionRef extends RestQuery {
  constructor(collectionName: string) {
    super(collectionName, []);
  }

  doc(id: string): RestDocRef {
    return new RestDocRef(this.collectionName, id);
  }
}

async function commitWrites(writes: RestWriteOp[], context: string): Promise<void> {
  if (!writes.length) return;
  const { status, json } = await firestoreFetch(':commit', {
    method: 'POST',
    body: { writes },
  });
  if (status < 200 || status >= 300) {
    throw makeFirestoreError(status, json, context);
  }
}

export class RestBatch {
  private readonly writes: RestWriteOp[] = [];

  set(ref: RestDocRef, data: object): this {
    this.writes.push({
      update: {
        name: ref.fullName,
        fields: encodeFields(data as Record<string, unknown>),
      },
    });
    return this;
  }

  update(ref: RestDocRef, patch: object): this {
    const entries = Object.entries(patch as Record<string, unknown>).filter(
      ([, v]) => v !== undefined
    );
    if (!entries.length) return this;
    const obj = Object.fromEntries(entries);
    this.writes.push({
      update: {
        name: ref.fullName,
        fields: encodeFields(obj),
      },
      updateMask: { fieldPaths: Object.keys(obj) },
      currentDocument: { exists: true },
    });
    return this;
  }

  delete(ref: RestDocRef): this {
    this.writes.push({ delete: ref.fullName });
    return this;
  }

  async commit(): Promise<void> {
    await commitWrites(this.writes, 'BATCH COMMIT');
  }
}

export class RestTransaction {
  private readonly readVersions = new Map<string, { exists: boolean; updateTime?: string }>();
  private readonly writes: RestWriteOp[] = [];

  async get(target: RestDocRef): Promise<RestDocSnapshot>;
  async get(target: RestQuery): Promise<RestQuerySnapshot>;
  async get(target: RestDocRef | RestQuery): Promise<RestDocSnapshot | RestQuerySnapshot> {
    if (target instanceof RestDocRef) {
      const snap = await target.get();
      this.readVersions.set(target.fullName, {
        exists: snap.exists,
        updateTime: snap.updateTime,
      });
      return snap;
    }
    const qSnap = await target.get();
    for (const d of qSnap.docs) {
      this.readVersions.set(d.ref.fullName, {
        exists: d.exists,
        updateTime: d.updateTime,
      });
    }
    return qSnap;
  }

  set(ref: RestDocRef, data: object): this {
    const readInfo = this.readVersions.get(ref.fullName);
    let currentDocument: { exists?: boolean; updateTime?: string } | undefined;
    if (readInfo) {
      currentDocument = readInfo.exists && readInfo.updateTime
        ? { updateTime: readInfo.updateTime }
        : { exists: false };
    }
    this.writes.push({
      update: {
        name: ref.fullName,
        fields: encodeFields(data as Record<string, unknown>),
      },
      ...(currentDocument ? { currentDocument } : {}),
    });
    return this;
  }

  update(ref: RestDocRef, patch: object): this {
    const entries = Object.entries(patch as Record<string, unknown>).filter(
      ([, v]) => v !== undefined
    );
    if (!entries.length) return this;
    const obj = Object.fromEntries(entries);
    const readInfo = this.readVersions.get(ref.fullName);
    const currentDocument =
      readInfo?.exists && readInfo.updateTime
        ? { updateTime: readInfo.updateTime }
        : { exists: true };
    this.writes.push({
      update: {
        name: ref.fullName,
        fields: encodeFields(obj),
      },
      updateMask: { fieldPaths: Object.keys(obj) },
      currentDocument,
    });
    return this;
  }

  delete(ref: RestDocRef): this {
    const readInfo = this.readVersions.get(ref.fullName);
    const currentDocument =
      readInfo?.exists && readInfo.updateTime ? { updateTime: readInfo.updateTime } : undefined;
    this.writes.push({
      delete: ref.fullName,
      ...(currentDocument ? { currentDocument } : {}),
    });
    return this;
  }

  async commit(): Promise<void> {
    await commitWrites(this.writes, 'TRANSACTION COMMIT');
  }
}

export const adminDb = {
  collection(name: string): RestCollectionRef {
    return new RestCollectionRef(name);
  },
  batch(): RestBatch {
    return new RestBatch();
  },
  async runTransaction<T>(fn: (tx: RestTransaction) => Promise<T>): Promise<T> {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const tx = new RestTransaction();
      const result = await fn(tx);
      try {
        await tx.commit();
        return result;
      } catch (err) {
        const code = (err as { code?: number })?.code;
        const status = (err as { status?: string })?.status;
        const isConflict =
          code === 409 ||
          status === 'ABORTED' ||
          status === 'FAILED_PRECONDITION';
        if (isConflict && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }
    throw new Error('Falha de concorrência na transação.');
  },
};

export const adminAuth = {
  async verifyIdToken(idToken: string): Promise<DecodedFirebaseUser> {
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    const json = (await res.json()) as {
      users?: Array<{
        localId: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }>;
      error?: { message?: string };
    };
    if (!res.ok || !json.users || !json.users[0]) {
      throw new Error(json.error?.message || 'Token de autenticação inválido.');
    }
    const u = json.users[0];
    return {
      uid: u.localId,
      email: u.email,
      email_verified: Boolean(u.emailVerified),
      name: u.displayName,
    };
  },
};
