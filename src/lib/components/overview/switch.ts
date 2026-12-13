/**
 * The classes of an item of a switch, a toggle group of which one item is
 * always chosen, such as the Breakdown card's metric: the one chosen in the
 * primary colour, as every switch of the tool has it, rather than in the
 * toggle group's own muted one.
 */
export const switchItem =
	'h-8 cursor-pointer px-3 text-sm text-secondary-foreground hover:text-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary data-[state=on]:hover:text-primary-foreground';
