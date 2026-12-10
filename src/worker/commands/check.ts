import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { count } from '#lib/server/words.ts';
import { CommandError, findOrganisation, type Command } from '../command.ts';
import type { Answer, Recording, SourceReference } from '../providers.ts';
import { readSettings } from '../settings/store.ts';

/**
 * `check <organisation> [--save <folder>]`: makes one short call to each
 * provider switched on, to test the key, the model and the web search, and
 * prints what came back. It stores nothing. With `--save`, it writes each
 * call's raw responses to a file of its own in the folder, for recording
 * test data.
 */
export const check: Command = async (
	{ db, clock, providers, print, attemptTimeout },
	[slug, ...options]
) => {
	const folder = saveFolder(options);
	const organisation = await findOrganisation(db, slug);
	const settings = await readSettings(db, organisation.slug);
	const switchedOn = settings?.providers.filter((p) => p.switchedOn) ?? [];
	const name = `${organisation.name} (${organisation.slug})`;
	if (switchedOn.length === 0) {
		print(`No provider is switched on for ${name}.`);
		return;
	}

	print(`Checking the providers switched on for ${name}:`);
	let failed = 0;
	for (const setting of switchedOn) {
		const recordedAt = new Date(clock.now()).toISOString();
		// A check gets as long as an attempt of a call does.
		const { question, outcome, exchanges } = await providers[setting.provider].check(setting, {
			signal: AbortSignal.timeout(attemptTimeout)
		});

		print(`${setting.provider}, asking ${setting.model} "${question}"`);
		if (outcome.ok) {
			for (const line of describe(outcome.answer)) print(`  ${line}`);
		} else {
			failed++;
			const { error, retryable } = outcome.failure;
			const verdict = retryable ? 'a later attempt may succeed' : 'retrying will not help';
			print(`  Failed, and ${verdict}: ${error}`);
		}

		if (folder) {
			const recording: Recording = {
				provider: setting.provider,
				recordedAt,
				question,
				settings: setting,
				exchanges
			};
			const file = join(folder, `${setting.provider}.json`);
			await mkdir(folder, { recursive: true });
			await writeFile(file, `${JSON.stringify(recording, null, '\t')}\n`);
			print(`  Saved the raw responses to ${file}`);
		}
	}

	if (failed > 0) {
		throw new CommandError(`The check failed for ${failed} of ${switchedOn.length} providers.`);
	}
};

/** The folder that `--save <folder>` names, if any. */
function saveFolder(options: string[]): string | undefined {
	if (options.length === 0) return undefined;
	const [option, folder, ...rest] = options;
	if (option !== '--save' || !folder || rest.length > 0) {
		throw new CommandError('Give the folder to save the raw responses in, as --save <folder>.');
	}
	return folder;
}

/** What `check` prints about an answer. */
function describe(answer: Answer): string[] {
	const { searches } = answer.usage;
	const references = answer.sourceReferences.map(
		(r, i) => `  ${i + 1}. ${r.title === null ? '' : `${r.title} `}<${r.url}>${whereLed(r)}`
	);
	return [
		`The model that answered: ${answer.modelThatAnswered}`,
		`Searched: ${searches === 0 ? 'no' : `yes, ${count(searches, 'time')}`}`,
		...(references.length === 0
			? ['Source references: none']
			: ['Source references:', ...references]),
		`Ended: ${answer.finishReason}${answer.rawFinishReason === null ? '' : ` (${answer.rawFinishReason})`}`
	];
}

/** Where a source reference that is the provider's own redirect led, if it is one. */
function whereLed({ redirect }: SourceReference): string {
	if (!redirect) return '';
	return redirect.followed
		? `, which led to <${redirect.finalUrl}>`
		: ', a redirect that could not be followed';
}
