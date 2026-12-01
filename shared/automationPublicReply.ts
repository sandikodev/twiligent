// Shared public-reply limits and validation used by both the Worker and the React rule editor.

// a rule rotates between at most five texts, so a busy post does not fill with the same words
export const MAX_PUBLIC_REPLY_TEXTS = 5;
// Instagram allows 2,200 characters in a comment; a short reply reads as a person's and is less likely to look like spam
export const MAX_PUBLIC_REPLY_CHARS = 300;
// Instagram's older API refused comments with more than 4 hashtags or more than 1 link; the same bounds keep replies safe
const MAX_PUBLIC_HASHTAGS = 4;
const MAX_PUBLIC_LINKS = 1;

const HASHTAG = /(^|\s)#[\p{L}\p{N}_]+/gu;
const LINK = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;

// what is wrong with one public reply text, or null when Instagram should take it
export function publicReplyTextProblem(text: string): string | null {
    if (text.length > MAX_PUBLIC_REPLY_CHARS) return `A public reply can be at most ${MAX_PUBLIC_REPLY_CHARS} characters`;
    if ((text.match(HASHTAG) ?? []).length > MAX_PUBLIC_HASHTAGS) return `A public reply can have at most ${MAX_PUBLIC_HASHTAGS} hashtags`;
    if ((text.match(LINK) ?? []).length > MAX_PUBLIC_LINKS) return `A public reply can have at most ${MAX_PUBLIC_LINKS} link; put the rest in the private reply`;
    return null;
}
