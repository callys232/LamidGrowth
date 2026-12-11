import { Link } from 'react-router-dom';
import { SkeletonCards } from '../../../../shared/ui/Skeleton';
import { DocumentPageLayout } from '../../../../shared/content/DocumentPageLayout';
import type { DocumentPageProps } from '../../../../shared/content/types';
import content from './content.json';
import { BundleBuilder } from './BundleBuilder';
import {
  PricingCards,
  PricingCompare,
  PricingAssist,
  PricingHelp,
  PricingHero,
  PricingNav,
  PricingTiers,
} from './PricingFlow';
import {
  PricingHeroSlide,
  PersonalSlide1,
  ProfessionalSlide2,
  TeamSlide3,
  ExpandTheOsNotACollectionOfSeparateProductsSlide4,
} from './slides';
import { usePublicBillables } from './usePublicBillables';
import './bundle-builder.css';
import './pricing-flow.css';
import '../motion.css';
import { PricingExplainer } from '../../../pricing/components/PricingExplainer';

/** /pricing follows a HubSpot-style pricing flow (see PricingFlow.tsx): hero, sticky plan bar,
 * tier cards, live price cards, bundle calculator, the full billables table, then the closing
 * band. Embedded mode (the collapsed reference used on other pages) stays pure canonical copy. */
export function PricingDocumentPage({ embedded = false }: DocumentPageProps) {
  if (embedded) {
    return (
      <DocumentPageLayout page={content} embedded hero={<PricingHeroSlide embedded />}>
        <PersonalSlide1 embedded />
        <ProfessionalSlide2 embedded />
        <TeamSlide3 embedded />
        <ExpandTheOsNotACollectionOfSeparateProductsSlide4 embedded />
      </DocumentPageLayout>
    );
  }
  return <PricingPage />;
}

function PricingPage() {
  const { billables, bundles, error } = usePublicBillables();
  const closing = content.sections[content.sections.length - 1];
  const [closingTitle, closingBody] = closing.paragraphs;
  return (
    <DocumentPageLayout page={content} hero={<PricingHero />} nav={<PricingNav />}>
      <PricingTiers />
      <PricingExplainer
        unitPriceMinor={billables?.pointsUnitPriceMinor}
        currency={billables?.currency}
      />
      <PricingCards billables={billables} bundles={bundles} error={error} />
      <section className="pricing-block" id="bundle" aria-labelledby="pricing-bundle-title">
        <header className="pricing-block-head">
          <h2 id="pricing-bundle-title">Create a Bundle</h2>
        </header>
        {billables ? (
          <BundleBuilder billables={billables} />
        ) : (
          !error && <SkeletonCards count={2} />
        )}
        <PricingAssist
          lead="Need help picking engines for a bundle?"
          links={[
            { to: '/product', label: 'Browse the engines' },
            { to: '/contact', label: 'Talk to our team' },
            { to: '/support', label: 'Contact support' },
          ]}
        />
      </section>
      <PricingCompare billables={billables} />
      <PricingHelp />
      <section className="pricing-close" aria-labelledby="pricing-close-title">
        <h2 id="pricing-close-title" data-source-paragraph={closingTitle.sourceParagraph}>
          {closingTitle.text}
        </h2>
        <p data-source-paragraph={closingBody.sourceParagraph}>{closingBody.text}</p>
        <div className="pricing-close-actions">
          <Link className="button button-primary" to="/signup">
            Get Started Free
          </Link>
          <Link className="button button-secondary" to="/contact">
            Talk to our team
          </Link>
          <Link className="button button-secondary" to="/demo">
            Get a Demo
          </Link>
          <Link className="button button-secondary" to="/support">
            Contact support
          </Link>
          <Link className="button button-secondary" to="/help">
            Help centre
          </Link>
        </div>
      </section>
    </DocumentPageLayout>
  );
}
