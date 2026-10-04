---
name: tdd
description: "Use when the user asks for TDD, test-first, red-green-refactor, or integration tests. For bug fixes, use when a clear, cheap local test target exists."
disable-model-invocation: true
---

# Test-driven development

Use this skill when the user asks for TDD or test-first work. For a bug fix,
use it when the broken behavior has a clear, cheap local test target. Skip a
new failing test when the path is unclear, expensive, integration-heavy,
production-only, or would need brittle mocks or broad fixture churn. Explain
that choice and use the closest useful verification instead.

Work in vertical red-green slices: one observable behavior, one test, one
minimal implementation, then the next slice. Do not write all tests first.

## Workflow

1. Understand the intended behavior, current behavior, affected path, and
   smallest useful reproduction. Read the project's glossary and relevant
   architecture decisions when present.
2. Identify the public interface, or seam, where behavior can be observed. For
   a new feature, agree on the important seams with the user before writing
   tests.
3. Write the smallest test that would have caught the defect or specifies the
   requested behavior. Assert an independently known result through the
   public interface.
4. Run the test and confirm it fails for the intended reason. Fix the test if
   it passes already or fails for an unrelated reason.
5. Make the smallest implementation change that makes the test pass. Rerun it
   after the change.
6. Run the closest relevant existing checks when the change has broader risk.
   Keep refactoring separate from the red-green loop.
7. If a failing test is impractical, state why and use the closest executable
   check, such as a focused script, manual reproduction, browser run, or
   integration check.

## Test quality

- Test behavior through public interfaces, not private methods or internal
  collaborators. Choose seams that survive refactors.
- Keep expected values independent from the implementation. Avoid assertions
  that recompute the result or pass by construction.
- Avoid tests coupled to implementation details, tautological expectations,
  timing, unrelated global state, or mocks that reproduce the code under test.
- Keep each test focused on one behavior. Add sibling coverage only when the
  observed failure exposes a broader class of defects.
- Do not weaken assertions to accommodate an implementation that violates the
  intended behavior.

For examples of test placement and mocking, read [tests.md](./tests.md) and
[mocking.md](./mocking.md).
