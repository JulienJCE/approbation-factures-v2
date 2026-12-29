import { Resend } from 'resend';

// Domaine vérifié dans Resend le 2026-08-04 (DKIM + SPF + MX confirmés).
// Le sous-domaine notifications. ne RECOIT pas de courriel : son MX ne sert
// qu'aux retours techniques d'Amazon SES. Les réponses des approbateurs sont
// donc redirigées vers la boîte des comptes payables.
const FROM_ADDRESS = 'APPRO <no-reply@notifications.conteneursexperts.com>';
const REPLY_TO = process.env.COMPTA_EMAIL || 'payables@conteneursexperts.com';

// Sans clé (déploiement d'essai Vercel), Resend lancerait une erreur dès la
// compilation. Avec cette valeur factice, l'app compile et chaque envoi est refusé.
const resend = new Resend(process.env.RESEND_API_KEY || 're_cle_absente');

/**
 * Nom de pièce jointe : le contenu joint est TOUJOURS le PDF tamponné, même
 * quand l'employé a soumis une photo (converti par imageToPdf à la capture).
 * Sans cette normalisation, la pièce jointe s'appelle « recu.jpg » alors
 * qu'elle contient un PDF — Windows/Outlook tente de l'ouvrir comme image
 * et échoue. Constaté par la comptabilité le 2026-08-20.
 */
function asPdfName(name: string): string {
  return name.replace(/\.(jpe?g|png|heic|heif|webp|pdf)$/i, '') + '.pdf';
}

