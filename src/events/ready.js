const { checkGiveaways } = require('../utils/giveawayManager');
const { registerSlashCommands } = require('../utils/slashCommandHandler');
const tempVoice = require('../utils/tempVoiceManager');
const voiceXp = require('../utils/voiceXp');
const { refreshGuildInvites } = require('../utils/inviteTracker');
const { getGuildConfig } = require('../database/utils/GuildConfig');
const { syncDiscordAutoMod } = require('../utils/discordAutoMod');

module.exports = {
  name: 'ready',
  once: true,
  async execute(client) {
    console.log(`Logged in as ${client.user.tag}`);
    client.user.setActivity('Use / commands | SYS-F1ex', { type: 3 });
    setInterval(() => checkGiveaways(client), 30000);
    voiceXp.start(client);
    for (const guild of client.guilds.cache.values()) {
      try {
        const config = await getGuildConfig(guild.id);
        await syncDiscordAutoMod(guild, config.moderation.automod);
      } catch (error) {
        console.warn(`Could not sync AutoMod rules for ${guild.name}: ${error.message}`);
      }
      try {
        await refreshGuildInvites(guild);
      } catch (error) {
        console.warn(`Could not cache invites for ${guild.name}: ${error.message}`);
      }
    }
    try {
      await tempVoice.restoreActiveChannels(client);
    } catch (error) {
      console.error('Temporary voice recovery failed:', error);
    }
    await registerSlashCommands(client);
  },
};
