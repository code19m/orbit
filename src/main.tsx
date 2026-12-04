import { registerSW } from 'virtual:pwa-register';
import { render } from '@solidjs/web';
import { App } from '~/app/App';
import '~/styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

render(() => <App />, root);

// Precache the app for fast starts (ADR 0008). In "prompt" mode a new version never reloads
// the page mid-session; it starts once every Orbit tab is closed. The app shell's update
// banner will offer to switch sooner (onNeedRefresh).
registerSW({ immediate: true });
