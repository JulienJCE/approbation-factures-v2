import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendResetEmail } from '@/lib/email';
import { generateTempPassword, hashPassword } from '@/lib/passwords';

// Même réponse dans tous les cas : ne révèle pas quels comptes existent
const reply = () =>
  NextResponse.json({ success: true, message: 'Si cet email existe, un mot de passe temporaire a été envoyé.' });

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();
    if (typeof email !== 'string' || !email) {
      return NextResponse.json({ error: 'Email requis' }, { status: 400 });
    }

    // Un envoi au plus par 2 minutes : évite d'inonder la boîte d'un collègue
    const rows = await db`
      SELECT id, name, email FROM users
      WHERE LOWER(email) = ${email.trim().toLowerCase()}
        AND NOT (must_change_password AND password_hash LIKE 'scrypt$%'
                 AND updated_at > NOW() - INTERVAL '2 minutes')
    `;
    if (!rows.length) return reply();

    const user = rows[0];
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    // Envoyer AVANT d'enregistrer : si le courriel échoue, l'ancien accès reste bon
    const sent = await sendResetEmail(user.email, user.name, tempPassword);
    if (!sent.ok) {
      console.error('Reset email not sent:', sent.error);
      return reply();
    }
    await db`
      UPDATE users SET password_hash = ${passwordHash}, must_change_password = true, updated_at = NOW()
      WHERE id = ${user.id}
    `;
    return reply();
  } catch (error) {
    console.error('Reset password error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
