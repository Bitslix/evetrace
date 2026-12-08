## What does this change?

<!-- A short summary of the change and why it is needed. -->

Closes #

## Type of change

- [ ] Bug fix
- [ ] Data / heuristics fix (alts, history, wars, activity ...)
- [ ] New feature or analysis
- [ ] Worker / data source
- [ ] Self-hosting / Docker
- [ ] Docs
- [ ] Refactoring / chore

## Screenshots

<!-- For UI changes: before and after. Delete this section otherwise. -->

## How was it tested?

<!-- Pages you checked, worker jobs you ran, test cases you added. -->

## Checklist

- [ ] `pnpm typecheck && pnpm lint && pnpm test` passes
- [ ] The change fits the existing look, theme and page structure (no redesigns)
- [ ] Schema changes come with a migration (`pnpm db:generate`)
- [ ] New external requests are throttled like the existing ones (see _Rate limits_ in the README)
- [ ] Hints that are not proof (alts, transfers, recruitment) are labelled as indications in the UI
- [ ] README updated if setup, configuration, URLs or the API changed
