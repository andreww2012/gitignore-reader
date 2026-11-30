// Compares the results with git on random repositories: the matcher directly, and the patterns of
// `toEslintIgnores` and `toCspellIgnorePaths` by letting ESLint and cspell apply them
import fs from 'node:fs';
import path from 'node:path';
import {arraySample} from 'utilery/array';
import {mapTimes} from 'utilery/function';
import {createSeededRandom, randomIntInclusive} from 'utilery/math';
import {setByPath} from 'utilery/object';
import {readGitignoreSync} from '../src/index.ts';
import {
  type FileTree,
  type Fixture,
  compareWithCspell,
  compareWithEslint,
  compareWithGit,
  createFixture,
} from './utils.ts';

const RUN_COUNT = Number(process.env.PARITY_RUNS) || 60;
const SEED = Number(process.env.PARITY_SEED) || 20_261_018;

// Valid on every platform.
// ESLint ignores `node_modules` and `.git` on its own, so they are left out
const NAMES = [
  'a',
  'b',
  'ab',
  'abc',
  'foo',
  'Foo',
  'bar',
  '.hidden',
  'x.js',
  'y.ts',
  'z.log',
  'dist',
  'a b',
  '[id]',
  '(group)',
  '{c,d}',
  '#hash',
  '!bang',
  'é',
  'É.txt',
  'aé',
  'ü.js',
  '日本',
  'a-b',
  'a]',
  'Abc',
] as const;

const WILDCARD_SEGMENTS = [
  '*',
  'a*',
  '*.js',
  '*b',
  '?oo',
  '[ab]*',
  '[!a]*',
  '[a-c]',
  '[[:alpha:]]*',
  '**',
  'a**',
  '*.*',
  String.raw`\[id]`,
  '[]]',
  '[!-0]*',
  '[[:punct:]]*',
  '[A-Z]*',
  '[a-]',
  '*.[jt]s',
  '***',
  String.raw`a\ b`,
  // minimatch mishandles some escapes after a star
  '*#',
  '?]',
  '*)',
  '*}',
  // These behave differently with `core.ignoreCase`
  '[A]*',
  '[!A]*',
  '[A-A]*',
  String.raw`\Abc`,
  'É*',
  // Git matches bytes, and non-ASCII characters have several of them
  '?',
  '??',
  '???.js',
  '[!a]',
  '*[é]',
  '[é][é]',
  'a?',
  // Patterns with an empty segment, like `a//b` or `/` alone, never match
  '',
] as const;

type Random = ReturnType<typeof createSeededRandom>;

