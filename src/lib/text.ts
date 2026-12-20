export function slugify(input: string, maxLength = 80): string {
	const slug = input
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, maxLength)
		.replace(/-+$/g, '');
	return slug || 'item';
}

const ESCAPES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/**
 * Render user-supplied plain text as safe HTML: escapes everything, keeps paragraphs and
 * line breaks, and turns bare URLs into nofollow links. Never trust stored HTML.
 */
export function renderText(text: string): string {
	return text
		.replace(/\r\n?/g, '\n')
		.trim()
		.split(/\n{2,}/)
		.filter(Boolean)
		.map((para) => {
			let html = '';
			let last = 0;
			for (const m of para.matchAll(URL_RE)) {
				html += escapeHtml(para.slice(last, m.index));
				const url = escapeHtml(m[0]);
				const label = escapeHtml(m[0].replace(/^https?:\/\/(www\.)?/, '').slice(0, 60));
				html += `<a href="${url}" rel="nofollow noopener noreferrer" target="_blank">${label}</a>`;
				last = m.index! + m[0].length;
			}
			html += escapeHtml(para.slice(last));
			return `<p>${html.replace(/\n/g, '<br>')}</p>`;
		})
		.join('');
}

/** Convert legacy/scraped HTML-ish text into plain text. */
export function htmlToText(input: string): string {
	return input
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
		.replace(/<a [^>]*href="([^"]+)"[^>]*>.*?<\/a>/gi, '$1')
		.replace(/<[^>]+>/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/[ \t]+\n/g, '\n')
		.trim();
}

export function excerpt(text: string, length = 180): string {
	const flat = text.replace(/\s+/g, ' ').trim();
	if (flat.length <= length) return flat;
	return flat.slice(0, flat.lastIndexOf(' ', length) > 0 ? flat.lastIndexOf(' ', length) : length) + '…';
}

export function initials(name: string): string {
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((p) => p[0]!.toUpperCase())
		.join('');
}
