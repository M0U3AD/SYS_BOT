function parseLegacyCommand(message, prefix) {
  const content = String(message.content || '').trim();
  if (content.startsWith(prefix)) return content.slice(prefix.length).trim();

  const botId = message.client?.user?.id;
  if (!botId) return null;
  const mention = new RegExp(`^<@!?${botId}>\\s*`);
  const match = content.match(mention);
  return match ? content.slice(match[0].length).trim() : null;
}

module.exports = { parseLegacyCommand };
