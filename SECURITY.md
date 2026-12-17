# Security

## Reporting a problem

Please report security problems privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Please don't open a public issue for a security problem.

You can expect a first reply within a week. Once a fix is ready, it ships in a new build of the game and the report is credited, unless you'd rather stay anonymous.

## What's in scope

The game is a single offline HTML file: it makes no network requests, stores only progress and settings in the browser's local storage, and puts all text on the page only as plain text. Problems that break any of that are in scope, as are problems in the build and test tools in this repository.

## How it's checked

Every push and pull request runs CodeQL, a dependency review and a gitleaks secret scan of the full history. An OWASP ZAP baseline scan of the built game runs on every push to main and weekly. Dependabot alerts on vulnerable dependencies and opens pull requests to fix them. OpenSSF Scorecard runs weekly.
