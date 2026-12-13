import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { overviewQuery, type OverviewChoice } from './address.ts';

/**
 * Shows the Overview of another choice by going to its address, which the
 * page reads as it reads any, so that the address always holds what the page
 * shows. The focus and the scroll stay where they are, and the browser's Back
 * button goes back to the choice before.
 */
export function showOverview(choice: OverviewChoice): Promise<void> {
	return goto(resolve(`/(tool)${overviewQuery(choice)}`), { reset: false });
}
