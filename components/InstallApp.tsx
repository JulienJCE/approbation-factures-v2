'use client';

import { useEffect, useState } from 'react';
import { isInstalledApp } from '@/lib/session';

type Mode = 'hidden' | 'prompt' | 'ios' | 'android' | 'desktop';

export default function InstallApp() {
  const [mode, setMode] = useState<Mode>('hidden');
  const [installEvent, setInstallEvent] = useState<any>(null);

  useEffect(() => {
    if (isInstalledApp()) return;

    const ua = navigator.userAgent;
    // Un iPad récent s'annonce comme un Mac, mais il est tactile
    const isIos = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    setMode(isIos ? 'ios' : /android/i.test(ua) ? 'android' : 'desktop');

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e);
      setMode('prompt');
    };
    const onInstalled = () => setMode('hidden');
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (mode === 'hidden') return null;

  const install = async () => {
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    setInstallEvent(null);
    setMode(outcome === 'accepted' ? 'hidden' : /android/i.test(navigator.userAgent) ? 'android' : 'desktop');
  };

  return (
    <section className="install-card">
      <h2>Installer APPRO</h2>
      {mode === 'prompt' && (
        <button type="button" className="home-btn home-btn-secondary" onClick={install}>
          Installer sur cet appareil
        </button>
      )}
      {mode === 'ios' && (
        <ol>
          <li>Ouvrez cette page dans Safari.</li>
          <li>Touchez le bouton Partager.</li>
          <li>Choisissez « Sur l'écran d'accueil », puis « Ajouter ».</li>
        </ol>
      )}
      {mode === 'android' && (
        <ol>
          <li>Ouvrez cette page dans Chrome.</li>
          <li>Touchez le menu ⋮ en haut à droite.</li>
          <li>Choisissez « Ajouter à l'écran d'accueil » ou « Installer l'application ».</li>
        </ol>
      )}
      {mode === 'desktop' && (
        <p>Dans Chrome ou Edge, cliquez sur l'icône d'installation à droite de la barre d'adresse.</p>
      )}
    </section>
  );
}
