/**
 * Applies the workspace's architectural tags to every project.
 *
 * Tags are the input to the `@nx/enforce-module-boundaries` rules in
 * eslint.config.mjs. Keeping the assignment in one reviewable table — rather
 * than scattered across twenty package.json files — means the architecture can
 * be read in one sitting, and a change to it shows up as a diff to this table.
 *
 * Run with: node tools/apply-project-tags.mjs
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * type:      layer — what kind of thing this is
 * tier:      dependency direction — a project may only depend on its tier or lower
 * platform:  runtime — prevents server-only code reaching a browser bundle
 * scope:     ownership grouping (informational; used by `nx run-many -p tag:scope:x`)
 */
const PROJECTS = {
  // --- tier 0: foundation ----------------------------------------------------
  // Pure, dependency-free building blocks. Safe to import from anywhere.
  shared: ['type:contract', 'tier:0', 'platform:shared', 'scope:foundation'],
  validation: ['type:contract', 'tier:0', 'platform:shared', 'scope:foundation'],
  permissions: ['type:util', 'tier:0', 'platform:shared', 'scope:foundation'],
  rules: ['type:util', 'tier:0', 'platform:shared', 'scope:foundation'],
  ui: ['type:ui', 'tier:0', 'platform:web', 'scope:design-system'],

  // --- tier 1: technical capabilities ---------------------------------------
  // Adapters over infrastructure. They know how to talk to Postgres, S3 or an
  // identity provider; they know nothing about lending.
  database: ['type:infra', 'tier:1', 'platform:node', 'scope:platform'],
  auth: ['type:infra', 'tier:1', 'platform:node', 'scope:platform'],
  audit: ['type:infra', 'tier:1', 'platform:node', 'scope:platform'],
  storage: ['type:infra', 'tier:1', 'platform:node', 'scope:platform'],
  'api-client': ['type:infra', 'tier:1', 'platform:web', 'scope:platform'],

  // --- tier 2: core bounded contexts ----------------------------------------
  // The entities the whole platform refers to. Nothing here may reach forward
  // into origination or servicing.
  customer: ['type:module', 'tier:2', 'platform:node', 'scope:customer'],
  kyc: ['type:module', 'tier:2', 'platform:node', 'scope:customer'],
  'loan-products': ['type:module', 'tier:2', 'platform:node', 'scope:product'],
  documents: ['type:module', 'tier:2', 'platform:node', 'scope:documents'],

  // --- tier 3: origination ---------------------------------------------------
  'loan-applications': ['type:module', 'tier:3', 'platform:node', 'scope:origination'],

  // --- tier 4: deployables ---------------------------------------------------
  'customer-web': ['type:app', 'tier:4', 'platform:web', 'scope:customer-portal'],
  'staff-web': ['type:app', 'tier:4', 'platform:web', 'scope:staff-portal'],
  'admin-web': ['type:app', 'tier:4', 'platform:web', 'scope:admin-portal'],
  api: ['type:app', 'tier:4', 'platform:node', 'scope:api'],
  worker: ['type:app', 'tier:4', 'platform:node', 'scope:worker'],
};

const LOCATIONS = { ...Object.fromEntries(Object.keys(PROJECTS).map((n) => [n, null])) };

for (const name of Object.keys(PROJECTS)) {
  for (const base of ['libs', 'apps']) {
    const candidate = join(base, name, 'package.json');
    if (existsSync(candidate)) {
      LOCATIONS[name] = candidate;
      break;
    }
  }
}

let updated = 0;
const missing = [];

for (const [name, tags] of Object.entries(PROJECTS)) {
  const path = LOCATIONS[name];
  if (!path) {
    missing.push(name);
    continue;
  }
  const pkg = JSON.parse(readFileSync(path, 'utf8'));
  pkg.nx = pkg.nx ?? {};
  pkg.nx.tags = tags;
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  updated += 1;
  console.log(`  ${name.padEnd(20)} ${tags.join('  ')}`);
}

console.log(`\nTagged ${updated} project(s).`);
if (missing.length > 0) {
  console.error(`\nNot found on disk: ${missing.join(', ')}`);
  process.exitCode = 1;
}
