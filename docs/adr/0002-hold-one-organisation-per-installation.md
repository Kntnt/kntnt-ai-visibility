# Hold one organisation per installation

An installation of the tool holds exactly one organisation: a company installs it to measure its own visibility, and whoever measures several companies, such as an agency or a host, runs one installation for each. The first two stages were built for several organisations in one installation, as the technical design's preparation for a SaaS service said, and that is where the interface of the third stage would have to choose. We chose one on 12 December 2026, for four reasons. A backup of the database is then the complete extraction that the product requirements ask for, so a measurement can be handed over or moved whole; with several, a dump holds everyone's data, a restore rolls them all back, and an organisation that leaves cannot be taken out, since the database refuses to remove answers. Organisations are kept apart by separate databases, not by a filter that every view, export and delivery must remember, which matters when one host measures companies that compete. A sign-in is one email address, so with several organisations an administrator of one could set a new password for a user who also administers others and take over their access, which only a third role, above the administrator, would prevent. And the interface needs no switching between organisations, no creating them and no memberships across them.

## Considered options

- **Several organisations per installation, as built.** One installation to upgrade, back up and watch, and self-registration in a SaaS stage would be a new row rather than a new installation. Rejected, since only the data and the worker were built for it, while access, shared sign-ins and a role above the administrator, the costly part, were not.
- **Several organisations behind a setting, or in a private fork.** A setting means building and testing all of it anyway, and anyone can turn it on in public code. A fork would part from the tool in sign-in and in every route, and would need an image and a review of its own at every release.

## Consequences

- Every row keeps its `organisation_id`, and Better Auth's organisation plugin stays, with one organisation, so that several organisations could come later by changing where a request finds its organisation, not every query.
- `import` creates the organisation the first time and refuses another, and the commands no longer name it. An installation that already holds several keeps collecting for all of them until it is split.
- A company with two own brands, or with two markets measured apart, runs two installations.
