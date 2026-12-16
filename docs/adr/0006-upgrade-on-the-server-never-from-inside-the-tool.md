# Upgrade on the server, never from inside the tool

Whoever runs the tool upgrades it on the server: by hand, as [Upgrading](../running.md#upgrading) says, and with `bin/upgrade <version>` from the release that brings it. We weighed on 16 December 2026 letting an administrator upgrade the tool from its interface, or letting the tool upgrade itself, and chose neither. To replace its own image, the app would need Docker's socket, which is root on the host, and an installation may share its server with other projects. The migrations go one way, so going back means restoring the backup made before the upgrade. And a release may ask for a step of whoever runs the server, as 0.6.0's key secret and 0.7.0's stricter `.env` did, which an upgrade that runs by itself would skip, leaving a tool that refuses to start.

The tool helps whoever runs the server instead. `bin/upgrade` runs the new release's checks and changes nothing where one fails, backs up, switches, and offers to go back by itself where the switch fails. Status tells administrators that a newer release is out, with a notice and no button.

## Considered options

- **Upgrading automatically,** with a container such as Watchtower, or a timer on the server that fetches the latest release. Rejected: it would skip the steps that a release asks for, and nobody would be there when a migration failed.
- **A button in the interface that asks a service on the host to upgrade.** It keeps Docker's socket out of the app, but not the steps of whoever runs the server, and it adds a service on the server that the app can set off. Rejected. Where someone else runs the installation for the organisation, the administrator who pressed it would not be whoever runs the server either.

## Consequences

- An upgrade is a command on the server, beside `bin/backup` and `bin/restore`.
- Each release's *Upgrading* section says, in a line that a script can read, whether it asks for steps of whoever runs the server, and `bin/upgrade` asks them to confirm that they have taken them.
- Someone must notice a new release. The worker asks GitHub once a day, unless `.env` switches it off, and Status tells administrators, who ask whoever runs the server to upgrade.
- Going back after an upgrade that succeeded is a restore: of the backup that `bin/upgrade` keeps from its latest upgrade, or of one of the server's own backups.
