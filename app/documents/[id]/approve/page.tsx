import { redirect } from 'next/navigation';

// Ancienne page d'approbation en double : tout passe par /approbateur
export default function ApprovePage() {
  redirect('/approbateur');
}
