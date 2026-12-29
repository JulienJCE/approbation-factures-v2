import { NextRequest, NextResponse } from 'next/server';
import { canApproveDocument, canViewDocument, requireUser } from '@/lib/auth';
import { createDocument, getApprobateurs, getDocuments, getVisaRouting, getPersonneById } from '@/lib/db';
import { clientIp, isBlocked, recordFailure } from '@/lib/rate-limit';
import { put } from '@vercel/blob';
import { sendApprovalRequestEmail, sendVisaApprovedToPayables } from '@/lib/email';
import { applyStamp, imageToPdf } from '@/lib/pdf-stamp';

/**
 * Deux façons de soumettre, chacune avec sa propre vérification :
 * - facture (Volet 1) : session comptabilité ou admin
 * - dépense Visa (Volet 2) : code d'accès secret, sans connexion
 */
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const type = formData.get('type');
    // Le nom sert de chemin dans le stockage et d'objet de courriel
    const fileName = String(formData.get('fileName') || '').replace(/[\\/\r\n]+/g, '-').slice(0, 200);

    let finalApprouveurId: string;
    let finalUploadedBy: string;
    let finalUploadedByEmail: string | undefined;
    let routing: ReturnType<typeof getVisaRouting> = null;

    if (type === 'invoice') {
      const { user, denied } = await requireUser({ roles: ['admin', 'comptabilite'] });
      if (denied) return denied;
      finalApprouveurId = String(formData.get('approuveurId') || '');
      if (!(await getApprobateurs()).some((p) => p.id === finalApprouveurId)) {
        return NextResponse.json({ error: 'Approbateur invalide' }, { status: 400 });
      }
      finalUploadedBy = user.name;
      finalUploadedByEmail = user.email;
    } else if (type === 'visa') {
      const key = `visa:${clientIp(request)}`;
      if (isBlocked(key)) {
        return NextResponse.json({ error: 'Trop d’essais. Réessayez dans 15 minutes.' }, { status: 429 });
      }
      routing = getVisaRouting(String(formData.get('visaCode') || ''));
      const employe = routing && (await getPersonneById(routing.employeId));
      if (!routing || !employe) {
        recordFailure(key);
        return NextResponse.json({ error: 'Code Visa invalide' }, { status: 400 });
      }
      finalApprouveurId = routing.approuveurId;
      finalUploadedBy = employe.nom;
      finalUploadedByEmail = employe.email;
    } else {
      return NextResponse.json({ error: 'Type de document invalide' }, { status: 400 });
    }

    if (!(file instanceof File) || file.size === 0 || !fileName) {
      return NextResponse.json({ error: 'Fichier requis' }, { status: 400 });
    }
    const isPdf = Buffer.from(await file.slice(0, 1024).arrayBuffer()).includes('%PDF-');
    const isPhoto = type === 'visa' && ['image/jpeg', 'image/jpg', 'image/png'].includes(file.type.toLowerCase());
    if (!isPdf && !isPhoto) {
      return NextResponse.json(
        { error: type === 'visa' ? 'Format non supporté — utilisez un PDF ou une photo JPG/PNG' : 'Le fichier doit être un PDF' },
        { status: 400 }
      );
    }

    // Champs spécifiques aux dépenses Visa (Volet 2)
    const amountRaw = formData.get('amount') as string;
    const amountTpsRaw = formData.get('amountTps') as string;
    const amountTvqRaw = formData.get('amountTvq') as string;
    const category = (formData.get('category') as string) || undefined;
    const categoryOtherDescription = (formData.get('categoryOtherDescription') as string) || undefined;
    const expenseExplanation = (formData.get('expenseExplanation') as string) || undefined;
    const cardType = formData.get('cardType') === 'personal' ? 'personal' : 'company';

    // Validation des champs Volet 2
    let amount: number | undefined;
    let amountTps: number | undefined;
    let amountTvq: number | undefined;
    if (type === 'visa') {
      amount = amountRaw ? parseFloat(amountRaw) : undefined;
      amountTps = amountTpsRaw ? parseFloat(amountTpsRaw) : undefined;
      amountTvq = amountTvqRaw ? parseFloat(amountTvqRaw) : undefined;

      if (amount === undefined || isNaN(amount) || amount <= 0) {
        return NextResponse.json({ error: 'Montant invalide' }, { status: 400 });
      }
      if ((amountTps !== undefined && isNaN(amountTps)) || (amountTvq !== undefined && isNaN(amountTvq))) {
        return NextResponse.json({ error: 'Montant de taxe invalide' }, { status: 400 });
      }
      if (!category) {
        return NextResponse.json({ error: 'Catégorie requise' }, { status: 400 });
      }
      if (category === 'Autre' && !categoryOtherDescription?.trim()) {
        return NextResponse.json({ error: 'Description requise pour la catégorie Autre' }, { status: 400 });
      }
      if (!expenseExplanation?.trim()) {
        return NextResponse.json({ error: 'Explication requise' }, { status: 400 });
      }
    }

    // Uploader le PDF vers Vercel Blob
    const uniqueName = `originals/${Date.now()}-${fileName}`;
    const blob = await put(uniqueName, file, { access: 'public', contentType: 'application/pdf' });
    let pdfUrl = blob.url;

    // Tamponnage du reçu à la capture (Volet 2) :
    // - tampon VISA (bleu, centré) immédiatement
    // - si auto-approbation (Pierjean/Emre) : tampon APPROUVÉ (rouge) ajouté
    //   simultanément, décalé vers le bas pour que les deux restent lisibles
    if (type === 'visa') {
      try {
        const raw = await file.arrayBuffer();
        const mime = (file.type || '').toLowerCase();

        // Photo de reçu (JPG/PNG) → convertie en PDF une page avant tamponnage
        let pdfBytes: Uint8Array | ArrayBuffer = raw;
        if (!isPdf) pdfBytes = await imageToPdf(raw, mime === 'image/png' ? 'image/png' : 'image/jpeg');

        let stampedBytes = await applyStamp(pdfBytes, 'visa');
        if (routing?.autoApprove) {
          const approbateur = await getPersonneById(routing.approuveurId);
          stampedBytes = await applyStamp(
            stampedBytes,
            'approved',
            approbateur?.nom || 'Auto-approuvé',
            new Date(),
            -160
          );
        }
        const stampedName = fileName.replace(/\.(jpe?g|png|pdf|heic)$/i, '') + '.pdf';
        const stampedBlob = await put(`stamped/${Date.now()}-${stampedName}`, Buffer.from(stampedBytes), {
          access: 'public',
          contentType: 'application/pdf',
        });
        pdfUrl = stampedBlob.url;
      } catch (err) {
        // En cas d'échec du tamponnage, on conserve l'original (non bloquant)
        console.error('Stamp-at-capture error (original conservé):', err);
      }
    }

    const doc = await createDocument({
      type,
      fileName,
      approuveurId: finalApprouveurId,
      volet: type === 'visa' ? 2 : 1,
      // Seules les initiales sont conservées : le code est un secret
      visaCode: routing?.initials,
      autoApprove: routing?.autoApprove,
      pdfUrl,
      submittedByName: finalUploadedBy,
      submittedByEmail: finalUploadedByEmail,
      amount,
      amountTps,
      amountTvq,
      category,
      categoryOtherDescription,
      expenseExplanation,
      cardType,
    });

    // Envoyer un email à l'approbateur pour l'aviser (sauf si auto-approuvé)
    let requestEmailSent = false;
    let requestEmailError: string | null = null;

    if (doc.status === 'pending') {
      const approbateur = await getPersonneById(finalApprouveurId);
      if (approbateur) {
        const emailResult = await sendApprovalRequestEmail(
          approbateur.email,
          approbateur.nom,
          fileName,
          finalUploadedBy,
          pdfUrl
        );
        requestEmailSent = emailResult.ok;
        requestEmailError = emailResult.error || null;
      } else {
        requestEmailError = 'Approbateur introuvable';
      }
    } else if (doc.status === 'approved' && type === 'visa' && pdfUrl) {
      // Auto-approbation (PS, EK) : la dépense ne passera jamais par
      // /api/documents/[id]/approve, donc l'envoi vers payables@ doit se faire ici.
      try {
        const approbateur = await getPersonneById(finalApprouveurId);
        const payablesResult = await sendVisaApprovedToPayables(
          fileName,
          approbateur?.nom || 'Auto-approuvé',
          pdfUrl,
          finalUploadedBy,
          amount,
          category,
          cardType
        );
        if (!payablesResult.ok) console.warn('Payables email failed:', payablesResult.error);
      } catch (err) {
        console.error('Payables email error (auto-approve):', err);
      }
    }

    return NextResponse.json({ status: doc.status, requestEmailSent, requestEmailError }, { status: 201 });
  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json({ error: 'Erreur lors de l’enregistrement' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const { user, denied } = await requireUser();
  if (denied) return denied;
  try {
    const volet = request.nextUrl.searchParams.get('volet');
    const status = request.nextUrl.searchParams.get('status');
    const filters: any = {};
    if (volet) filters.volet = parseInt(volet);
    if (status) filters.status = status;
    const documents = await getDocuments(filters);
    return NextResponse.json(
      documents
        .filter((doc) => canViewDocument(user, doc))
        .map((doc) => ({ ...doc, canApprove: canApproveDocument(user, doc) }))
    );
  } catch (error) {
    return NextResponse.json({ error: 'Erreur retrieval' }, { status: 500 });
  }
}
