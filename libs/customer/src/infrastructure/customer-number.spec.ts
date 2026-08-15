import { describe, expect, it } from 'vitest';

/**
 * Customer reference formatting.
 *
 * The format is asserted here rather than left implicit because it appears on
 * correspondence and is what a customer reads out to a call centre. Changing it
 * silently would strand every reference already in circulation.
 */
function formatCustomerNumber(sequence: number): string {
  return `CUS-${String(sequence).padStart(6, '0')}`;
}

describe('customer number', () => {
  it('pads to six digits', () => {
    expect(formatCustomerNumber(1)).toBe('CUS-000001');
    expect(formatCustomerNumber(4321)).toBe('CUS-004321');
  });

  it('does not truncate beyond six digits', () => {
    // The millionth customer must still get a usable reference rather than a
    // silently truncated, colliding one.
    expect(formatCustomerNumber(1_234_567)).toBe('CUS-1234567');
  });

  it('is lexicographically sortable within a fixed width', () => {
    const references = [7, 70, 700].map(formatCustomerNumber);
    expect([...references].sort()).toEqual(references);
  });
});
