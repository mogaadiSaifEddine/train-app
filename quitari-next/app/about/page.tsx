import Link from 'next/link';
import { cookies } from 'next/headers';
import { LANG_COOKIE, parseLang } from '@/lib/i18n/lang';
import { translate } from '@/lib/i18n';

const LEGAL_SECTIONS = ['s1', 's2', 's3', 's4'] as const;

/**
 * Full notice. The Arabic summary is shown in Arabic. The legal text stays in French
 * in both UI languages, as the original notice did.
 */
export default async function AboutPage() {
  const store = await cookies();
  const lang = parseLang(store.get(LANG_COOKIE)?.value);
  return (
    <article className="about">
      <h1 className="about__title">{translate(lang, 'about.title')}</h1>
      <Link href="/trip" className="about__back">
        {translate(lang, 'about.back')}
      </Link>

      <section className="card about__section" lang="ar" dir="rtl">
        <h2 className="about__heading">{translate('ar', 'about.summary.heading')}</h2>
        <p className="about__body">{translate('ar', 'about.summary')}</p>
      </section>

      <section className="card about__section" lang="fr" dir="ltr">
        <p className="about__caption">{translate('ar', 'about.legal.heading')}</p>
        <h2 className="about__heading">{translate('fr', 'about.legal.heading')}</h2>
        {LEGAL_SECTIONS.map((s) => (
          <div key={s} className="about__legal">
            <h3 className="about__subheading">{translate('fr', `about.legal.${s}.title`)}</h3>
            <p className="about__body">{translate('fr', `about.legal.${s}.body`)}</p>
          </div>
        ))}
      </section>
    </article>
  );
}
