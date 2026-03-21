const { createInstallTargetAdapter } = require('./helpers');

module.exports = createInstallTargetAdapter({
  id: 'gemini-home',
  target: 'gemini',
  kind: 'home',
  rootSegments: ['.gemini'],
  installStatePathSegments: ['ecc-install-state.json'],
  nativeRootRelativePath: '.gemini',
});
