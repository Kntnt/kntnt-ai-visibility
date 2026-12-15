# Let an integrator connect the destinations

The fourth stage sends an organisation's data to destinations outside the tool, where a receiver writes it to a store of the organisation's own, such as a data warehouse. Whoever connects a store is often not whoever runs the tool, but a technician at the organisation, or a consultant it hires, who works from the documentation, and when the store stops taking deliveries, it is the organisation's to notice and mend. Until now a user has been an administrator, who may change everything, or an observer, who changes nothing. We chose on 15 December 2026 a third role, the integrator, who sees all that an observer sees and also connects, changes and removes the destinations, sees their secrets and asks for their deliveries again, but changes nothing else. The observer keeps its plain promise of changing nothing, the administrator decides who may send the organisation's data out of the tool, and whoever runs the tool is not needed each time the organisation changes its store.

## Considered options

- **Only administrators connect destinations,** and pass each secret on to the technician, as they pass on a link for choosing a password. Rejected: whoever runs the tool would be needed for every change on the organisation's side, or the technician would be made an administrator, free to change the measurement.
- **Observers connect destinations.** Rejected: an observer would no longer change nothing, and every observer, such as a marketer let in to read the results, could redirect or remove a store that someone else connected.
- **The name "exporter".** Rejected, since an export is a file that a user downloads, which observers may do as well. What sets the role apart is the deliveries.

## Consequences

- A member's role is `administrator`, `integrator` or `observer`. The organisation still keeps at least one administrator, and an integrator ranks below one.
- The destinations are no part of the settings: they have a view of their own, for administrators and integrators, outside the draft, with no change records, and the settings file holds none.
- While a destination fails to take its deliveries, every user is warned, observers too, since the store is the organisation's.
