# Kham Udom Portfolio

The routes come from the local Astro source tree. The example uses the existing preview server. From a directory where the CLI is installed, pass this config with `--config` and start with `audit --route / --only visual --allow-interactions`. Adjust the configured origin to the preview URL.

The portfolio boot script reads `kham.tokens` in local storage and assigns `html[data-theme]`. The adapter seeds the dark or contrast value in a disposable Chromium context and checks the resulting attribute. Its browser color preference is recorded separately. For an interaction test of the theme switcher itself, open the token drawer, choose the corresponding radio in `#theme-group`, and confirm both the visible theme and the root attribute. This example was checked against source. The portfolio interaction has yet to be run through the toolkit.

[Portfolio repository](https://github.com/khamudom/kham-token-website)
