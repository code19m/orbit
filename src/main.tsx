import { registerSW } from 'virtual:pwa-register';
import { render } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { App } from '~/app/App';
import '~/styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

// Precache the app for fast starts (ADR 0008). In "prompt" mode a new version never reloads
// the page by itself: the app shows a banner, and Reload switches to it.
const [updateReady, setUpdateReady] = createSignal(false);
const updateSW = registerSW({ immediate: true, onNeedRefresh: () => setUpdateReady(true) });

render(() => <App update={{ ready: updateReady, apply: () => void updateSW(true) }} />, root);
