import type { NextFunction, Request, Response } from 'express';
import {
  adminAuth,
  adminDb,
  runWithAuthToken,
  type DecodedFirebaseUser,
} from './firebaseAdmin.ts';

export interface AuthenticatedRequest extends Request {
  adminUser?: DecodedFirebaseUser;
}

const DEFAULT_BOOTSTRAP_ADMIN_EMAIL = 'felipe.gios@hotmail.com';

function getAllowedAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || '';
  const list = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!list.includes(DEFAULT_BOOTSTRAP_ADMIN_EMAIL)) {
    list.push(DEFAULT_BOOTSTRAP_ADMIN_EMAIL);
  }
  return list;
}

export async function isAuthorizedAdmin(decoded: DecodedFirebaseUser): Promise<boolean> {
  if (!decoded.email_verified) {
    return false;
  }
  const email = (decoded.email || '').trim().toLowerCase();
  if (email && getAllowedAdminEmails().includes(email)) {
    return true;
  }
  const adminDoc = await adminDb.collection('admins').doc(decoded.uid).get();
  if (adminDoc.exists && adminDoc.data()?.role === 'admin') {
    return true;
  }
  if (email) {
    const inviteDoc = await adminDb.collection('authorized_admins').doc(email).get();
    if (inviteDoc.exists) {
      return true;
    }
  }
  return false;
}

export async function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação administrativa obrigatória.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    await runWithAuthToken(token, async () => {
      const allowed = await isAuthorizedAdmin(decoded);
      if (!allowed) {
        res.status(403).json({
          error: 'Acesso negado. Esta conta não possui permissão de administrador.',
        });
        return;
      }

      // Ensure admin document exists for bootstrapped owner
      const adminRef = adminDb.collection('admins').doc(decoded.uid);
      const snap = await adminRef.get();
      if (!snap.exists) {
        await adminRef.set({
          uid: decoded.uid,
          email: decoded.email || '',
          name: decoded.name || 'Administrador',
          role: 'admin',
          createdAt: new Date().toISOString(),
        });
      }

      req.adminUser = decoded;
      next();
    });
  } catch (err) {
    console.error('Erro ao validar token administrativo:', err);
    res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
  }
}
