/** The text of a field of a form sent to the server, or '' where it was not sent or is a file. */
export function field(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}