const GITIGNORE_SPECIAL_CHARS_REGEX = /[*?[\\]/g;
const GITIGNORE_SPECIAL_FIRST_CHAR_REGEX = /^[!#]/;

const createTree = (random: Random, depth: number): FileTree =>
  Array.from({length: randomIntInclusive(1, depth === 0 ? 6 : 4, {random})}).reduce<FileTree>(
    (tree) => {
      const name = arraySample(NAMES, {random});
      // Case-insensitive file systems can't have both `foo` and `Foo`
      if (Object.keys(tree).every((existing) => existing.toLowerCase() !== name.toLowerCase())) {
        tree[name] = depth < 3 && random() < 0.45 ? createTree(random, depth + 1) : `${name}\n`;
      }
      return tree;
    },
    {},
  );

const toGitignoreLiteral = (name: string) =>
  name
    .replaceAll(GITIGNORE_SPECIAL_CHARS_REGEX, String.raw`\$&`)
    .replace(GITIGNORE_SPECIAL_FIRST_CHAR_REGEX, String.raw`\$&`);

const createPattern = (random: Random) => {
  const segments = mapTimes(randomIntInclusive(1, 4, {random}), () =>
    random() < 0.55
      ? toGitignoreLiteral(arraySample(NAMES, {random}))
      : arraySample(WILDCARD_SEGMENTS, {random}),
  );
  return [
    random() < 0.2 ? '!' : '',
    random() < 0.25 ? '/' : '',
    segments.join('/'),
    random() < 0.2 ? '/' : '',
    random() < 0.05 ? '  ' : '',
  ].join('');
};

const createIgnoreFile = (random: Random) =>
  [
    ...mapTimes(randomIntInclusive(1, 6, {random}), () => createPattern(random)),
    random() < 0.3 ? '# comment' : '',
  ].join(random() < 0.2 ? '\r\n' : '\n') + (random() < 0.1 ? '\r' : '');

const listDirectories = (tree: FileTree, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([name, value]) =>
    typeof value === 'string'
      ? []
      : [`${prefix}${name}`, ...listDirectories(value, `${prefix}${name}/`)],
  );

const createScenario = (seed: number) => {
  const random = createSeededRandom(seed);
  const tree = createTree(random, 0);
  tree['.gitignore'] = createIgnoreFile(random);
  const directories = listDirectories(tree);
  directories.forEach((directory) => {
    if (random() < 0.4) {
      setByPath(tree, [...directory.split('/'), '.gitignore'], createIgnoreFile(random));
    }
  });
  return {
    tree,
    directories,
    ...(random() < 0.5 && {infoExclude: createIgnoreFile(random)}),
    ...(random() < 0.5 && {globalIgnoreFile: createIgnoreFile(random)}),
    shouldConfigureExcludesFile: random() < 0.5,
    ...(directories.length > 0 && {subdirectory: arraySample(directories, {random})}),
    isCaseInsensitive: random() < 0.15,
  };
};

const writeGitSources = (fixture: Fixture, scenario: ReturnType<typeof createScenario>) => {
  if (scenario.infoExclude != null) {
    fixture.writeInfoExclude(scenario.infoExclude);
  }
  if (scenario.globalIgnoreFile != null) {
    if (scenario.shouldConfigureExcludesFile) {
      fs.writeFileSync(path.join(fixture.home, 'global-ignore'), scenario.globalIgnoreFile);
      fs.writeFileSync(fixture.env.GIT_CONFIG_GLOBAL, '[core]\n\texcludesFile = ~/global-ignore\n');
    } else {
      fixture.writeGlobalIgnore(scenario.globalIgnoreFile);
    }
  }
};

const runScenario = async (seed: number) => {
  const scenario = createScenario(seed);
  const fixture = createFixture(scenario.tree);
  if (scenario.isCaseInsensitive) {
    fixture.git(['config', 'core.ignoreCase', 'true']);
  }
  writeGitSources(fixture, scenario);

  // `ignoreCase` comes from `core.ignoreCase`
  const comparison = compareWithGit(
    fixture,
    readGitignoreSync({cwd: fixture.root, env: fixture.env, sources: {globalIgnoreFile: true}}),
  );

  // ESLint and cspell must ignore the same files with the patterns, from the root and from
  // a subdirectory
  const isSubdirectoryIgnored = comparison.gitResults.some(
    (result, index) => result.ignored && comparison.entries[index]?.path === scenario.subdirectory,
  );
  const baseDirectories = [
    fixture.root,
    ...(isSubdirectoryIgnored || scenario.subdirectory == null
      ? []
      : [path.join(fixture.root, scenario.subdirectory)]),
  ];
  const [eslintMismatches, cspellMismatches] = await Promise.all([
    // The ESLint patterns are always case-sensitive
    scenario.isCaseInsensitive
      ? []
      : Promise.all(baseDirectories.map((cwd) => compareWithEslint(fixture, cwd, comparison))),
    Promise.all(baseDirectories.map((cwd) => compareWithCspell(fixture, cwd, comparison))),
  ]);
  return {
    mismatches: comparison.mismatches,
    eslintMismatches: eslintMismatches.flat(),
    cspellMismatches: cspellMismatches.flat(),
  };
};

describe('parity with git', () => {
  it.each(mapTimes(RUN_COUNT, (index) => SEED + index))(
    'random repository, seed %i',
    async (seed) => {
      const {mismatches, eslintMismatches, cspellMismatches} = await runScenario(seed);

      expect(mismatches).toStrictEqual([]);
      expect(eslintMismatches).toStrictEqual([]);
      expect(cspellMismatches).toStrictEqual([]);
    },
  );
});
