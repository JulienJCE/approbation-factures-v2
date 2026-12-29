export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { getApprobateurs } from '@/lib/db';

export async function GET() {
  const { denied } = await requireUser();
  if (denied) return denied;
  try {
    const approuveurs = await getApprobateurs();
    return NextResponse.json(approuveurs);
  } catch (error) {
    return NextResponse.json({ error: 'Erreur' }, { status: 500 });
  }
}
// Build timestamp: Wed Jul 22 19:58:25 UTC 2026
