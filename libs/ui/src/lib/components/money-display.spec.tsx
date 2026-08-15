import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Money } from '@los/shared';
import { MoneyDisplay, PercentageDisplay } from './money-display';

describe('MoneyDisplay', () => {
  it('formats an amount with its currency symbol', () => {
    render(<MoneyDisplay value={{ amount: '1234.5600', currency: 'PHP' }} />);
    expect(screen.getByText('₱1,234.56')).toBeDefined();
  });

  it('accepts a Money instance', () => {
    render(<MoneyDisplay value={Money.of('9876.54', 'PHP')} />);
    expect(screen.getByText('₱9,876.54')).toBeDefined();
  });

  it('renders the currency code when asked', () => {
    render(<MoneyDisplay value={{ amount: '500.0000', currency: 'USD' }} display="code" />);
    expect(screen.getByText('USD 500.00')).toBeDefined();
  });

  it('respects a zero-decimal currency', () => {
    render(<MoneyDisplay value={{ amount: '12345.0000', currency: 'JPY' }} />);
    expect(screen.getByText('¥12,345')).toBeDefined();
  });

  it('uses accounting parentheses for negatives when asked', () => {
    render(<MoneyDisplay value={{ amount: '-250.0000', currency: 'PHP' }} accounting />);
    expect(screen.getByText('(₱250.00)')).toBeDefined();
  });

  it('renders a leading minus by default', () => {
    render(<MoneyDisplay value={{ amount: '-250.0000', currency: 'PHP' }} />);
    expect(screen.getByText('-₱250.00')).toBeDefined();
  });

  it('does not lose precision on a value beyond double precision', () => {
    // 9007199254740993 is 2^53 + 1 — not representable as a JS number. If the
    // component routed the amount through Number() anywhere, this would render
    // as ...992. It must not.
    render(<MoneyDisplay value={{ amount: '9007199254740993.0000', currency: 'PHP' }} />);
    expect(screen.getByText('₱9,007,199,254,740,993.00')).toBeDefined();
  });

  it('exposes the exact unformatted amount as a data attribute', () => {
    const { container } = render(
      <MoneyDisplay value={{ amount: '1234.5678', currency: 'PHP' }} />,
    );
    const element = container.querySelector('span');
    expect(element?.dataset['amount']).toBe('1234.5678');
    expect(element?.dataset['currency']).toBe('PHP');
  });
});

describe('PercentageDisplay', () => {
  it('renders a stored fraction as a percentage', () => {
    // The stored value is a fraction: 0.185 is 18.5%, not 0.185%.
    render(<PercentageDisplay value="0.185" />);
    expect(screen.getByText('18.50%')).toBeDefined();
  });

  it('renders a DTI limit correctly', () => {
    render(<PercentageDisplay value="0.4" />);
    expect(screen.getByText('40.00%')).toBeDefined();
  });

  it('falls back to an em dash for an unparseable value', () => {
    render(<PercentageDisplay value="not-a-number" />);
    expect(screen.getByText('—')).toBeDefined();
  });
});
