// web-ext settings: keep non-extension files out of `web-ext run` and `web-ext build`.
export default {
  ignoreFiles: [
    'site/**', 'branding/**', 'dist/**', 'node_modules/**',
    'bench/**', 'companion/**', 'docs/**', 'e2e/**', 'scripts/**', 'test/**',
    '*.md', 'favicon.png', 'logo.svg', 'LICENSE',
  ],
};
