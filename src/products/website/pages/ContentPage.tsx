import { useState, type CSSProperties, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { pageTheme } from '../../../pageThemes';
import { CanonicalCopy } from '../../../shared/content/CanonicalCopy';
import { heroScene } from '../../../shared/content/heroScene';
import { useImageReveal } from '../../../shared/visuals/useImageReveal';
import '../../../shared/content/hero-scene.css';
import { sourcePage } from '../../../shared/content/sourcePage';
import { HumanControlPill } from '../../../shared/brand/HumanControlPill';
import { Footer } from '../../../shared/layout/Footer';
import { PublicHeader } from '../../../shared/layout/PublicHeader';
import { Cta } from '../../../shared/ui/Cta';
import { HelpSearchSlide } from '../slides/HelpSearchSlide';

/** Public shell; the document registry selects the product's named page composition. */
export function ContentPage({ children }: { children?: ReactNode }) {
  const { pathname } = useLocation();
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const page = sourcePage(normalizedPath);
  // A quiet, abstract brand scene behind the page hero (see hero-scene.css).
  const scene = !children ? heroScene(normalizedPath) : undefined;
  useImageReveal(normalizedPath);
  const [readyPath, setReadyPath] = useState<string | null>(null);
  return (
    <>
      <PublicHeader />
      <main
        id="main"
        className="content-page"
        data-page-theme={pageTheme(normalizedPath)}
        data-hero-scene={scene ? '' : undefined}
        style={scene ? ({ '--hero-scene': `url("${scene}")` } as CSSProperties) : undefined}
      >
        {children && (
          <section id="working-controls" className="canonical-controls">
            {children}
          </section>
        )}
        {page ? (
          children ? (
            <details className="canonical-copy-disclosure">
              <summary>Getting started</summary>
              <CanonicalCopy path={normalizedPath} embedded onReady={setReadyPath} />
            </details>
          ) : (
            <CanonicalCopy path={normalizedPath} onReady={setReadyPath} />
          )
        ) : !children ? (
          <section className="section-wrap">
            <h1>Page not found</h1>
            <Cta to="/">Return home</Cta>
          </section>
        ) : null}
        {normalizedPath === '/help' && <HelpSearchSlide />}
        {(page || children) && <HumanControlPill ready={!page || readyPath === normalizedPath} />}
      </main>
      {normalizedPath !== '/' && <Footer />}
    </>
  );
}
