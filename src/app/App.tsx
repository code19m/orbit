import { lazy } from 'solid-js';

/** Development-only component gallery, opened with `?gallery`. Not part of production builds. */
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/Gallery')) : null;
const showGallery = Gallery !== null && new URLSearchParams(location.search).has('gallery');

/** Root component. Routes, providers and the shell are added with the features. */
export function App() {
  if (Gallery && showGallery) return <Gallery />;
  return <h1 class="visually-hidden">Orbit</h1>;
}
