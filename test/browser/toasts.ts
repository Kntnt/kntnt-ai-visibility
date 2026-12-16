import type { Locator, Page } from '@playwright/test';

/** The region of the page that holds its toasts, in either language. */
export function toasts(page: Page): Locator {
	return page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });
}
