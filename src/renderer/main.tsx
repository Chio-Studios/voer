import '@xterm/xterm/css/xterm.css';
import './styles/index.css';

import { createRoot } from 'react-dom/client';
import { Root } from './Root.tsx';
import { system } from '../shared/platform.ts';
import { pickSpeech } from '../shared/speech.ts';
import { calmPulses } from './lib/calm-pulses.ts';
import { watchSight } from './lib/in-sight.ts';
import { connect, listenFor } from './lib/store.ts';
import { OWN_KIND } from './panels/PanelButtons.tsx';
import { Detached } from './views/DetachedView.tsx';

document.documentElement.dataset.system = system();
listenFor(pickSpeech('auto', navigator.languages));

const root = document.getElementById('root');
if (root) createRoot(root).render(OWN_KIND ? <Detached kind={OWN_KIND} /> : <Root />);
void connect();
watchSight();
calmPulses();
