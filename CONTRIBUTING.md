# Contributing to mcpmux

Thanks for your interest in contributing! This guide will help you get started.

## Prerequisites

- [Node.js](https://nodejs.org/) >= 18
- npm (comes with Node.js)
- Git

## Getting Started

1. **Fork** the repository on GitHub.
2. **Clone** your fork:

   ```bash
   git clone https://github.com/<your-username>/mcpmux.git
   cd mcpmux
   ```

3. **Install dependencies:**

   ```bash
   npm install
   ```

4. **Create a branch** from `main`:

   ```bash
   git checkout -b feat/my-feature
   ```

   Use a prefix that matches the type of change: `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `test/`.

## Development Workflow

```bash
npm run dev                # Run gateway in development mode (tsx)
npm run check              # Type-check without emitting
npm run lint               # Run ESLint
npm run format             # Format with Prettier
npm run format:check       # Check formatting without writing
```

### Testing

```bash
npm run test               # Unit tests (scoring)
npm run smoke              # End-to-end smoke test against mock upstream
npm run dev:mock-upstream  # Start a mock upstream server for local testing
npm run measure-savings    # Token savings report for a config
```

## Commit Conventions

This project uses [Conventional Commits](https://www.conventionalcommits.org/) enforced by [commitlint](https://commitlint.js.org/). Every commit message must follow this format:

```
type(scope): description
```

**Allowed types:** `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `perf`, `style`, `build`, `revert`

Examples:

```
feat(scoring): add keyword frequency signal
fix(upstream): handle connection timeout gracefully
docs: update configuration reference in README
chore: bump typescript to 5.9
```

Git hooks (via Husky) run automatically on commit:

- **pre-commit** — runs lint-staged (ESLint + Prettier) and type-check
- **commit-msg** — validates the commit message format

## Pull Request Process

1. Make sure your branch is up to date with `main`.
2. Run the full check suite before pushing:

   ```bash
   npm run check && npm run lint && npm run test
   ```

3. Push your branch and open a pull request.
4. Fill out the PR template — include a summary, test plan, and note any breaking changes.
5. Wait for CI to pass and a maintainer to review.

## Code Style

Code style is enforced automatically:

- **Prettier** handles formatting (single quotes, trailing commas, 100-char width).
- **ESLint** catches code quality issues with TypeScript-aware rules.
- **lint-staged** runs both on every commit so you don't need to think about it.

## Project Structure

```
src/
├── cli.ts          # CLI entry point
├── config.ts       # Config loading (JSON/YAML)
├── gateway.ts      # Main gateway logic & MCP server setup
├── upstream.ts     # Upstream server pool management
├── scoring.ts      # Tool ranking/scoring algorithm
├── types.ts        # Type definitions
└── test/
    ├── scoring.test.ts      # Scoring unit tests
    ├── smoke-client.ts      # E2E smoke test client
    ├── measure-savings.ts   # Token savings measurement
    ├── mock-upstream.ts     # Mock upstream server
    └── fixtures/            # Test config fixtures
```

## Reporting Issues

Found a bug or have a feature idea? [Open an issue](https://github.com/omer-ayhan/mcpmux/issues/new/choose) using one of the provided templates.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
