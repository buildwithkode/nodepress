#!/usr/bin/env node
'use strict';

// KODECMS_* settings are the current names; the older NODEPRESS_* names still work (a KODECMS_ value wins).
for (const [k, v] of Object.entries(process.env)) if (k.startsWith('KODECMS_') && v !== undefined) process.env['NODEPRESS_' + k.slice(8)] = v;

const argv = process.argv.slice(2);
const flags = argv.filter((a) => a.startsWith('-'));
const positionals = argv.filter((a) => !a.startsWith('-'));

const outFlagIndex = argv.findIndex((a) => a === '--out' || a === '-o');
const outValue = outFlagIndex !== -1 ? argv[outFlagIndex + 1] : undefined;

const schemaCommand = argv.find((a) => /^schema:(pull|diff|push)$/.test(a));
const siteCommand = argv.find((a) => /^site:(export|import)$/.test(a));

const opts = {
  docker: flags.includes('--docker'),
  sentry: flags.includes('--sentry'),
  install: !flags.includes('--no-install'),
  out: outValue,
};

const HELP = `
  KodeCMS CLI

  Usage:
    npx kodecms <project-name>                      Scaffold a new KodeCMS project (local PostgreSQL)
    npx kodecms <project-name> --docker             Scaffold with Docker (Postgres + Redis + nginx)
    npx kodecms <project-name> --sentry             Include Sentry error tracking
    npx kodecms <project-name> --no-install         Skip npm install (run it yourself later)
    npx kodecms upgrade [version] [--dry-run]       Update this project's code to a newer release (default: latest)
    npx kodecms upgrade --from <version>            First upgrade of a project created before nodepress.json existed
    npx kodecms generate:types [--out <path>]       Generate TypeScript interfaces from Content Types
    npx kodecms plugin keygen [--out <key.pem>]     Create a key for signing plugin packages
    npx kodecms plugin pack [dir] [--key <key.pem>] Zip (and sign) a built plugin for Plugins → Upload
    npx kodecms mcp                                 MCP server for AI assistants (KODECMS_URL, KODECMS_API_KEY)
    npx kodecms schema:pull [--out <file>]          Save the site's content types to nodepress.schema.json
    npx kodecms schema:diff [--file <file>]         Show what a push would change (exit 1 when it would)
    npx kodecms schema:push [--file <file>] [--yes] Apply the file's content types to the site (asks first)
    npx kodecms site:export [--out <file>]          Save content types and every entry to nodepress-site.json
    npx kodecms site:import <file> [--dry-run] [--keep-existing] [--yes]
                                                      Import a site export (previews, then asks first)
    npx kodecms --version                           Show version
    npx kodecms --help                              Show this help

  Examples:
    npx kodecms my-website
    npx kodecms generate:types --out frontend/types/nodepress.d.ts
    npx kodecms generate:types
    KODECMS_URL=https://cms.example.com KODECMS_TOKEN=np_… npx kodecms schema:diff

  schema:* and site:* connect with KODECMS_URL and KODECMS_TOKEN (or --url / --token): an API key
  with "all" access to every content type (np_…) or an admin JWT.
`;

// --version / --help take priority over positionals
if (flags.includes('--version') || flags.includes('-v')) {
  console.log(require('../package.json').version);
} else if (flags.includes('--help') || flags.includes('-h')) {
  console.log(HELP);
} else if (positionals[0] === 'mcp') {
  require('../src/mcp')();
} else if (schemaCommand) {
  // Flags may come before or after the command: --url/--token/--file/--out/--yes.
  require('../src/schema')(schemaCommand, argv.filter((a, i) => i !== argv.indexOf(schemaCommand)));
} else if (siteCommand) {
  require('../src/site')(siteCommand, argv.filter((a, i) => i !== argv.indexOf(siteCommand)));
} else if (positionals[0] === 'upgrade') {
  require('../src/upgrade')(argv.slice(argv.indexOf('upgrade') + 1));
} else if (positionals[0] === 'plugin') {
  require('../src/plugin')(argv.slice(argv.indexOf('plugin') + 1));
} else if (positionals[0] === 'generate:types' || positionals[0] === 'types' || positionals[0] === 'generate-types') {
  require('../src/generate-types')(opts, positionals.slice(1));
} else if (positionals[0] === 'new') {
  // Legacy: npx create-kodecms-app new <name>
  require('../src/new')(positionals[1], opts);
} else if (positionals.length > 0) {
  // Primary usage: npx create-kodecms-app <project-name> [--docker]
  require('../src/new')(positionals[0], opts);
} else if (flags.length > 0) {
  console.error(`\n  Unknown option: "${flags[0]}"`);
  console.log(HELP);
  process.exit(1);
} else {
  console.log(HELP);
}
