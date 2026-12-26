# Third-party parts

Vör itself is licensed under the [PolyForm Shield License 1.0.0](LICENSE), Copyright Chio Studios Inh. Florian Chiorean. The parts below keep their own licenses, for everyone and without the limits of ours. The built app contains all these texts, see “About” in the settings.

## Continuous UI

https://github.com/chuanqisun/continuous-ui, the model for colors, lens, views, connections, crosshair and console. The sound modules `src/renderer/vendor/helios-audio.js` and `studio-synth.js` are included with only their types removed. Hand control (`src/renderer/hands/`) follows its calculations. Everything else was written anew for Vör; glyphs and several formulas (displacement, grid, pulses) were taken over.

MIT License, Copyright (c) 2025 Sun Chuánqí, Copyright (c) 2026 Sun Chuanqi. Text below.

## Packages under the MIT License

| Part | What for | Copyright |
|---|---|---|
| [React](https://github.com/facebook/react): `react`, `react-dom`, `scheduler` | interface | Copyright (c) Meta Platforms, Inc. and affiliates. |
| [xterm.js](https://github.com/xtermjs/xterm.js): `@xterm/xterm` | terminal | Copyright (c) 2017-2019, The xterm.js authors (https://github.com/xtermjs/xterm.js)<br>Copyright (c) 2014-2016, SourceLair Private Company (https://www.sourcelair.com)<br>Copyright (c) 2012-2013, Christopher Jeffrey (https://github.com/chjj/) |
| `@xterm/addon-fit` | terminal | Copyright (c) 2019, The xterm.js authors (https://github.com/xtermjs/xterm.js) |
| `@xterm/addon-web-links` | terminal | Copyright (c) 2017, The xterm.js authors (https://github.com/xtermjs/xterm.js) |
| `@xterm/addon-webgl` | terminal | Copyright (c) 2018, The xterm.js authors (https://github.com/xtermjs/xterm.js) |
| [node-pty](https://github.com/microsoft/node-pty): `node-pty` | runs Claude Code and shells | Copyright (c) 2012-2015, Christopher Jeffrey (https://github.com/chjj/)<br>Copyright (c) 2016, Daniel Imms (http://www.growingwiththeweb.com)<br>Copyright (c) 2018 - present Microsoft Corporation |
| [node-addon-api](https://github.com/nodejs/node-addon-api): `node-addon-api` | compiled into node-pty | Copyright (c) 2017 Node.js API collaborators |
| [Vite](https://github.com/vitejs/vite) and [Rolldown](https://github.com/rolldown/rolldown) | build the app and leave small helper functions in it | Copyright (c) 2019-present, VoidZero Inc. and Vite contributors<br>Copyright (c) 2024-present VoidZero Inc. & Contributors |

### MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## MediaPipe

https://github.com/google-ai-edge/mediapipe, Apache License 2.0, Copyright The MediaPipe Authors. Hand detection for control by camera, both parts unchanged except for one address:

- the package `@mediapipe/tasks-vision`. When building, the address to which it would send usage numbers is replaced by an empty one
- the model `assets/hands/hand_landmarker.task` (SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`), Apache License 2.0 according to its [model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Hand%20Tracking%20(Lite_Full)%20with%20Fairness%20Oct%202021.pdf)

The license text and the notices of everything MediaPipe itself contains are in the built app under `licenses/mediapipe`, and in the package under `node_modules/@mediapipe/tasks-vision`.

## Electron, Chromium and FFmpeg

[Electron](https://github.com/electron/electron) is under the MIT License, Copyright (c) Electron contributors, Copyright (c) 2013-2020 GitHub Inc. It contains Chromium, Node.js and many other parts, all listed with their licenses in `licenses/electron/LICENSES.chromium.html` in the built app.

One of them is [FFmpeg](https://ffmpeg.org), under the GNU Lesser General Public License 2.1 or later. Vör uses it unchanged, as Electron delivers it, in a library of its own: `libffmpeg.dylib` inside `Electron Framework.framework`. You may replace it with your own version and examine the app as far as that is necessary for it; afterwards the app has to be signed again, for example with `codesign --force --deep --sign - <app>`. The source code is in the [Electron repository](https://github.com/electron/electron) for the version named under “About”, which refers to the matching version of [Chromium's FFmpeg](https://chromium.googlesource.com/chromium/third_party/ffmpeg).