/** Texte saisi par quelqu'un → sans danger dans le HTML d'un courriel. */
function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function sendResetEmail(
  recipientEmail: string,
  userName: string,
  tempPassword: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <img src="https://approbation-factures-v2.vercel.app/logo-conteneurs-experts.png" alt="Conteneurs Experts" style="height: 80px;">
        </div>
        <h2 style="color: #007bff;">🔑 Réinitialisation de mot de passe</h2>
        <p>Bonjour ${userName},</p>
        <p>Votre mot de passe temporaire pour l'application Approbation de Factures Conteneurs Experts a été réinitialisé.</p>
        <div style="background: #f8f9fa; padding: 15px; border-radius: 4px; margin: 20px 0;">
          <p style="margin: 0;"><strong>Email:</strong> ${recipientEmail}</p>
          <p style="margin: 10px 0 0 0;"><strong>Mot de passe temporaire:</strong> <code style="background: #fff; padding: 4px 8px; border-radius: 3px; font-size: 16px;">${tempPassword}</code></p>
        </div>
        <p><strong>⚠️ Important:</strong> Vous devrez changer ce mot de passe temporaire dès votre prochain login.</p>
        <p><a href="https://approbation-factures-v2.vercel.app/login" style="display: inline-block; background: #007bff; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px; margin-top: 10px;">Se connecter</a></p>
        <hr style="margin-top: 30px; border: none; border-top: 1px solid #ddd;">
        <p style="font-size: 12px; color: #666;">Si vous n'avez pas demandé cette réinitialisation, contactez immédiatement l'administrateur.</p>
      </div>
    `;

    const result = await resend.emails.send({
      from: FROM_ADDRESS,
      replyTo: REPLY_TO,
      to: recipientEmail,
      subject: '🔑 Réinitialisation de votre mot de passe',
      html,
    });

    if (result.error) {
      return { ok: false, error: JSON.stringify(result.error) };
    }
    return { ok: true };
  } catch (error) {
    console.error('Reset email error:', error);
    return { ok: false, error: String(error) };
  }
}

export async function sendApprovalEmail(
  recipientEmail: string,
  documentName: string,
  status: 'approved' | 'rejected',
  approverName: string,
  pdfUrl?: string
): Promise<{ ok: boolean; error?: string; id?: string }> {
  try {
    const isApproved = status === 'approved';
    const subject = isApproved
      ? `✅ Facture approuvée: ${asPdfName(documentName)}`
      : `❌ Facture rejetée: ${asPdfName(documentName)}`;

    const statusText = isApproved ? 'APPROUVÉE' : 'REJETÉE';
    const statusColor = isApproved ? '#28a745' : '#dc3545';

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <img src="https://approbation-factures-v2.vercel.app/logo-conteneurs-experts.png" alt="Conteneurs Experts" style="height: 80px;">
        </div>
        <h2 style="color: ${statusColor};">Facture ${statusText}</h2>
        <p>Bonjour,</p>
        <p>La facture <strong>${esc(asPdfName(documentName))}</strong> a été <strong style="color: ${statusColor};">${statusText.toLowerCase()}</strong> par ${approverName}.</p>
        <p><strong>Date:</strong> ${new Date().toLocaleString('fr-CA', { timeZone: 'America/Toronto' })}</p>
        ${isApproved ? '<p>📎 <strong>La facture tamponnée est jointe à ce courriel.</strong></p>' : ''}
        ${pdfUrl ? `<p><a href="${pdfUrl}" style="display: inline-block; background: ${statusColor}; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px; margin-top: 10px;">📄 Voir le document ${isApproved ? 'tamponné' : ''}</a></p>` : ''}
        <hr style="margin-top: 30px; border: none; border-top: 1px solid #ddd;">
        <p style="font-size: 12px; color: #666;">Ce courriel a été envoyé automatiquement par le système d'approbation Conteneurs Experts.</p>
      </div>
    `;

    // Télécharger le PDF pour le joindre au courriel
    const attachments: Array<{ filename: string; content: string }> = [];
    if (pdfUrl) {
      try {
        const pdfRes = await fetch(pdfUrl);
        if (pdfRes.ok) {
          const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
          attachments.push({
            filename: asPdfName(documentName),
            content: pdfBuffer.toString('base64'),
          });
        }
      } catch (err) {
        console.error('PDF fetch for attachment failed:', err);
        // On continue quand même — email envoyé sans pièce jointe
      }
    }

    const result = await resend.emails.send({
      from: FROM_ADDRESS,
      replyTo: REPLY_TO,
      to: recipientEmail,
      subject,
      html,
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    if (result.error) {
      return { ok: false, error: JSON.stringify(result.error) };
    }

    return { ok: true, id: result.data?.id };
  } catch (error) {
    console.error('Email error:', error);
    return { ok: false, error: String(error) };
  }
}

// Email envoyé à l'approbateur quand une nouvelle facture arrive pour lui
export async function sendApprovalRequestEmail(
  approverEmail: string,
  approverName: string,
  documentName: string,
  uploadedBy: string,
  pdfUrl?: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <img src="https://approbation-factures-v2.vercel.app/logo-conteneurs-experts.png" alt="Conteneurs Experts" style="height: 80px;">
        </div>
        <h2 style="color: #6f42c1;">📋 Nouvelle facture à approuver</h2>
        <p>Bonjour ${approverName},</p>
        <p>Une nouvelle facture a été soumise pour votre approbation par <strong>${esc(uploadedBy)}</strong>.</p>
        <div style="background: #f8f9fa; padding: 15px; border-radius: 4px; margin: 20px 0;">
          <p style="margin: 0;"><strong>Document:</strong> ${esc(asPdfName(documentName))}</p>
          <p style="margin: 10px 0 0 0;"><strong>Date de soumission:</strong> ${new Date().toLocaleString('fr-CA', { timeZone: 'America/Toronto' })}</p>
        </div>
        <p><a href="https://approbation-factures-v2.vercel.app/approbateur" style="display: inline-block; background: #6f42c1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; margin-top: 10px; font-weight: bold;">✅ Approuver la facture</a></p>
        ${pdfUrl ? `<p style="margin-top: 15px;"><a href="${pdfUrl}" style="color: #007bff;">📄 Prévisualiser le document</a></p>` : ''}
        <hr style="margin-top: 30px; border: none; border-top: 1px solid #ddd;">
        <p style="font-size: 12px; color: #666;">Ce courriel a été envoyé automatiquement par le système d'approbation Conteneurs Experts.</p>
      </div>
    `;

    const result = await resend.emails.send({
      from: FROM_ADDRESS,
      replyTo: REPLY_TO,
      to: approverEmail,
      subject: `📋 Nouvelle facture à approuver: ${asPdfName(documentName)}`,
      html,
    });

    if (result.error) {
      return { ok: false, error: JSON.stringify(result.error) };
    }
    return { ok: true };
  } catch (error) {
    console.error('Approval request email error:', error);
    return { ok: false, error: String(error) };
  }
}

// NOUVEAU (2026-08-19) : Email immédiat pour Visa approuvé, envoyé à payables@
// Le PDF tamponné « APPROUVÉ POUR PAIEMENT » est joint pour traitement comptable
export async function sendVisaApprovedToPayables(
  documentName: string,
  approverName: string,
  stampedPdfUrl: string,
  employeeName: string,
  amount?: number,
  category?: string,
  cardType?: 'company' | 'personal'
): Promise<{ ok: boolean; error?: string }> {
  try {
    const amountStr = amount ? `${amount.toFixed(2)} $` : 'N/A';
    const categoryStr = category || 'N/A';
    const isPersonal = cardType === 'personal';
    const cardTypeStr = isPersonal ? 'Carte personnelle' : 'Carte de compagnie';
    const cardTypeColor = isPersonal ? '#dc3545' : '#007bff';

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <img src="https://approbation-factures-v2.vercel.app/logo-conteneurs-experts.png" alt="Conteneurs Experts" style="height: 80px;">
        </div>
        <h2 style="color: #28a745;">✅ Dépense Visa approuvée</h2>
        <p>Bonjour,</p>
        <p>Une dépense Visa a été approuvée et est prête pour traitement comptable.</p>
        <div style="background: #f8f9fa; padding: 15px; border-radius: 4px; margin: 20px 0;">
          <p style="margin: 0;"><strong>Employé:</strong> ${esc(employeeName)}</p>
          <p style="margin: 10px 0 0 0;"><strong>Document:</strong> ${esc(asPdfName(documentName))}</p>
          <p style="margin: 10px 0 0 0;"><strong>Montant:</strong> ${amountStr}</p>
          <p style="margin: 10px 0 0 0;"><strong>Catégorie:</strong> ${esc(categoryStr)}</p>
          <p style="margin: 10px 0 0 0;"><strong>Approuvé par:</strong> ${approverName}</p>
          <p style="margin: 10px 0 0 0;"><strong>Moyen de paiement:</strong> <span style="background: ${cardTypeColor}; color: #fff; padding: 3px 8px; border-radius: 3px; font-size: 13px;">${cardTypeStr}</span></p>
          <p style="margin: 10px 0 0 0;"><strong>Date:</strong> ${new Date().toLocaleString('fr-CA', { timeZone: 'America/Toronto' })}</p>
        </div>
        <p>📎 <strong>Le reçu tamponné est joint à ce courriel.</strong></p>
        <hr style="margin-top: 30px; border: none; border-top: 1px solid #ddd;">
        <p style="font-size: 12px; color: #666;">Ce courriel a été envoyé automatiquement par le système d'approbation Conteneurs Experts.</p>
      </div>
    `;

    // Télécharger et joindre le PDF tamponné
    const attachments: Array<{ filename: string; content: string }> = [];
    try {
      const pdfRes = await fetch(stampedPdfUrl);
      if (pdfRes.ok) {
        const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
        attachments.push({
          filename: asPdfName(documentName),
          content: pdfBuffer.toString('base64'),
        });
      }
    } catch (err) {
      console.error('PDF fetch for payables failed:', err);
      // On continue quand même
    }

    const result = await resend.emails.send({
      from: FROM_ADDRESS,
      replyTo: REPLY_TO,
      to: REPLY_TO, // Envoyer à payables@
      subject: `✅ Dépense Visa approuvée: ${asPdfName(documentName)}`,
      html,
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    if (result.error) {
      return { ok: false, error: JSON.stringify(result.error) };
    }

    return { ok: true };
  } catch (error) {
    console.error('Payables visa email error:', error);
    return { ok: false, error: String(error) };
  }
}

export interface ExpenseBatchRow {
  employeName: string;
  date: string;
  fileName: string;
  amount: number;
  amountTps?: number;
  amountTvq?: number;
  category: string;
  categoryOtherDescription?: string;
  expenseExplanation?: string;
  cardType?: 'company' | 'personal';
  status: string;
  pdfUrl?: string;
}

/**
 * Envoie le récapitulatif mensuel des dépenses Visa à la comptabilité
 * (Christine, payables@). Un seul courriel regroupant toutes les dépenses
 * du mois précédent, tous statuts confondus.
 */
export async function sendMonthlyExpenseBatch(
  toEmail: string,
  periodLabel: string,
  rows: ExpenseBatchRow[]
): Promise<{ ok: boolean; error?: string }> {
  try {
    const fmt = (n?: number) =>
      n != null ? n.toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' }) : '—';

    const statusLabel = (s: string) =>
      s === 'approved' ? '✅ Approuvée' : s === 'rejected' ? '❌ Rejetée' : '⏳ En attente';

    // Badge de moyen de paiement. Les dépenses antérieures au 2026-08-20 n'ont
    // pas de card_type saisi : la colonne par défaut vaut 'company'.
    const cardLabel = (c?: string) =>
      c === 'personal'
        ? '<span style="background:#dc3545;color:#fff;padding:2px 7px;border-radius:3px;font-size:12px;">Personnelle</span>'
        : '<span style="background:#007bff;color:#fff;padding:2px 7px;border-radius:3px;font-size:12px;">Compagnie</span>';

    const totalAmount = rows.reduce((sum, r) => sum + (r.amount || 0), 0);

    const tableRows = rows
      .map(
        (r) => `
        <tr>
          <td style="padding: 8px; border: 1px solid #ddd;">${esc(r.employeName)}</td>
          <td style="padding: 8px; border: 1px solid #ddd; white-space: nowrap;">${r.date}</td>
          <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${fmt(r.amount)}</td>
          <td style="padding: 8px; border: 1px solid #ddd;">${esc(r.category)}${r.category === 'Autre' && r.categoryOtherDescription ? ` (${esc(r.categoryOtherDescription)})` : ''}</td>
          <td style="padding: 8px; border: 1px solid #ddd;">${esc(r.expenseExplanation || '—')}</td>
          <td style="padding: 8px; border: 1px solid #ddd; white-space: nowrap;">${cardLabel(r.cardType)}</td>
          <td style="padding: 8px; border: 1px solid #ddd; white-space: nowrap;">${statusLabel(r.status)}</td>
          <td style="padding: 8px; border: 1px solid #ddd;">${r.pdfUrl ? `<a href="${r.pdfUrl}">📄 Reçu</a>` : '—'}</td>
        </tr>`
      )
      .join('');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 900px; margin: 0 auto;">
        <h2 style="color: #1e90ff;">📊 Récapitulatif du mois — Dépenses Visa</h2>
        <p>Bonjour Christine,</p>
        <p>Voici la vue d'ensemble des dépenses Visa de la période <strong>${periodLabel}</strong> — ${rows.length} dépense${rows.length > 1 ? 's' : ''} au total.</p>
        <div style="background: #fff8e1; border-left: 4px solid #ffc107; padding: 12px 16px; margin: 16px 0; font-size: 13px;">
          <strong>Ce courriel est un récapitulatif, pas une demande de traitement.</strong><br>
          Chaque dépense approuvée vous a déjà été envoyée individuellement, avec son reçu tamponné en pièce jointe, au moment de son approbation. Ce tableau sert à boucler le mois et à repérer ce qui serait resté en attente.
        </div>
        <table style="border-collapse: collapse; width: 100%; font-size: 13px;">
          <thead>
            <tr style="background: #f0f4f8;">
              <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Employé</th>
              <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Date</th>
              <th style="padding: 8px; border: 1px solid #ddd; text-align: right;">Montant</th>
              <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Catégorie</th>
              <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Explication</th>
              <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Moyen de paiement</th>
              <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Statut</th>
              <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Reçu</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
          <tfoot>
            <tr style="background: #f0f4f8; font-weight: bold;">
              <td style="padding: 8px; border: 1px solid #ddd;" colspan="2">TOTAL</td>
              <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${fmt(totalAmount)}</td>
              <td style="padding: 8px; border: 1px solid #ddd;" colspan="5"></td>
            </tr>
          </tfoot>
        </table>
        <p style="margin-top: 20px; font-size: 13px; color: #444;">Les dépenses en attente ou rejetées figurent au tableau pour donner la vue complète du mois. Les montants de taxes ne sont pas ventilés ici — l'employé saisit le montant total et la ventilation se fait au codage comptable.</p>
        <hr style="margin-top: 30px; border: none; border-top: 1px solid #ddd;">
        <p style="font-size: 12px; color: #666;">Ce courriel a été envoyé automatiquement par le système d'approbation Conteneurs Experts le 1er du mois.</p>
      </div>
    `;

    const result = await resend.emails.send({
      from: FROM_ADDRESS,
      replyTo: REPLY_TO,
      to: toEmail,
      subject: `📊 Récapitulatif du mois — Dépenses Visa ${periodLabel} (${rows.length} dépense${rows.length > 1 ? 's' : ''})`,
      html,
    });

    if (result.error) {
      return { ok: false, error: JSON.stringify(result.error) };
    }
    return { ok: true };
  } catch (error) {
    console.error('Monthly expense batch email error:', error);
    return { ok: false, error: String(error) };
  }
}
