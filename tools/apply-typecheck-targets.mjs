/**
 * Gives every project an `nx typecheck` target.
 *
 * Nx 23 infers `build`, `lint` and `test`, but not `typecheck`. Without one,
 * `tsc` never runs across the workspace in CI, and any error that neither ESLint
 * nor the bundler happens to surface goes unnoticed — including the enum parity
 * assertions in libs/database, whose entire purpose is to fail the type check
 * when the shared and database enums drift apart. A check nothing executes is
 * not a check.
 *
 * Run with: node tools/apply-typecheck-targets.mjs
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Next.js validates types during its own build, so a second pass adds nothing. */
const NEXT_APPS = new Set(['customer-web', 'staff-web', 'admin-web']);

function candidateTsconfig(projectRoot) {
  for (const name of ['tsconfig.lib.json', 'tsconfig.app.json', 'tsconfig.json']) {
    if (existsSync(join(projectRoot, name))) return name;
  }
  return null;
}

let updated = 0;
const skipped = [];

for (const base of ['libs', 'apps']) {
  if (!existsSync(base)) continue;

  for (const name of readdirSync(base)) {
    const projectRoot = join(base, name);
    const manifestPath = join(projectRoot, 'package.json');
    if (!existsSync(manifestPath)) continue;

    if (NEXT_APPS.has(name)) {
      skipped.push(`${name} (typechecked by next build)`);
      continue;
    }

    const tsconfig = candidateTsconfig(projectRoot);
    if (!tsconfig) {
      skipped.push(`${name} (no tsconfig)`);
      continue;
    }

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.nx = manifest.nx ?? {};
    manifest.nx.targets = manifest.nx.targets ?? {};
    manifest.nx.targets['typecheck'] = {
      executor: 'nx:run-commands',
      options: {
        cwd: projectRoot,
        command: `tsc --noEmit -p ${tsconfig}`,
      },
    };

    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`  ${name.padEnd(20)} tsc --noEmit -p ${tsconfig}`);
    updated += 1;
  }
}

console.log(`\nAdded a typecheck target to ${updated} project(s).`);
for (const note of skipped) console.log(`  skipped: ${note}`);
