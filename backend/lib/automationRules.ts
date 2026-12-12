import { MAX_MESSAGE_BYTES, composeReply, messageBytes, replyMessages, waitsForAnswer } from './automationDelivery.ts';
import type {
    AutomationMatchMode, AutomationRule, AutomationRuleRequest, AutomationRuleUpdateRequest,
} from '../../shared/types/automation.ts';

// checks a rule must pass as a whole, shared by the validators (a new rule) and the service (a rule after an update)

// a keyword rule needs a keyword and an any-comment rule takes none; null means the list fits the mode
export function keywordsProblem(matchMode: AutomationMatchMode, keywords: string[]): string | null {
    if (matchMode === 'any') return keywords.length > 0 ? 'A rule that answers any comment has no keywords. Remove them, or choose a keyword match.' : null;
    return keywords.length === 0 ? 'Add at least one keyword' : null;
}

export interface ReplyActions {
    privateReplyEnabled: boolean;
    replyText: string;
    publicReplyEnabled: boolean;
    publicReplyTexts: string[];
    requireFollow: boolean;
    linkAfterReply?: boolean;
}

// other wordings of the first message; one is picked per comment
export const MAX_REPLY_VARIANTS = 4;

// a rule made without its own texts asks the person to follow and reply YES, in three wordings, and reminds non-followers once
export const DEFAULT_FOLLOW_FIRST_MESSAGE = 'Thanks for commenting! Do you follow me? If you do, type YES here and I will send the link right away.';
export const DEFAULT_FOLLOW_VARIANTS = [
    'Hey, glad this one helped. Quick check first: are you following me? Reply YES and the link is yours.',
    'Want the link? Follow this account, then answer this message with YES and I will send it over.',
];
export const DEFAULT_FOLLOW_REMINDER = 'I cannot see a follow from you yet. Tap Follow on my profile, then type YES here once more and I will send the link.';

// a rule answers with a private reply, a public reply or both, and each one it uses needs its text; the followers-only
// wait starts with the private reply. null means the actions fit together
export function replyActionsProblem(rule: ReplyActions): string | null {
    if (!rule.privateReplyEnabled && !rule.publicReplyEnabled) return 'Turn on the private reply, the public reply, or both';
    if (rule.privateReplyEnabled && !rule.replyText) return 'Write the reply to send';
    if (rule.publicReplyEnabled && rule.publicReplyTexts.length === 0) return 'Write at least one public reply';
    if (rule.requireFollow && !rule.privateReplyEnabled) return 'Sending the link only to followers needs the private reply. Turn it on, or turn off the followers-only option.';
    if (rule.linkAfterReply && !rule.privateReplyEnabled) return 'Sending the link after a reply needs the private reply. Turn it on, or send the link right away.';
    return null;
}

// both messages are needed before a rule can ask people to follow; null means the rule is complete
export function followTextsProblem(rule: { requireFollow: boolean; linkAfterReply?: boolean; followPromptText: string | null; notFollowingText: string | null }): string | null {
    if (rule.requireFollow && !rule.followPromptText) return 'Write the message that asks people to follow you and reply';
    if (rule.requireFollow && !rule.notFollowingText) return 'Write the reminder for people who do not follow you yet';
    if (rule.linkAfterReply && !rule.followPromptText) return 'Write the first message, which asks people to reply and has no link';
    return null;
}

// the reply with its link always goes out at some point, and every wording of the first message may be the one picked,
// so each is measured as Instagram will receive it; nothing is measured when the rule sends no private reply
export function privateReplySizeProblem(rule: Parameters<typeof replyMessages>[0] & { privateReplyEnabled: boolean }): string | null {
    if (!rule.privateReplyEnabled) return null;
    const replyWithLinkBytes = messageBytes(composeReply(rule.replyText, rule.linkUrl));
    if (replyWithLinkBytes > MAX_MESSAGE_BYTES) {
        return `The reply with its link is ${replyWithLinkBytes} bytes; Instagram accepts at most ${MAX_MESSAGE_BYTES}. Shorten the text or the link.`;
    }
    for (const message of replyMessages(rule)) {
        const bytes = messageBytes(message);
        if (bytes > MAX_MESSAGE_BYTES) {
            return `A wording of the first message is ${bytes} bytes${waitsForAnswer(rule) ? '' : ' with its link'}; Instagram accepts at most ${MAX_MESSAGE_BYTES}. Shorten it.`;
        }
    }
    return null;
}

