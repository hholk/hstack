---
name: tdd
description: "Use when the user asks for TDD, test-first, red-green-refactor, or integration tests. For bug fixes, use when a clear, cheap local test target exists."
disable-model-invocation: true
---

# Test-driven development

TDD is the red → green loop. This skill is the reference that makes that loop
produce tests worth keeping: what a good test is, where tests go, the
anti-patterns, and the rules of the loop. Consult it before and during each
cycle.

Use it when the user asks for TDD or test-first work, or when a bug has a
clear, cheap local test target. Skip a new failing test when the path is
unclear, expensive, integration-heavy, production-only, or would need brittle
mocks or broad fixture churn. Explain why and choose the closest useful
verification instead.

When exploring the codebase, read `GLOSSARY.md` if it exists so test names and
interface vocabulary match the project's domain language, and respect ADRs in
the area you're touching.

## What a good test is

Tests verify behavior through public interfaces, not implementation details.
A good test reads like a specification: "user can checkout with valid cart"
tells you exactly what capability exists, and survives refactors because it
doesn't care about internals.

See [tests.md](./tests.md) for examples and [mocking.md](./mocking.md) for
mocking guidelines.

## Seams: where tests go

A **seam** is the public boundary where behavior can be observed without
reaching inside. Tests live at seams, never against internals. For new feature
work, agree on the important seams with the user before writing tests.

When the shape of an interface is itself in question, consult the
`codebase-design` skill for its shared vocabulary around modules, interfaces,
depth, seams, adapters, and locality.

## Anti-patterns

- **Implementation-coupled**: mocks internal collaborators, tests private
  methods, or verifies through a side channel. The test breaks when code is
  refactored even though behavior has not changed.
- **Tautological**: the assertion recomputes the expected value the way the
  code does (`expect(add(a, b)).toBe(a + b)`), so it passes by construction.
  Expected values come from an independent source such as a literal, worked
  example, or specification.
- **Mock drift**: a boundary mock returns, raises, or writes something the real
  dependency never would, so the test passes against behavior that does not
  exist. Derive mock behavior from an independent source of truth such as a
  recorded response, the dependency's docs or types, or a contract test.
- **Horizontal slicing**: writing all tests first, then all implementation.
  Bulk tests verify imagined behavior. Work in vertical slices so each test
  responds to what the previous cycle taught you.

## Rules of the loop

- **Red before green.** Write a failing test, then only enough code to pass it.
  Do not anticipate future tests or add speculative features.
- **One slice at a time.** One seam, one test, one minimal implementation per
  cycle.
- **Refactoring is separate.** Keep it out of the red-green implementation
  loop and handle it during review.
- **Keep the regression focused.** If a failure exposes a broader class of
  problems, land the focused path first, then consider sibling coverage.
- **Preserve intent.** Do not weaken assertions or change tests to match an
  implementation that violates the expected behavior.

If a failing-before check is impractical, state the reason and report the
closest executable check used instead. Report the observed evidence, not only
the result.
