const EVENT_MESSAGE_SEND = 1;
const TRIGGER_KEYWORD = 1;
const TRIGGER_SPAM = 3;
const TRIGGER_MENTION_SPAM = 5;
const ACTION_BLOCK_MESSAGE = 1;
const ACTION_SEND_ALERT = 2;

const MANAGED_RULE_PREFIX = 'SYS-F1ex | ';
const scamPatterns = [
  '(?i)\\bfree\\s+(?:discord\\s+)?nitro\\b',
  '(?i)\\b(?:claim|redeem|collect)\\s+(?:your\\s+)?(?:free\\s+)?(?:prize|reward|nitro|airdrop)\\b',
  '(?i)\\b(?:double|triple)\\s+your\\s+(?:crypto|bitcoin|btc|ethereum|eth)\\b',
  '(?i)\\b(?:seed phrase|wallet connect)\\b',
  '(?i)\\bverify\\s+your\\s+(?:discord|steam)\\s+account\\b',
];

function keywordRule(name, enabled, triggerMetadata, logChannelId) {
  if (!enabled) return null;
  const actions = [{ type: ACTION_BLOCK_MESSAGE }];
  if (logChannelId) actions.push({ type: ACTION_SEND_ALERT, metadata: { channel: logChannelId } });
  return {
    name: MANAGED_RULE_PREFIX + name,
    eventType: EVENT_MESSAGE_SEND,
    triggerType: TRIGGER_KEYWORD,
    triggerMetadata,
    actions,
    enabled: true,
  };
}

function getDesiredRules(settings = {}) {
  const enabled = settings.enabled === true;
  const logChannelId = settings.logChannelId || '';
  const words = (settings.badWords || [])
    .map(word => String(word).trim().toLowerCase())
    .filter(word => word && word.length <= 58)
    .slice(0, 100)
    .map(word => `*${word}*`);

  const rules = [
    keywordRule('Anti Link', enabled && settings.antiLink, {
      regexPatterns: ['(?i)https?://\\S+'],
      allowList: ['discord.gg', 'youtube.com', 'youtu.be', 'github.com'],
    }, logChannelId),
    keywordRule('Anti Invite', enabled && settings.antiInvite, { regexPatterns: ['(?i)(?:discord\\.gg/|discordapp\\.com/invite/)\\S*'] }, logChannelId),
    keywordRule('Scam Filter', enabled && settings.antiScam, { regexPatterns: scamPatterns }, logChannelId),
    keywordRule('Nudity Text Filter', enabled && settings.antiNudity, { regexPatterns: ['(?i)\\b(?:nudes?|naked\\s+(?:pics?|photos?|pictures?)|explicit\\s+(?:pics?|photos?|images?)|pornographic\\s+(?:images?|photos?))\\b'] }, logChannelId),
    words.length ? keywordRule('Blocked Words', enabled, { keywordFilter: words }, logChannelId) : null,
  ].filter(Boolean);

  if (enabled && settings.antiSpam) {
    const actions = [{ type: ACTION_BLOCK_MESSAGE }];
    if (logChannelId) actions.push({ type: ACTION_SEND_ALERT, metadata: { channel: logChannelId } });
    rules.push({
      name: MANAGED_RULE_PREFIX + 'Anti Spam',
      eventType: EVENT_MESSAGE_SEND,
      triggerType: TRIGGER_SPAM,
      actions,
      enabled: true,
    });
  }

  if (enabled && settings.maxMentions > 0 && settings.maxMentions < 50) {
    const actions = [{ type: ACTION_BLOCK_MESSAGE }];
    if (logChannelId) actions.push({ type: ACTION_SEND_ALERT, metadata: { channel: logChannelId } });
    rules.push({
      name: MANAGED_RULE_PREFIX + 'Mention Limit',
      eventType: EVENT_MESSAGE_SEND,
      triggerType: TRIGGER_MENTION_SPAM,
      triggerMetadata: { mentionTotalLimit: settings.maxMentions },
      actions,
      enabled: true,
    });
  }

  return rules;
}

async function syncDiscordAutoMod(guild, settings) {
  const existingRules = await guild.autoModerationRules.fetch();
  const managedRules = existingRules.filter(rule => rule.name.startsWith(MANAGED_RULE_PREFIX));
  const logChannel = settings.logChannelId && guild.channels.cache.get(settings.logChannelId);
  const desiredRules = getDesiredRules({
    ...settings,
    logChannelId: logChannel?.isTextBased() ? logChannel.id : '',
  });
  const desiredByName = new Map(desiredRules.map(rule => [rule.name, rule]));

  for (const existing of managedRules.values()) {
    const desired = desiredByName.get(existing.name);
    if (!desired) {
      if (existing.enabled) await existing.edit({ enabled: false }, 'SYS-F1ex AutoMod disabled or removed from configuration');
      continue;
    }

    desiredByName.delete(existing.name);
    if (existing.triggerType !== desired.triggerType) {
      await existing.delete('SYS-F1ex AutoMod rule type changed');
      await guild.autoModerationRules.create(desired);
    } else {
      const { triggerType, ...editOptions } = desired;
      await existing.edit({ ...editOptions, reason: 'SYS-F1ex AutoMod configuration updated' });
    }
  }

  for (const desired of desiredByName.values()) {
    await guild.autoModerationRules.create(desired);
  }
}

module.exports = { syncDiscordAutoMod };
