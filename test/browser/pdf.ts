// The legacy build, which is the one for Node.js.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** A page of a PDF, its sizes in points. */
export interface PdfPage {
	width: number;
	height: number;
	/** Its text, its words parted by single spaces. */
	text: string;
	/** Its text in the pieces the PDF draws it in, such as a chart's label. */
	pieces: string[];
	/** How far from the page's left edge its text reaches at the most, so that text run off the page shows. */
	textRight: number;
}

/** The size of an A4 page in points, upright: 210 by 297 millimetres. */
export const a4 = { width: (210 / 25.4) * 72, height: (297 / 25.4) * 72 };

/** A length in millimetres, in points. */
export const mm = (millimetres: number) => (millimetres / 25.4) * 72;

/** Reads the pages of a PDF, such as one that `page.pdf()` printed. */
export async function readPdf(data: Uint8Array): Promise<PdfPage[]> {
	const loading = getDocument({ data: new Uint8Array(data) });
	try {
		const pdf = await loading.promise;
		const pages: PdfPage[] = [];
		for (let number = 1; number <= pdf.numPages; number++) {
			const page = await pdf.getPage(number);
			const [left, bottom, right, top] = page.view;
			const texts = (await page.getTextContent()).items.filter((item) => 'str' in item);
			pages.push({
				width: right - left,
				height: top - bottom,
				text: texts
					.map((item) => item.str)
					.join(' ')
					.replace(/\s+/g, ' ')
					.trim(),
				pieces: texts.map((item) => item.str.trim()).filter((piece) => piece !== ''),
				// An item's transform ends with where it starts on the page.
				textRight: Math.max(
					0,
					...texts
						.filter((item) => item.str.trim() !== '')
						.map((item) => (item.transform as number[])[4] + item.width)
				)
			});
		}
		return pages;
	} finally {
		await loading.destroy();
	}
}
