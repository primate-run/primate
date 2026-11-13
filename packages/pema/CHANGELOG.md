# Pema changelog

## 0.14.1 (2026-11-13)

- Remove quadratic regular-expression backtracking from `p.string.email()`
  for hostile long dot sequences. Accepted inputs and custom messages are
  unchanged. This patch does not add SMTP/DNS email-length restrictions.

Update the project lockfile and reinstall to select the fixed package.
