const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../../database/utils/GuildConfig');
const { forgetInvite } = require('../../utils/inviteTracker');
const Log = require('../../database/models/Log');

module.exports = {
  name: 'inviteDelete',
  once: false,
  async execute(invite) {
    forgetInvite(invite);
    const guild = invite.guild;
    if (!guild) return;
    const config = await getGuildConfig(guild.id);
    const channelId = config.logging.inviteLogChannelId;
    if (!channelId) return;

    const channel = guild.channels.cache.get(channelId);
    if (channel) {
      const embed = new EmbedBuilder()
        .setColor('#ED4245')
        .setTitle('Invite Deleted')
        .setDescription(`Invite **${invite.code}** was deleted${invite.channel ? ` from ${invite.channel}` : ''}.`)
        .setTimestamp();
      await channel.send({ embeds: [embed] });
    }
    await Log.addLog(guild.id, 'invite', 'delete', '', '', `Invite ${invite.code} deleted`, invite.channelId || '');
  },
};