// the first message and the reminder are sent as they are, so each must fit one Instagram message
export function followTextsSizeProblem(rule: { followPromptText: string | null; notFollowingText: string | null }): string | null {
    for (const [label, text] of [['The first message', rule.followPromptText], ['The reminder', rule.notFollowingText]] as const) {
        const bytes = text ? messageBytes(text) : 0;
        if (bytes > MAX_MESSAGE_BYTES) return `${label} is ${bytes} bytes; Instagram accepts at most ${MAX_MESSAGE_BYTES}. Shorten it.`;
    }
    return null;
}

type RuleValidationState = ReplyActions & Parameters<typeof privateReplySizeProblem>[0] & Parameters<typeof followTextsProblem>[0] & Parameters<typeof followTextsSizeProblem>[0] & {
    matchMode: AutomationMatchMode;
    keywords: string[];
};

function ruleStateProblem(rule: RuleValidationState, includeFollowPresence: boolean): string | null {
    return keywordsProblem(rule.matchMode, rule.keywords)
        ?? replyActionsProblem(rule)
        ?? privateReplySizeProblem(rule)
        ?? (includeFollowPresence ? followTextsProblem(rule) : null)
        ?? followTextsSizeProblem(rule);
}

export type NewAutomationRuleFields = Omit<AutomationRule, 'id' | 'accountId' | 'createdAt' | 'updatedAt'>;

// normalizes defaults for a newly created rule and validates its actions and Instagram byte limits
export function prepareNewRule(input: AutomationRuleRequest): { rule?: NewAutomationRuleFields; problem?: string } {
    const matchMode = input.matchMode ?? 'contains';
    const rule: NewAutomationRuleFields = {
        name: input.name,
        keywords: matchMode === 'any' ? [] : input.keywords,
        matchMode,
        caseSensitive: input.caseSensitive ?? false,
        mediaIds: input.mediaIds ?? [],
        privateReplyEnabled: input.privateReplyEnabled ?? true,
        replyText: input.replyText,
        linkUrl: input.linkUrl ?? null,
        publicReplyEnabled: input.publicReplyEnabled ?? false,
        publicReplyTexts: input.publicReplyTexts ?? [],
        enabled: input.enabled ?? false,
        hourlyLimit: input.hourlyLimit ?? null,
        requireFollow: input.requireFollow ?? false,
        followPromptText: input.followPromptText ?? null,
        notFollowingText: input.notFollowingText ?? null,
        linkAfterReply: input.linkAfterReply ?? false,
        replyVariants: input.replyVariants ?? [],
    };
    const problem = ruleStateProblem(rule, false);
    return problem ? { problem } : { rule };
}

// what a rule will look like once saved, checked across fields: keywords against the match mode, the reply actions
// and the followers-only messages; switching to any comment clears the keywords, since such a rule takes none
export function resolveRuleChanges(current: AutomationRule, changes: AutomationRuleUpdateRequest): { resolved?: AutomationRuleUpdateRequest; problem?: string } {
    const matchMode = changes.matchMode ?? current.matchMode;
    const resolved = { ...changes };
    if (matchMode === 'any' && changes.keywords === undefined && current.keywords.length > 0) resolved.keywords = [];
    const merged: RuleValidationState = {
        matchMode,
        keywords: resolved.keywords ?? current.keywords,
        privateReplyEnabled: resolved.privateReplyEnabled ?? current.privateReplyEnabled,
        replyText: resolved.replyText ?? current.replyText,
        linkUrl: resolved.linkUrl === undefined ? current.linkUrl : resolved.linkUrl,
        publicReplyEnabled: resolved.publicReplyEnabled ?? current.publicReplyEnabled,
        publicReplyTexts: resolved.publicReplyTexts ?? current.publicReplyTexts,
        requireFollow: resolved.requireFollow ?? current.requireFollow,
        linkAfterReply: resolved.linkAfterReply ?? current.linkAfterReply,
        followPromptText: resolved.followPromptText === undefined ? current.followPromptText : resolved.followPromptText,
        notFollowingText: resolved.notFollowingText === undefined ? current.notFollowingText : resolved.notFollowingText,
        replyVariants: resolved.replyVariants ?? current.replyVariants,
    };
    const problem = ruleStateProblem(merged, true);
    return problem ? { problem } : { resolved };
}
