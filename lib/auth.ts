import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { db, getPersonneByEmail } from './db';
import { hashPassword, isLegacyHash, verifyPassword } from './passwords';
import type { Document } from './types';

/**
 * Connexion vérifiée par le SERVEUR.
 *
 * Le navigateur reçoit un cookie signé (HttpOnly) qu'il ne peut ni lire ni
 * fabriquer. Chaque appel protégé relit l'utilisateur en base : un changement de
 * rôle ou de mot de passe prend donc effet immédiatement.
 */
const COOKIE = 'appro_session';
const HOURS = 60 * 60;
const SHORT_SESSION = 12 * HOURS;
const LONG_SESSION = 30 * 24 * HOURS;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'approbateur' | 'comptabilite';
  canApprove: boolean;
  mustChangePassword: boolean;
}

/** Utilisateur connecté, relié à sa fiche de routage (lib/db.ts) s'il en a une. */
export interface SessionUser extends AuthUser {
  personneId: string | null;
  remember: boolean;
}

export class ConfigError extends Error {}

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new ConfigError('AUTH_SECRET manquant ou trop court');
  return value;
}

function hmac(data: string): string {
  return crypto.createHmac('sha256', secret()).update(data).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Change avec le mot de passe : les anciennes sessions tombent d'elles-mêmes. */
const passwordStamp = (passwordHash: string) => hmac(`pw:${passwordHash}`).slice(0, 22);

function toAuthUser(row: any): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    canApprove: row.can_approve,
    mustChangePassword: row.must_change_password,
  };
}

function startSession(userId: string, passwordHash: string, remember: boolean) {
  const maxAge = remember ? LONG_SESSION : SHORT_SESSION;
  const payload = Buffer.from(
    JSON.stringify({ u: userId, p: passwordStamp(passwordHash), r: remember, e: Math.floor(Date.now() / 1000) + maxAge })
  ).toString('base64url');
  cookies().set(COOKIE, `${payload}.${hmac(`session:${payload}`)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    // Sans « Rester connecté », le cookie disparaît à la fermeture du navigateur
    ...(remember ? { maxAge } : {}),
  });
}

export function endSession() {
  cookies().delete(COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = cookies().get(COOKIE)?.value;
  if (!token) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature || !safeEqual(signature, hmac(`session:${payload}`))) return null;

  const { u, p, r, e } = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (typeof e !== 'number' || e * 1000 < Date.now()) return null;

  const rows = await db`
    SELECT id, email, name, role, can_approve, must_change_password, password_hash
    FROM users WHERE id = ${u}
  `;
  if (!rows.length || !safeEqual(p, passwordStamp(rows[0].password_hash))) return null;

  const user = toAuthUser(rows[0]);
  const personne = await getPersonneByEmail(user.email);
  return { ...user, name: personne?.nom || user.name, personneId: personne?.id || null, remember: !!r };
}

type Guard = { user: SessionUser; denied?: undefined } | { user?: undefined; denied: NextResponse };

const deny = (status: number, error: string, code?: string): Guard => ({
  denied: NextResponse.json({ error, code }, { status }),
});

/** À appeler au début de TOUTE route protégée. Refuse par défaut. */
export async function requireUser(
  options: { roles?: AuthUser['role'][]; allowPasswordChange?: boolean } = {}
): Promise<Guard> {
  let user: SessionUser | null;
  try {
    user = await getSessionUser();
  } catch (error) {
    console.error('Session error:', error);
    return deny(503, 'Service de connexion indisponible');
  }
  if (!user) return deny(401, 'Connexion requise', 'login_required');
  if (user.mustChangePassword && !options.allowPasswordChange) {
    return deny(403, 'Vous devez d’abord changer votre mot de passe', 'password_change_required');
  }
  if (options.roles && !options.roles.includes(user.role)) return deny(403, 'Accès refusé');
  return { user };
}

const seesEverything = (user: SessionUser) => user.role === 'admin' || user.role === 'comptabilite';

export function canViewDocument(user: SessionUser, doc: Document): boolean {
  return (
    seesEverything(user) ||
    (user.personneId !== null && doc.approuveurId === user.personneId) ||
    doc.submittedByEmail?.toLowerCase() === user.email.toLowerCase()
  );
}

/** Seul l'approbateur désigné approuve — même un admin ne peut pas le remplacer. */
export function canApproveDocument(user: SessionUser, doc: Document): boolean {
  return doc.status === 'pending' && user.personneId !== null && doc.approuveurId === user.personneId;
}

export type LoginResult = { ok: true; user: AuthUser } | { ok: false; reason: 'invalid' | 'reset_required' };

export async function login(email: string, password: string, remember: boolean): Promise<LoginResult> {
  secret(); // échoue tout de suite si la configuration manque
  const rows = await db`
    SELECT id, email, name, role, can_approve, must_change_password, password_hash
    FROM users WHERE LOWER(email) = ${email.trim().toLowerCase()}
  `;
  if (!rows.length) {
    await hashPassword(password); // même durée que pour un compte existant
    return { ok: false, reason: 'invalid' };
  }

  const row = rows[0];
  if (!(await verifyPassword(password, row.password_hash))) return { ok: false, reason: 'invalid' };

  let passwordHash: string = row.password_hash;
  if (isLegacyHash(passwordHash)) {
    // Les anciens mots de passe TEMPORAIRES (« BleuLoup42! ») se devinent : refusés.
    if (row.must_change_password) return { ok: false, reason: 'reset_required' };
    passwordHash = await hashPassword(password);
    await db`UPDATE users SET password_hash = ${passwordHash}, updated_at = NOW() WHERE id = ${row.id}`;
  }

  startSession(row.id, passwordHash, remember);
  return { ok: true, user: toAuthUser(row) };
}

export async function changePassword(
  user: SessionUser,
  oldPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  const rows = await db`SELECT password_hash FROM users WHERE id = ${user.id}`;
  if (!rows.length || !(await verifyPassword(oldPassword, rows[0].password_hash))) {
    return { ok: false, error: 'Ancien mot de passe incorrect' };
  }
  if (newPassword.length < 8) {
    return { ok: false, error: 'Le nouveau mot de passe doit avoir au moins 8 caractères' };
  }
  if (newPassword === oldPassword) {
    return { ok: false, error: 'Le nouveau mot de passe doit être différent de l’ancien' };
  }
  const passwordHash = await hashPassword(newPassword);
  await db`
    UPDATE users SET password_hash = ${passwordHash}, must_change_password = false, updated_at = NOW()
    WHERE id = ${user.id}
  `;
  startSession(user.id, passwordHash, user.remember);
  return { ok: true };
}
