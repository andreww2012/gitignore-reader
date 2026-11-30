import {cspellConfig} from '@andreww2012/cspell-config';

export default cspellConfig({
  // eslint-disable-next-line node/no-unsupported-features/node-builtins -- Only used in development
  cwd: import.meta.dirname,
  ignorePaths: ['.agents/guidelines.md', '.all-contributorsrc'],
  dictionaries: ['bash', 'powershell'],
  words: {
    names: ['andreww', 'quansync', 'utilery'],
    misc: ['knipignore', 'FEFF'],
    git: [
      'commondir',
      'excludesfile',
      'gitdir',
      'includeif',
      'NOSYSTEM',
      'onbranch',
      'worktreeconfig',
      'worktrees',
    ],
    // POSIX character class names
    posix: ['alnum', 'punct', 'xdigit'],
    englishIshWords: ['vulns'],
  },
});
