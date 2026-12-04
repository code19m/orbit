import { render } from '@solidjs/web';
import { App } from '~/app/App';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

render(() => <App />, root);
