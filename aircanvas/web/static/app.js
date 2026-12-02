'use strict';

/* AirCanvas web client entry point.
 *
 * The browser is a renderer + camera transport: recognition, mapping, drawing,
 * shape correction and tracking all run in the shared Python core.  The shell
 * is a small Vue 3 application (runtime + htm, no build step); the canvas stage
 * stays imperative because it is a 2D drawing surface, not a DOM list.
 */

import { createApp } from './vendor/vue.runtime.esm-browser.prod.js';
import { App } from './src/ui/App.js';

createApp(App).mount('#app');
