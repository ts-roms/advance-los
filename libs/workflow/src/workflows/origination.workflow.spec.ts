import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  approvalRecordedSignal,
  cancelledSignal,
  kycVerifiedSignal,
  offerAcceptedSignal,
  stageQuery,
} from './origination.workflow';

/**
 * Static guards on the workflow definition.
 *
 * A full replay test needs Temporal's test environment and a running server;
 * these assert the properties that break silently and are cheap to check —
 * determinism hazards in the source, and the signal names the API sends.
 */

const SOURCE = readFileSync(join(__dirname, 'origination.workflow.ts'), 'utf8');
// Strip comments so prose about `Date.now()` does not trip the source scan.
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('determinism', () => {
  it.each([
    ['Date.now(', 'the clock'],
    ['Math.random(', 'randomness'],
    ['new Date(', 'the clock'],
    ['process.env', 'the environment'],
    ['fetch(', 'the network'],
  ])('does not reach for %s (%s)', (needle) => {
    // Workflow code is replayed from history on every recovery. Any of these
    // would produce a different value on replay and corrupt the execution.
    expect(CODE).not.toContain(needle);
  });

  it('imports activity types only, never the implementation', () => {
    // A value import would drag Prisma and the Temporal client into the
    // deterministic sandbox, and the worker would refuse to start.
    expect(SOURCE).toMatch(/import type \{[^}]*OriginationActivities/);
    expect(CODE).not.toMatch(/^import \{[^}]*createOriginationActivities/m);
  });

  it('performs every wait through Temporal primitives', () => {
    // `setTimeout` is not recorded in history, so a wait built on it simply
    // vanishes when the worker restarts.
    expect(CODE).not.toContain('setTimeout');
    expect(CODE).toContain('condition(');
  });
});

describe('signal and query names', () => {
  // These strings are the contract with the API, which sends them by name. A
  // rename here without one there produces a signal that silently goes nowhere.
  it('matches what the API sends', () => {
    expect(kycVerifiedSignal.name).toBe('kycVerified');
    expect(approvalRecordedSignal.name).toBe('approvalRecorded');
    expect(offerAcceptedSignal.name).toBe('offerAccepted');
    expect(cancelledSignal.name).toBe('cancelled');
    expect(stageQuery.name).toBe('stage');
  });
});

describe('cancellation', () => {
  it('is checked at every wait', () => {
    // A withdrawn application must not leave a workflow parked for fourteen
    // days. Every `condition` includes the cancellation predicate.
    const conditions = CODE.match(/condition\(\s*\(\)\s*=>([^,]+),/g) ?? [];
    expect(conditions.length).toBeGreaterThanOrEqual(3);
    for (const clause of conditions) {
      expect(clause).toContain('cancellation !== null');
    }
  });
});
