'use strict';

import { h } from '../../vendor/vue.runtime.esm-browser.prod.js';
import htm from '../../vendor/htm.module.js';

/** htm gives Vue hyperscript an HTML-like template syntax without a build step. */
export const html = htm.bind(h);
