// The interface is English, and game terms (skills, stats, item modifiers) are shown exactly as
// the game data spells them. All interface texts pass through `t`, so another language could be
// added here later without touching the views.

/** Fill `{0}`, `{1}` … in an interface text with the given values. */
export function t(text: string, ...args: (string | number)[]): string {
	let result = text;
	args.forEach((arg, index) => {
		result = result.replace(`{${index}}`, String(arg));
	});
	return result;
}

export const LOCALE = "en";
