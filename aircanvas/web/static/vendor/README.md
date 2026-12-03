# Vendored browser libraries

These files are served locally so the AirCanvas web client keeps a strict
`script-src 'self'` Content Security Policy, with no CDN and no build step.

| File | Package | Version | License |
| --- | --- | --- | --- |
| `vue.runtime.esm-browser.prod.js` | [Vue.js](https://vuejs.org/) runtime-only ESM browser build | 3.5.13 | MIT |
| `htm.module.js` | [htm](https://github.com/developit/htm) ESM build | 3.1.1 | Apache-2.0 |

The Vue build is runtime-only (no template compiler) and `htm` compiles its
tagged templates without `eval`, so neither library needs `'unsafe-eval'`.
Do not add a CDN script: the CSP only allows same-origin scripts.

Both files retain their upstream license headers. Replace them only with the
same major version and re-run the web smoke checks in `docs/TESTING.md`.
