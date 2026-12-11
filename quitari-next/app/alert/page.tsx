import { cookies } from 'next/headers';
import { AlertScreen } from '@/components/alert/AlertScreen';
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

export default function AlertPage() {
  return <AlertScreen />;
}
