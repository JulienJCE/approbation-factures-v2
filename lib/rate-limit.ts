/**
 * Frein aux essais répétés, en mémoire. Chaque instance Vercel a son propre
 * compteur : c'est un ralentisseur, pas une garantie. La vraie protection vient
 * de codes et de mots de passe impossibles à deviner.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const failures = new Map<string, { count: number; resetAt: number }>();

export function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'inconnue';
}

export function isBlocked(key: string): boolean {
  const entry = failures.get(key);
  return !!entry && entry.resetAt > Date.now() && entry.count >= MAX_FAILURES;
}

export function recordFailure(key: string) {
  const now = Date.now();
  if (failures.size > 5000) failures.clear();
  const entry = failures.get(key);
  if (!entry || entry.resetAt <= now) failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count += 1;
}

export function clearFailures(key: string) {
  failures.delete(key);
}
