import { registerSW } from 'virtual:pwa-register';
import { render } from '@solidjs/web';
import { App } from '~/app/App';
import '~/styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

render(() => <App />, root);

// Precache the app for fast starts (ADR 0008). In "prompt" mode a new version waits until
// the app shows its update banner, so an update never reloads the page mid-session.
registerSW({ immediate: true });
