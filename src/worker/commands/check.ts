import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { count } from '#lib/server/words.ts';
import { CommandError, findOrganisation, readOptions, type Command } from '../command.ts';
import { lookUpKey } from '../keys.ts';
import type { Answer, Failure, Recording, SourceReference } from '../providers.ts';
import { readSettings } from '../settings/store.ts';

/**
 * `check [--save <folder>] [--organisation <slug>]`: makes one short call to
 * each provider switched on for the installation's organisation, in the order
 * of the settings, to test the key, the model and the web search, and prints
 * what came back. It looks each key up as a call does: from `.env`, or as
 * entered in Settings. It stores nothing. With `--save`, it writes each
 * call's raw responses to a file of its own in the folder, for recording
 * test data.
 */
export const check: Command = async (
	{ db, clock, providers, keys, print, attemptTimeout },
	args
) => {
	const options = readOptions(args, 'check [--save <folder>] [--organisation <slug>]', {
		save: { type: 'string' }
	});
	const folder = options.save;
	const organisation = await findOrganisation(db, options.organisation);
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
		const key = await lookUpKey(db, organisation.id, setting.provider, keys);
		if (!key.ok) {
			// A stored key that can't be read: the provider is not asked.
			failed++;
			print(`${setting.provider}, asking ${setting.model}`);
			print(`  ${failedInWords(key.failure)}`);
			continue;
		}
		// A check gets as long as an attempt of a call does.
		const { question, outcome, exchanges } = await providers[setting.provider].check(setting, {
			signal: AbortSignal.timeout(attemptTimeout),
			apiKey: key.apiKey
		});

		print(`${setting.provider}, asking ${setting.model} "${question}"`);
		if (outcome.ok) {
			for (const line of describe(outcome.answer)) print(`  ${line}`);
		} else {
			failed++;
			print(`  ${failedInWords(outcome.failure)}`);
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

/** What `check` prints about a failure: `Failed, and retrying will not help: …`. */
function failedInWords({ error, retryable }: Failure): string {
	const verdict = retryable ? 'a later attempt may succeed' : 'retrying will not help';
	return `Failed, and ${verdict}: ${error}`;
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
