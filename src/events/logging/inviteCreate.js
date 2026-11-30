const { EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../../database/utils/GuildConfig');
const { rememberInvite } = require('../../utils/inviteTracker');
const Log = require('../../database/models/Log');

module.exports = {
  name: 'inviteCreate',
  once: false,
  async execute(invite) {
    rememberInvite(invite);
    const guild = invite.guild;
    if (!guild) return;
    const config = await getGuildConfig(guild.id);
    const channelId = config.logging.inviteLogChannelId;
    if (!channelId) return;

    const channel = guild.channels.cache.get(channelId);
    if (channel) {
      const embed = new EmbedBuilder()
        .setColor('#57F287')
        .setTitle('Invite Created')
        .setDescription(`Invite **${invite.code}** created${invite.channel ? ` for ${invite.channel}` : ''}.`)
        .addFields(
          { name: 'Created by', value: invite.inviter ? `${invite.inviter.tag} (${invite.inviter.id})` : 'Unknown', inline: true },
          { name: 'Maximum uses', value: invite.maxUses ? `${invite.maxUses}` : 'Unlimited', inline: true }
        )
        .setTimestamp();
      await channel.send({ embeds: [embed] });
    }
    await Log.addLog(guild.id, 'invite', 'create', invite.inviter?.id || '', '', `Invite ${invite.code} created` , invite.channelId || '');
  },
};
