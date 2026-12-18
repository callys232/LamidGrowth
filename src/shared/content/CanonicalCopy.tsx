import { documentPages } from '../../content/documentPages';
import { Suspense, useEffect } from 'react';
import { documentRoute } from './sourcePage';
export { sourcePage } from './sourcePage';

/** Sits beside the lazy page in its Suspense boundary, so it reports only once the page has mounted. */
function Mounted({ path, onReady }: { path: string; onReady: (path: string) => void }) {
  useEffect(() => onReady(path), [path, onReady]);
  return null;
}

export function CanonicalCopy({
  path,
  embedded = false,
  onReady,
}: {
  path: string;
  embedded?: boolean;
  onReady?: (path: string) => void;
}) {
  const Page = documentPages[documentRoute(path)];
  const mounted = onReady ? <Mounted path={path} onReady={onReady} /> : null;
  return Page ? (
    <Suspense fallback={<p role="status">Loading page…</p>}>
      <Page embedded={embedded} />
      {mounted}
    </Suspense>
  ) : (
    mounted
  );
}
