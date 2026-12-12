import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    followTextsProblem, followTextsSizeProblem, keywordsProblem, prepareNewRule, privateReplySizeProblem, resolveRuleChanges,
} from '../../lib/automationRules.ts';
import type { AutomationRule } from '../../../shared/types/automation.ts';

function rule(overrides: Partial<AutomationRule> = {}): AutomationRule {
    return {
        id: 'rule-1',
        accountId: 'ig1',
        name: 'Guide',
        keywords: ['GUIDE'],
        matchMode: 'contains',
        caseSensitive: false,
        mediaIds: [],
        privateReplyEnabled: true,
        replyText: 'Here it is',
        linkUrl: 'https://example.com/g',
        publicReplyEnabled: false,
        publicReplyTexts: [],
        enabled: false,
        hourlyLimit: null,
        requireFollow: false,
        followPromptText: null,
        notFollowingText: null,
        linkAfterReply: false,
        replyVariants: [],
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
        ...overrides,
    };
}

test('a keyword rule needs a keyword and an any-comment rule takes none', () => {
    assert.equal(keywordsProblem('contains', ['GUIDE']), null);
    assert.equal(keywordsProblem('exact', []), 'Add at least one keyword');
    assert.equal(keywordsProblem('any', []), null);
    assert.match(keywordsProblem('any', ['GUIDE'])!, /answers any comment has no keywords/);
});

test('a followers-only rule needs both of its messages; any other rule needs neither', () => {
    assert.equal(followTextsProblem({ requireFollow: false, followPromptText: null, notFollowingText: null }), null);
    assert.match(followTextsProblem({ requireFollow: true, followPromptText: null, notFollowingText: 'x' })!, /asks people to follow you and reply/);
    assert.match(followTextsProblem({ requireFollow: true, followPromptText: 'x', notFollowingText: null })!, /reminder/);
    assert.equal(followTextsProblem({ requireFollow: true, followPromptText: 'x', notFollowingText: 'y' }), null);
});

test('private reply and follow text size checks enforce Instagram\'s 1,000-byte limit', () => {
    assert.equal(privateReplySizeProblem(rule({ privateReplyEnabled: false, replyText: 'é'.repeat(600) })), null);
    assert.match(privateReplySizeProblem(rule({ replyText: 'é'.repeat(500), linkUrl: 'https://example.com/guide' }))!, /is 1027 bytes; Instagram accepts at most 1000/);
    assert.match(privateReplySizeProblem(rule({ replyVariants: ['é'.repeat(500)] }))!, /wording of the first message is 1023 bytes with its link/);
    assert.match(followTextsSizeProblem({ followPromptText: 'é'.repeat(501), notFollowingText: null })!, /The first message is 1002 bytes/);
    assert.match(followTextsSizeProblem({ followPromptText: null, notFollowingText: 'é'.repeat(501) })!, /The reminder is 1002 bytes/);
});

test('prepareNewRule applies defaults, clears keywords for any-comment rules, and rejects invalid replies', () => {
    const anyRule = prepareNewRule({
        accountId: 'ig1', name: 'Giveaway', keywords: ['IGNORED'], matchMode: 'any', replyText: 'Thanks',
    });
    assert.deepEqual(anyRule.rule?.keywords, []);
    assert.equal(anyRule.rule?.privateReplyEnabled, true);
    assert.equal(anyRule.rule?.enabled, false);

    const tooLong = prepareNewRule({
        accountId: 'ig1', name: 'Too long', keywords: ['GUIDE'], replyText: 'é'.repeat(501),
    });
    assert.match(tooLong.problem!, /is 1002 bytes; Instagram accepts at most 1000/);
});

test('resolveRuleChanges clears keywords when switching to any-comment and validates merged fields', () => {
    const toAny = resolveRuleChanges(rule(), { matchMode: 'any' });
    assert.deepEqual(toAny.resolved?.keywords, []);

    const backToContains = resolveRuleChanges(rule({ matchMode: 'any', keywords: [] }), { matchMode: 'contains' });
    assert.equal(backToContains.problem, 'Add at least one keyword');

    const missingFollowReminder = resolveRuleChanges(rule(), { requireFollow: true, followPromptText: 'Follow and reply' });
    assert.match(missingFollowReminder.problem!, /reminder/);
});
