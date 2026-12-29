/**
 * Session utilisateur côté navigateur.
 *
 * sessionStorage est effacé dès que l'application installée sur un téléphone
 * est fermée : sans mémorisation, il faudrait se reconnecter à chaque
 * ouverture. « Rester connecté » conserve donc l'utilisateur 30 jours dans
 * localStorage. Sans cette option, le comportement d'origine est inchangé.
 *
 * Ces données servent seulement à l'AFFICHAGE (nom, menus). La protection est
 * le cookie signé vérifié par le serveur (lib/auth.ts).
 */
const KEY = 'user';
const REMEMBER_KEY = 'appro.user';
const REMEMBER_DAYS = 30;

export function getSessionUser(): any | null {
  try {
    const current = sessionStorage.getItem(KEY);
    if (current) return JSON.parse(current);

    const saved = localStorage.getItem(REMEMBER_KEY);
    if (!saved) return null;
    const { user, expiresAt } = JSON.parse(saved);
    if (!user || !expiresAt || Date.now() > expiresAt) {
      localStorage.removeItem(REMEMBER_KEY);
      return null;
    }
    sessionStorage.setItem(KEY, JSON.stringify(user));
    return user;
  } catch {
    return null;
  }
}

export function saveSessionUser(user: any, remember: boolean) {
  sessionStorage.setItem(KEY, JSON.stringify(user));
  try {
    if (remember) {
      const expiresAt = Date.now() + REMEMBER_DAYS * 24 * 60 * 60 * 1000;
      localStorage.setItem(REMEMBER_KEY, JSON.stringify({ user, expiresAt }));
    } else {
      localStorage.removeItem(REMEMBER_KEY);
    }
  } catch {
    // Stockage local indisponible : la session courante suffit
  }
}

export function isRemembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) !== null;
  } catch {
    return false;
  }
}

export function clearSessionUser() {
  try {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(REMEMBER_KEY);
  } catch {
    // rien à effacer
  }
}

/**
 * fetch pour les routes protégées. Session expirée ou mot de passe à changer :
 * redirige, et la promesse ne se résout jamais (la page est en train de partir).
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status === 401) {
    clearSessionUser();
    window.location.replace('/login');
    return new Promise(() => {});
  }
  if (response.status === 403) {
    const body = await response.clone().json().catch(() => null);
    if (body?.code === 'password_change_required') {
      window.location.replace('/change-password');
      return new Promise(() => {});
    }
  }
  return response;
}

/** Vrai si APPRO est ouverte depuis son icône (et non dans un onglet). */
export function isInstalledApp(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as any).standalone === true
  );
}
