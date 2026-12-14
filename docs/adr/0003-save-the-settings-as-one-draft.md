# Save the settings as one draft, not field by field

From pass 3b, an administrator changes the settings in the interface's Settings, beside the settings file. What they change there, in every section but Users, is kept as a draft and saved together, after a review of what it will do, rather than each field being saved as it is left, as many apps do. We chose this on 14 December 2026, because a save here is seldom small. A new name variant, ending, tracked brand or domain makes the tool work out the hits of every stored answer again, a change to a provider that is switched on makes a test call to it, and nearly every change writes a change record, which is never removed and stands on the Overview and in the report. Saving field by field would do all that for every half-finished value, such as a model's name typed in two goes, and asking for a confirmation at each field would interrupt the administrator at every step. The draft records which fields were changed, not a copy of whole lists, so saving it writes only those fields, and what another administrator or an import changed elsewhere in the meantime stays.

## Considered options

- **Saving each field as it is left.** Rejected, for the reasons above.
- **Saving each item, such as a question or a tracked brand, with a button and a confirmation of its own.** Rejected: one confirmation after another.
- **Saving a whole section, with the lists it shows.** Rejected: a form opened before an import or another administrator added a question would remove that question again when it was saved.

## Consequences

- The review is worked out against the settings as they are when it opens, so it shows what saving will really do, also where someone else has changed the same field.
- The whole draft is saved in one transaction, through the same checks, change records and recalculation of the hits as the import, with one recalculation however many changes call for it. If a test call fails, nothing is saved, and the draft stays.
- The draft lives only in the browser tab, and leaving Settings with changes unsaved asks first.
- Users stay outside the draft: adding one gives a password link at once.
