import { NextResponse } from 'next/server';
import { canApproveDocument, canViewDocument, requireUser } from '@/lib/auth';
import { getDocumentById } from '@/lib/db';

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const { user, denied } = await requireUser();
  if (denied) return denied;
  try {
    const document = await getDocumentById(params.id);
    // Même réponse pour « inexistant » et « pas à vous »
    if (!document || !canViewDocument(user, document)) {
      return NextResponse.json({ error: 'Document introuvable' }, { status: 404 });
    }
    return NextResponse.json({ ...document, canApprove: canApproveDocument(user, document) });
  } catch (error) {
    console.error('Document error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
