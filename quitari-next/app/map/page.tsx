import { cookies } from 'next/headers';
import { MapClient } from '@/components/map/MapClient';
import { translate, type Lang } from '@/lib/i18n';

// Language comes from the qlang cookie (default Arabic). Replaced by useLang() once the shell lands.
async function currentLang(): Promise<Lang> {
  const jar = await cookies();
  return jar.get('qlang')?.value === 'fr' ? 'fr' : 'ar';
}

export async function generateMetadata() {
  const lang = await currentLang();
  return { title: translate(lang, 'app.name') };
}

// The map is a client-only island. Schedule data and rail lines load inside it, so
// visiting any other page never downloads them.
export default function MapPage() {
  return <MapClient />;
}
