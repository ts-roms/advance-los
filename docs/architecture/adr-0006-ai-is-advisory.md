# ADR-0006: Models recommend; deterministic policy decides

**Status:** Accepted
**Date:** 2026-08-15

## Context

There is real value in models here: income analysis from bank statements,
document classification, fraud signals, default probability, collection
prioritisation.

There is also a specific failure mode. A gradient-boosted model that outputs
"decline" cannot say why in terms a customer or a regulator will accept, cannot
be reproduced once retrained, and cannot be shown to treat protected classes
consistently. Adverse action notices require a reason. "The model said so" is
not one.

## Decision

The pipeline is strictly ordered, and the model never occupies the last position:

```
AI prediction  ->  risk assessment  ->  deterministic policy rules  ->  decision
```

A model contributes **features and a recommendation**. A deterministic rule
engine evaluating a versioned policy makes the decision. A model may cause a
`REFER` — routing a file to a human — but may never be the sole cause of an
`APPROVE` or a `DECLINE`.

Concretely, in `CreditAssessment`:

- `modelName`, `modelVersion`, `modelScore` — what ran and what it said
- `modelExplanation` (JSONB) — feature attributions, so a recommendation can be
  explained rather than asserted

and in `DecisionRecord`:

- `rulesEvaluated` — every rule considered, with its inputs, result and effect,
  in evaluation order
- `inputSnapshot` — the exact facts the rules ran against
- `policyVersionId`, `productVersionId`, `engineVersion` — the versions in force

The decision is reproducible from `DecisionRecord` alone. Re-running the rules
over `inputSnapshot` under `policyVersionId` must yield `outcome` — and that is a
property we can test, which is the point.

Model serving is a separate Python/FastAPI service behind a port interface, so an
unavailable or slow model degrades the platform to policy-only decisioning rather
than taking origination down. `ML_SERVICE_ENABLED=false` is a supported
production configuration.

## Consequences

We forgo fully automated model-driven approval, and some accuracy with it.

In exchange, every declined applicant gets a reason traceable to a specific
versioned rule; every decision is reproducible years later; a retrained model
cannot silently change outcomes; and model drift shows up as a shift in `REFER`
volume — visible, and attached to a human review queue — rather than as a shift
in who gets credit.

`rulesEvaluated` also means a model's recommendation and the policy outcome are
both recorded even when they disagree. That disagreement is the dataset that
tells us whether a model is ready for more responsibility, and it accumulates
from day one rather than being unavailable exactly when the question is asked.
