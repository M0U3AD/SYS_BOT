const { getGuildConfig } = require('../../database/utils/GuildConfig');
const welcomeMessage = require('../../utils/welcomeMessage');
const { EmbedBuilder } = require('discord.js');
const Log = require('../../database/models/Log');
const { findUsedInvite } = require('../../utils/inviteTracker');

module.exports = {
  name: 'guildMemberAdd',
  once: false,
  async execute(member, client) {
    const config = await getGuildConfig(member.guild.id);

    if (config.logging.inviteLogChannelId) {
      try {
        const invite = await findUsedInvite(member.guild);
        if (invite) {
          const logChannel = member.guild.channels.cache.get(config.logging.inviteLogChannelId);
          if (logChannel) {
            const inviter = invite.inviter ? `${invite.inviter.tag} (${invite.inviter.id})` : 'Unknown';
            const embed = new EmbedBuilder()
              .setColor('#5865F2')
              .setTitle('Member Joined via Invite')
              .setDescription(`**${member.user.tag}** joined using invite **${invite.code}**.`)
              .addFields(
                { name: 'Inviter', value: inviter, inline: true },
                { name: 'Uses', value: `${invite.uses || 0}`, inline: true }
              )
              .setTimestamp();
            await logChannel.send({ embeds: [embed] });
          }
          await Log.addLog(member.guild.id, 'invite', 'use', invite.inviter?.id || '', member.id, `Invite ${invite.code} used; inviter ${invite.inviter?.tag || 'unknown'}`);
        }
      } catch (error) {
        console.warn(`Could not identify invite used in ${member.guild.name}: ${error.message}`);
      }
    }

    // Auto Roles
    if (config.autoRoles && config.autoRoles.length > 0) {
      for (const roleId of config.autoRoles) {
        const role = member.guild.roles.cache.get(roleId);
        if (role) {
          try { await member.roles.add(role); } catch {}
        }
      }
    }

    // Welcome Message
    if (config.welcome.enabled && config.welcome.channelId) {
      const ch = member.guild.channels.cache.get(config.welcome.channelId);
      if (ch) {
        const msg = config.welcome.message
          .replace(/{user}/g, `<@${member.id}>`)
          .replace(/{server}/g, member.guild.name)
          .replace(/{membercount}/g, member.guild.memberCount);

        ch.send(welcomeMessage(member, msg, config.welcome.embedColor || config.embedColor, config.welcome.imageUrl));
      }
    }

    // Welcome DM
    if (config.welcome.dmMessage) {
      try {
        const dmMsg = config.welcome.dmMessage
          .replace(/{user}/g, member.user.tag)
          .replace(/{server}/g, member.guild.name);
        await member.send(dmMsg);
      } catch {}
    }

    // Verification
    if (config.verification.enabled && config.verification.channelId && config.verification.roleId) {
      const ch = member.guild.channels.cache.get(config.verification.channelId);
      if (ch) {
        const embed = new EmbedBuilder()
          .setColor(config.embedColor)
          .setTitle('Verification Required')
          .setDescription('Click the button below to verify and gain access to the server.')
          .setTimestamp();

        const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`verify_${member.id}`)
            .setLabel('Verify')
            .setStyle(ButtonStyle.Success)
            .setEmoji('✅')
        );

        ch.send({ content: `<@${member.id}>`, embeds: [embed], components: [row] });
      }
    }
  },
};
