# CodeGuard GitHub Action

Catch hallucinated packages, hardcoded secrets, and security issues in your CI/CD pipeline.

## Usage

```yaml
name: CodeGuard Scan

on: [push, pull_request]

jobs:
  codeguard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run CodeGuard
        uses: koilabsio/codeguard-action@v1
        with:
          score-threshold: 70
          fail-on-hallucinated: true
          fail-on-secrets: true
```

## Inputs

| Input | Description | Default |
|-------|-------------|---------|
| `score-threshold` | Minimum Vibe Coder Score to pass (0-100) | `70` |
| `fail-on-hallucinated` | Fail if hallucinated packages are found | `true` |
| `fail-on-secrets` | Fail if hardcoded secrets are found | `true` |
| `fail-on-typosquat` | Fail if typosquat risks are found | `false` |
| `working-directory` | Directory to scan | `.` |
| `exclude-patterns` | Comma-separated glob patterns to exclude | `**/node_modules/**,...` |

## Outputs

| Output | Description |
|--------|-------------|
| `score` | Vibe Coder Score (0-100) |
| `hallucinated-count` | Number of hallucinated packages found |
| `secrets-count` | Number of secrets found |
| `typosquat-count` | Number of typosquat risks found |
| `passed` | Whether the scan passed all checks |

## What It Detects

### Hallucinated Packages
AI coding assistants sometimes suggest packages that don't exist on npm. CodeGuard verifies every dependency actually exists.

### Hardcoded Secrets
- OpenAI API keys
- AWS access keys
- GitHub tokens
- Stripe keys
- Database URLs with credentials
- And more...

### Typosquat Risks
Catches packages with names suspiciously similar to popular packages (e.g., `lodash` → `loadash`).

## Example Workflow

```yaml
name: Security Check

on:
  pull_request:
    paths:
      - 'package.json'
      - 'package-lock.json'
      - '**/*.ts'
      - '**/*.js'

jobs:
  codeguard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: CodeGuard Scan
        id: codeguard
        uses: koilabsio/codeguard-action@v1
        with:
          score-threshold: 80

      - name: Comment on PR
        if: failure()
        uses: actions/github-script@v7
        with:
          script: |
            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body: '⚠️ CodeGuard found security issues. Please review the action logs.'
            })
```

## Related

- [CodeGuard VS Code Extension](https://marketplace.visualstudio.com/items?itemName=koilabsio.koilabs-codeguard)

## License

MIT
