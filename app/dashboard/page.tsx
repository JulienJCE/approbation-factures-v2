'use client';

export const dynamic = 'force-dynamic';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getSessionUser, clearSessionUser, apiFetch } from '@/lib/session';

export default function Dashboard() {
  const [user, setUser] = useState<any>(null);
  const [documents, setDocuments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearSessionUser();
    router.push('/login');
  };

  useEffect(() => {
    // Vérifier le user de test
    const sessionUser = getSessionUser();
    if (!sessionUser) {
      router.push('/login');
      return;
    }

    setUser(sessionUser);

    // Charger les documents depuis la vraie base de données
    apiFetch('/api/documents')
      .then(r => r.json())
      .then((docs) => setDocuments(Array.isArray(docs) ? docs : []))
      .catch(err => console.error('Erreur chargement documents:', err))
      .finally(() => setLoading(false));
  }, [router]);

  if (!user) return <div>Loading...</div>;

  const isAccounting = user.role === 'admin' || user.role === 'comptabilite';

  return (
    <div className="page" style={{ padding: '2rem' }}>
      <img
        src="/appro-logo.svg"
        alt="APPRO — Approbation des factures et dépenses"
        style={{ height: '80px', width: 'auto', marginBottom: '1.25rem' }}
      />
      <div className="dash-header">
        <div className="dash-identity">
          <div>
            <h1 style={{ margin: 0 }}>Dashboard</h1>
            <p style={{ margin: '0.25rem 0 0 0' }}>Bienvenue, {user.name}</p>
            <p style={{ fontSize: '0.9rem', color: '#666', margin: 0 }}>{user.email}</p>
          </div>
          <img
            src="/logo-conteneurs-experts.png"
            alt="Conteneurs Experts"
            style={{ height: '72px', width: 'auto' }}
          />
        </div>
        <div className="dash-account-actions">
          <Link
            href="/change-password"
            style={{
              padding: '0.5rem 1rem',
              backgroundColor: '#6c757d',
              color: 'white',
              textDecoration: 'none',
              borderRadius: '4px',
              fontSize: '0.9rem',
            }}
          >
            🔑 Mot de passe
          </Link>
          <button 
            onClick={handleLogout}
            style={{
              padding: '0.5rem 1rem',
              backgroundColor: '#dc3545',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer'
            }}
          >
            🚪 Logout
          </button>
        </div>
      </div>

      <div style={{ marginBottom: '2rem' }}>
        <h2>Actions</h2>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          {isAccounting && (
          <Link 
            href="/volet1/comptabilite"
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: '#007bff',
              color: 'white',
              textDecoration: 'none',
              borderRadius: '4px'
            }}
          >
            📤 Upload Factures (Payables)
          </Link>
          )}
          <Link 
            href="/volet2/employe"
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: '#28a745',
              color: 'white',
              textDecoration: 'none',
              borderRadius: '4px'
            }}
          >
            📝 Visa Dépenses
          </Link>
          <Link 
            href="/approbateur"
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: '#6f42c1',
              color: 'white',
              textDecoration: 'none',
              borderRadius: '4px'
            }}
          >
            ✅ Approbation
          </Link>
          {isAccounting && (
          <Link 
            href="/christine/expenses"
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: '#1e90ff',
              color: 'white',
              textDecoration: 'none',
              borderRadius: '4px'
            }}
          >
            💳 Comptabilité Visa
          </Link>
          )}
          <Link 
            href="/notifications"
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: '#fd7e14',
              color: 'white',
              textDecoration: 'none',
              borderRadius: '4px'
            }}
          >
            🔔 Mes notifications
          </Link>
        </div>
      </div>

      <div style={{ marginBottom: '2rem' }}>
        <h2>Statistiques</h2>
        <p>Documents totaux: {documents.length}</p>
      </div>

      <div>
        <h2>Documents Récents</h2>
        {loading ? (
          <p>Chargement...</p>
        ) : documents.length > 0 ? (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #ccc' }}>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>Nom</th>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>Type</th>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {documents.slice(0, 5).map((doc: any) => (
                <tr key={doc.id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '0.5rem' }}>
                    <Link href={`/documents/${doc.id}`} style={{ color: '#007bff' }}>
                      {doc.fileName}
                    </Link>
                  </td>
                  <td style={{ padding: '0.5rem' }}>{doc.type}</td>
                  <td style={{ padding: '0.5rem' }}>{doc.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Aucun document</p>
        )}
      </div>
    </div>
  );
}
