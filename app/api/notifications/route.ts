export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';

export async function GET() {
  const { user, denied } = await requireUser();
  if (denied) return denied;
  const all = user.role === 'admin' || user.role === 'comptabilite';
  try {
    const result = await db`
      SELECT jc.*, d.file_name, d.status as doc_status
      FROM journal_courriels jc
      JOIN documents d ON jc.document_id = d.id
      WHERE ${all} OR d.approuveur_id = ${user.personneId ?? ''} OR LOWER(d.submitted_by_email) = ${user.email.toLowerCase()}
      ORDER BY jc.sent_at DESC
      LIMIT 50
    `;
    return NextResponse.json(result);
  } catch (error) {
    console.error('Erreur notifications:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
