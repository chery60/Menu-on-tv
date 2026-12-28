import { ArrowRight } from 'lucide-react';
import { CafeDemo } from '@/components/demo/cafe-demo';
import { EarlyAccess } from '@/components/home/early-access';
import { TextCells } from '@/components/pages/text-cells';
import { demoPage, hero } from '@/content/site-content';
import { pageMetadata } from '@/lib/page-metadata';
import { breadcrumbJsonLd, pageJsonLd, serializeJsonLd } from '@/lib/structured-data';

const NOTES = { id: 'demo-notes', title: demoPage.notesTitle, items: demoPage.notes, numbered: true } as const;

const PATH = '/demo';

export const metadata = pageMetadata({ ...demoPage.meta, path: PATH });

/** The live demo inside the site: the sample café in 3D, with its menu on the wall TV and an owner's phone to change it from. */
export default function DemoPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(pageJsonLd(breadcrumbJsonLd({ name: demoPage.meta.title, path: PATH }))) }} />
      <section className="mtv-cafe-section mtv-on-night" aria-labelledby="page-title">
        <CafeDemo labels={demoPage}>
          <h1 id="page-title" className="mtv-h1 mtv-cafe-title">
            {demoPage.title}
          </h1>
          <p className="mtv-lead">{demoPage.lead}</p>
          <a href={hero.primary.href} className="mtv-btn mtv-btn-primary">
            {hero.primary.label}
            <ArrowRight aria-hidden="true" />
          </a>
        </CafeDemo>
      </section>
      <TextCells section={NOTES} />
      <EarlyAccess />
    </>
  );
}
