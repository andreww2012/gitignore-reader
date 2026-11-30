import {defineConfig} from 'tsdown';

export default defineConfig({
  entry: 'src/index.ts',
  dts: true,
  unbundle: true,
  publint: {strict: true},
  attw: {profile: 'esm-only', level: 'error'},
  exports: true,
  deps: {
    // A dev dependency: only the few functions in use end up in the bundle
    onlyBundle: ['utilery'],
    onlyImport: ['quansync'],
  },
  // The docs are in the declarations, and the bundled functions have long ones
  outputOptions: {comments: {legal: true, annotation: true, jsdoc: false}},
});
