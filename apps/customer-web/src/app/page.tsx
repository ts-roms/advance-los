import Link from 'next/link';
import { Banknote, Building2, Car, Bike, Wallet, ShieldCheck, Clock, FileCheck } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@los/ui';
import { LoanProductCategory } from '@los/shared';

/**
 * Customer portal entry page.
 *
 * Static by design. Product *terms* — amounts, rates, tenures — are configuration
 * held in `loan_product_version` and must never be hard-coded into marketing
 * copy, because a rate shown here that disagrees with the rate applied at
 * assessment is a mis-selling problem. This page therefore advertises the
 * categories only; the wizard fetches the effective version and shows the
 * figures that will actually apply.
 */

const PRODUCT_CATEGORIES = [
  {
    category: LoanProductCategory.PERSONAL,
    name: 'Personal Loan',
    description: 'Unsecured financing for expenses, education or consolidation.',
    icon: Wallet,
  },
  {
    category: LoanProductCategory.SALARY,
    name: 'Salary Loan',
    description: 'For employed borrowers, repaid through payroll.',
    icon: Banknote,
  },
  {
    category: LoanProductCategory.HOUSING,
    name: 'Housing Loan',
    description: 'Purchase, construct or refinance a home.',
    icon: Building2,
  },
  {
    category: LoanProductCategory.AUTO,
    name: 'Auto Loan',
    description: 'Brand-new and pre-owned vehicle financing.',
    icon: Car,
  },
  {
    category: LoanProductCategory.MOTORCYCLE,
    name: 'Motorcycle Loan',
    description: 'Financing for brand-new motorcycle units.',
    icon: Bike,
  },
] as const;

const ASSURANCES = [
  {
    icon: FileCheck,
    title: 'Know what is needed up front',
    description:
      'The application tells you exactly which documents your chosen product requires before you start.',
  },
  {
    icon: Clock,
    title: 'Continue where you left off',
    description: 'Your progress is saved at every step, on any device.',
  },
  {
    icon: ShieldCheck,
    title: 'Your data is protected',
    description:
      'Identity documents and account details are encrypted, and we tell you before any credit check.',
  },
] as const;

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <span className="text-sm font-semibold tracking-tight">Advance Lending</span>
          <nav className="flex items-center gap-2" aria-label="Account">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/sign-in">Sign in</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/register">Create account</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main id="main" className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="max-w-2xl space-y-4">
            <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Apply for a loan, and see exactly where it stands
            </h1>
            <p className="text-base text-muted-foreground text-pretty">
              One application, one profile. Track every stage from submission through assessment to
              release — with no guessing about what happens next.
            </p>
            <div className="flex flex-col gap-2 pt-2 sm:flex-row">
              <Button size="touch" asChild>
                <Link href="/apply">Start an application</Link>
              </Button>
              <Button size="touch" variant="outline" asChild>
                <Link href="/sign-in">Check an existing application</Link>
              </Button>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="products-heading"
          className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-6"
        >
          <h2 id="products-heading" className="text-lg font-semibold tracking-tight">
            What we finance
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCT_CATEGORIES.map((product) => (
              <li key={product.category}>
                <Card className="h-full transition-colors hover:border-primary/40">
                  <CardHeader>
                    <div className="flex items-center gap-3">
                      <span className="rounded-md bg-primary-subtle p-2 text-primary">
                        <product.icon className="size-4" aria-hidden="true" />
                      </span>
                      <CardTitle as="h3">{product.name}</CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <CardDescription>{product.description}</CardDescription>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="assurances-heading"
          className="border-t border-border bg-muted/40"
        >
          <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
            <h2 id="assurances-heading" className="sr-only">
              What to expect
            </h2>
            <ul className="grid gap-6 sm:grid-cols-3">
              {ASSURANCES.map((item) => (
                <li key={item.title} className="flex flex-col gap-2">
                  <item.icon className="size-5 text-primary" aria-hidden="true" />
                  <h3 className="text-sm font-semibold">{item.title}</h3>
                  <p className="text-sm text-muted-foreground">{item.description}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 text-xs text-muted-foreground sm:px-6">
          <p>
            Loans are subject to credit assessment and approval. Terms shown during your application
            are the terms that apply to it.
          </p>
        </div>
      </footer>
    </div>
  );
}
