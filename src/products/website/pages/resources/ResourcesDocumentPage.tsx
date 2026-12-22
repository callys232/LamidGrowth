import { DocumentPageLayout } from '../../../../shared/content/DocumentPageLayout';
import type { DocumentPageProps } from '../../../../shared/content/types';
import content from './content.json';
import { InfoPage, fromContent } from '../info/InfoPage';
import {
  ResourcesHeroSlide,
  InsightsSlide1,
  GuidesSlide2,
  ImproveDecisionQualitySlide3,
} from './slides';

/** /resources — sections in reading order. */
export function ResourcesDocumentPage({ embedded = false }: DocumentPageProps) {
  if (!embedded)
    return (
      <InfoPage
        content={fromContent(content, {
          eyebrow: 'Resources',
          primary: { label: 'Get started free', to: '/signup' },
          secondary: { label: 'Contact us', to: '/contact' },
        })}
      />
    );
  return (
    <DocumentPageLayout
      page={content}
      embedded={embedded}
      hero={<ResourcesHeroSlide embedded={embedded} />}
    >
      <InsightsSlide1 embedded={embedded} />
      <GuidesSlide2 embedded={embedded} />
      <ImproveDecisionQualitySlide3 embedded={embedded} />
    </DocumentPageLayout>
  );
}
