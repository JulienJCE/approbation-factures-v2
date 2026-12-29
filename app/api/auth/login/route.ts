import { NextRequest, NextResponse } from 'next/server';
import { login } from '@/lib/auth';
import { clearFailures, clientIp, isBlocked, recordFailure } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const { email, password, remember } = await request.json();
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password || password.length > 200) {
      return NextResponse.json({ error: 'Email et mot de passe requis' }, { status: 400 });
    }

    const key = `login:${clientIp(request)}:${email.trim().toLowerCase()}`;
    if (isBlocked(key)) {
      return NextResponse.json({ error: 'Trop d’essais. Réessayez dans 15 minutes.' }, { status: 429 });
    }

    const result = await login(email, password, remember === true);
    if (!result.ok) {
      recordFailure(key);
      return NextResponse.json(
        {
          error:
            result.reason === 'reset_required'
              ? 'Ce mot de passe temporaire n’est plus valide. Utilisez « Mot de passe oublié? » pour en recevoir un nouveau.'
              : 'Email ou mot de passe incorrect',
        },
        { status: 401 }
      );
    }

    clearFailures(key);
    return NextResponse.json(result.user);
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Service de connexion indisponible' }, { status: 503 });
  }
}
