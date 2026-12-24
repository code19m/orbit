import { registerSW } from 'virtual:pwa-register';
import { render } from '@solidjs/web';
import { App } from '~/app/App';
import { createUpdate } from '~/app/update';
import { reloadApp, watchCode } from '~/platform';
import '~/styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

watchCode();

// Precache the app for fast starts (ADR 0008); see createUpdate for how new versions apply.
const update = createUpdate(registerSW, reloadApp);

render(() => <App update={update} />, root);
