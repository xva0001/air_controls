'use strict';

import { defineComponent, onBeforeUnmount, onMounted, watch } from '../../vendor/vue.runtime.esm-browser.prod.js';
import { store } from '../core/store.js';
import { html } from '../core/html.js';
import { cacheElements, els, stageMetrics } from '../core/dom.js';
import { needsCameraFrames } from '../core/derive.js';
import { renderLoop, syncCanvasSize } from '../render/stage.js';
import { connect, configureFromUrl } from '../services/ws.js';
import { hydrateConfig, setMode, setTool } from '../services/config.js';
import { refreshCameraDevices, startCaptureLoop, startDemo, stopCaptureLoop, stopDemo } from '../services/camera.js';
import { bindKeyboard, bindLayout, bindStagePointer, cleanup } from '../services/input.js';
import { send } from '../services/transport.js';
import { TopBar } from './TopBar.js';
import { ToolsPanel } from './ToolsPanel.js';
import { StagePanel } from './StagePanel.js';
import { Inspector } from './Inspector.js';
import { StatusBar } from './StatusBar.js';
import { Dialogs } from './Dialogs.js';

export const App = defineComponent({
  name: 'AirCanvasApp',
  setup() {
    onMounted(() => {
      cacheElements();
      hydrateConfig(store.config);
      configureFromUrl();
      bindStagePointer(els.stageCanvas);
      bindKeyboard();
      bindLayout();
      syncCanvasSize();
      requestAnimationFrame(renderLoop);
      refreshCameraDevices();
      connect();
      installPublicHooks();
      window.addEventListener('beforeunload', cleanup);
    });
    onBeforeUnmount(cleanup);
    watch(
      () => needsCameraFrames(),
      (needed) => {
        if (!store.camera.stream || store.demo.active) return;
        if (needed) startCaptureLoop();
        else stopCaptureLoop();
      },
    );
    return () => html`
      <div class="app-shell">
        <${TopBar} />
        <main class="workspace">
          <${ToolsPanel} />
          <${StagePanel} />
          <${Inspector} />
        </main>
        <${StatusBar} />
      </div>
      <div class="drawer-backdrop" id="drawerBackdrop" hidden></div>
      <${Dialogs} />
      <video id="cameraVideo" autoplay playsinline muted class="hidden-video" aria-hidden="true"></video>
      <canvas id="captureCanvas" class="hidden-video" aria-hidden="true"></canvas>
      <canvas id="exportCanvas" class="hidden-video" aria-hidden="true"></canvas>
    `;
  },
});

/** Documented test/demo hook used by the screenshot and evaluation scripts. */
function installPublicHooks() {
  window.AirCanvas = {
    setMode: (mode) => setMode(mode),
    setTool: (tool) => setTool(tool),
    startDemo: (options = {}) => {
      if (options.mode) setMode(options.mode);
      if (options.tool) setTool(options.tool);
      startDemo(options.seek || 0);
    },
    stopDemo: () => stopDemo(true),
    enableCamera: () => import('../services/camera.js').then((module) => module.enableCamera()),
    getState: () => store.snapshot,
    getConfig: () => store.config,
    getDebug: () => ({
      connected: store.connected,
      configured: store.configured,
      autoDemo: store.autoDemo,
      autoDemoLaunched: store.autoDemoLaunched,
      wantDemo: store.demo.want,
      demo: store.demo.active,
      demoSeek: store.demo.seek,
      cameraStatus: store.camera.status,
      lastSeq: store.lastSeq,
      mode: store.config.mode,
      url: location.href,
    }),
    send: (payload) => send(payload),
    redraw: () => {
      import('../render/stage.js').then((module) => {
        if (els.stageCanvas) {
          module.renderStage(
            els.stageCanvas.getContext('2d'),
            stageMetrics.w || els.stageCanvas.width,
            stageMetrics.h || els.stageCanvas.height,
            false,
          );
        }
      });
    },
    toggleGesture: () => import('../services/config.js').then((module) => module.toggleGestureInput()),
  };
}
