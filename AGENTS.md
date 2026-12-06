# Working on JadualCikgu AI

- Preserve the FluffyBot deployment boundary. Use the dedicated JadualCikgu container, database volume and credentials.
- Keep model keys on the server. Every private query, export and mutation must be scoped to the authenticated workspace.
- Validate generated and edited schedules before publishing. Exercise infeasible input and tenant isolation when changing these paths.
- Run `python -m unittest discover -s tests -v`. Inspect rendered browser and PDF output after visual changes. Update `PROGRESS.md`.
