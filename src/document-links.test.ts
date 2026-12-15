import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { brokenLinks } from '#test/document-links.ts';

describe('the check of the links', () => {
	let folder: string;

	/** Writes the documents into a folder of the test's own, by their paths in it. */
	async function documents(files: Record<string, string>): Promise<string> {
		folder = await mkdtemp(join(tmpdir(), 'documents-'));
		for (const [path, text] of Object.entries(files)) {
			await mkdir(dirname(join(folder, path)), { recursive: true });
			await writeFile(join(folder, path), text);
		}
		return folder;
	}

	afterEach(async () => {
		await rm(folder, { recursive: true, force: true });
	});

	test('finds a link to a file that does not exist', async () => {
		const root = await documents({
			'README.md': '# Title\n\nSee [the guide](docs/guide.md).\n'
		});
		expect(await brokenLinks(root, ['README.md'])).toEqual([
			'README.md:3: docs/guide.md leads to no file'
		]);
	});

	test('finds an anchor that names no heading in its file, by GitHub’s anchors', async () => {
		const root = await documents({
			'README.md': [
				'# Title',
				'',
				'Read [the commands](docs/guide.md#the-commands),',
				'[the settings file](docs/guide.md#the-settings-file),',
				'and [the FAQ](docs/guide.md#frequently-asked-questions-faq).',
				''
			].join('\n'),
			'docs/guide.md': '# Guide\n\n## The `settings` file\n\n## Frequently asked questions (FAQ)\n'
		});
		expect(await brokenLinks(root, ['README.md'])).toEqual([
			'README.md:3: docs/guide.md#the-commands names no heading in docs/guide.md'
		]);
	});

	test('reads an anchor alone as one in the same document, a repeated heading’s with a number', async () => {
		const root = await documents({
			'docs/guide.md': [
				'# Guide',
				'',
				'## Notes',
				'',
				'## Notes',
				'',
				'See [the first notes](#notes), [the second](#notes-1) and [the third](#notes-2).',
				''
			].join('\n')
		});
		expect(await brokenLinks(root, ['docs/guide.md'])).toEqual([
			'docs/guide.md:7: #notes-2 names no heading in docs/guide.md'
		]);
	});
});

test('every relative link in the documents leads to a file, and every anchor to a heading in it', async () => {
	const root = fileURLToPath(new URL('..', import.meta.url));
	const inFolder = async (folder: string) =>
		(await readdir(join(root, folder)))
			.filter((name) => name.endsWith('.md'))
			.map((name) => join(folder, name));
	const documents = [
		'README.md',
		'CONTRIBUTING.md',
		'CHANGELOG.md',
		'GLOSSARY.md',
		...(await inFolder('docs')),
		...(await inFolder('docs/adr'))
	];
	expect(documents).toEqual(
		expect.arrayContaining(['docs/product-requirements.md', 'docs/technical-design.md'])
	);
	expect(await brokenLinks(root, documents)).toEqual([]);
});
