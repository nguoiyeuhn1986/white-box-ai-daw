# Lint warning baseline

The current repository lint baseline is **148 warnings, 0 errors**. Warnings
are accepted only when they are already present in this inventory and are
reviewed as technical debt. CI fails on any ESLint error; contributors must
not disable rules globally or introduce new warnings. A baseline update must
include the warning-count change and a reason in the same review.

The Phase 16 release work removes its own newly introduced warnings; remaining
warnings are legacy unused symbols and hook dependency notices in unrelated
modules.
