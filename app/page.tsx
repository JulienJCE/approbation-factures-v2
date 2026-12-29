import Link from 'next/link';
import InstallApp from '@/components/InstallApp';

export default function Home() {
  return (
    <main className="home">
      <img src="/appro-badge.svg" alt="APPRO" className="home-badge" />
      <p className="home-tagline">Approbation des factures et dépenses</p>

      <Link href="/volet2/employe" className="home-btn home-btn-primary">
        Soumettre une dépense
        <small>Avec votre code Visa, sans connexion</small>
      </Link>
      <Link href="/dashboard" className="home-btn home-btn-secondary">
        Approuver ou gérer
        <small>Approbateurs et comptabilité</small>
      </Link>

      <InstallApp />

      <img src="/logo-conteneurs-experts.png" alt="Conteneurs Experts" className="home-logo" />
    </main>
  );
}
