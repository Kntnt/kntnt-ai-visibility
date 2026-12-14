# Let an administrator correct a question and keep it the same question

A question is known by its text, and a reworded question is a new one, since the old answers were given to the old wording and cannot be asked again. From pass 3b, an administrator who changes a question's text in Settings chooses whether the change is a correction, which keeps it the same question, with its answers and its days, or a new question, which archives the old one with its answers. We chose on 14 December 2026 to leave that choice to the administrator, rather than to a rule or to the providers, because no rule can tell a misspelling put right from a new word: "smal" to "small" and "best" to "bust" each change one letter. A dictionary would know one language and no names of places or brands. Asking the providers whether the two wordings mean the same would give verdicts that cannot be repeated, would need keys and a network at every save, and would judge what a model understands rather than what the providers answer, which with web search can differ for one misspelt word. A rule guards the choice instead. Correction is chosen by default only where nothing but capitals and punctuation differ. Choosing it where up to two words differ, by at most one letter each, or two in a word of eight letters or more, gives an orange warning, and where more differs, a red warning and a box to tick, so that a large change can be called a correction on purpose but not by mistake.

## Considered options

- **Every changed text makes a new question,** as in the settings file. Rejected: a misspelling put right would cut a question's history in two.
- **A rule decides alone,** by how many letters changed. Rejected, since one changed letter can make another word.
- **The providers vote on whether the wordings mean the same.** Rejected, for the reasons above.

## Consequences

- A correction joins the answers before and after it for good, as answers to one question, and its change record gives the text before and after, so that a reader of the report sees it.
- Each call stores the text it asked, so that an answer from before a correction still shows how its question was worded. The upgrade gives the calls already stored their question's text, which is safe since no question could be corrected before.
- The settings file still knows a question by its text alone, and a changed text there makes a new question. Corrections are made in the interface, where the warnings are shown.
