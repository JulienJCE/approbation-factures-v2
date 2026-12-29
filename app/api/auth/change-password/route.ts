import { NextRequest, NextResponse } from 'next/server';
import { changePassword, requireUser } from '@/lib/auth';

export async function POST(request: NextRequest) {
  const { user, denied } = await requireUser({ allowPasswordChange: true });
  if (denied) return denied;
  try {
    const { oldPassword, newPassword } = await request.json();
    if (typeof oldPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length > 200) {
      return NextResponse.json({ error: 'Champs manquants' }, { status: 400 });
    }
    // Le compte modifié est TOUJOURS celui de la session, jamais un courriel reçu
    const result = await changePassword(user, oldPassword, newPassword);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Change password error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
