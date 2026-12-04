const { EmbedBuilder } = require('discord.js');
const { errorEmbed } = require('../utils/embeds');
const { getGuildConfig } = require('../database/utils/GuildConfig');
const reactionRoles = require('../utils/reactionRoles');
const selfRole = require('../utils/selfRole');
const tempVoice = require('../handlers/tempVoice');

module.exports = {
  name: 'interactionCreate',
  once: false,
  async execute(interaction, client) {

    if (interaction.customId && interaction.customId.startsWith('sr_')) {
      return selfRole.handleInteraction(interaction);
    }

    if (interaction.customId && interaction.customId.startsWith('rr_')) {
      return reactionRoles.handleInteraction(interaction);
    }

    if ((interaction.isButton() || interaction.isModalSubmit() || interaction.isUserSelectMenu() || interaction.isRoleSelectMenu()) && interaction.customId && interaction.customId.startsWith('tv_')) {
      try {
        return await tempVoice.handleInteraction(interaction);
      } catch (error) {
        console.error('Temp voice panel error:', error);
        const reply = { content: 'Something went wrong.', ephemeral: true };
        if (interaction.replied || interaction.deferred) { await interaction.followUp(reply).catch(() => {}); } else { await interaction.reply(reply).catch(() => {}); }
      }
    }

    if (interaction.isChatInputCommand()) {
      const command = client.slashCommands?.get(interaction.commandName);
      if (!command) return;
      try {
        await command.slashExecute(interaction, client);
      } catch (error) {
        console.error('Slash command error [' + interaction.commandName + ']:', error);
        var reply = interaction.commandName === 'automod'
          ? { embeds: [errorEmbed('AutoMod Sync Failed', 'The settings could not be applied to Discord AutoMod. Give the bot Manage Server permission, then try again.')], ephemeral: true }
          : { embeds: [errorEmbed('Error', 'An error occurred while executing this command.')], ephemeral: true };
        if (interaction.replied || interaction.deferred) { await interaction.followUp(reply); } else { await interaction.reply(reply); }
      }
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId.startsWith('verify_')) { return handleVerify(interaction); }
      if (interaction.customId === 'ticket_create') { return handleTicketCreate(interaction, client); }
      if (interaction.customId === 'ticket_close') { return handleTicketClose(interaction, client); }
      if (interaction.customId === 'ticket_claim') { return handleTicketClaim(interaction, client); }
      if (interaction.customId.startsWith('app_accept_') || interaction.customId.startsWith('app_deny_')) { return handleApplicationReview(interaction, client); }
      if (interaction.customId.startsWith('giveaway_')) { return handleGiveaway(interaction); }
      if (interaction.customId.startsWith('mod_confirm_') || interaction.customId.startsWith('mod_cancel_')) { return; }
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'rr_select_remove') {
      return reactionRoles.handleInteraction(interaction);
    }

    if (interaction.isChannelSelectMenu() && interaction.customId === 'rr_channel_select') {
      return reactionRoles.handleInteraction(interaction);
    }

    if (interaction.isModalSubmit() && interaction.customId === 'rr_modal_add') {
      return reactionRoles.handleInteraction(interaction);
    }
  },
};

async function handleVerify(interaction) {
  var userId = interaction.customId.replace('verify_', '');
  if (interaction.user.id !== userId) {
    return interaction.reply({ content: 'This verification is not for you.', ephemeral: true });
  }
  var config = await getGuildConfig(interaction.guild.id);
  if (!config.verification.enabled || !config.verification.roleId) {
    return interaction.reply({ content: 'Verification is not configured.', ephemeral: true });
  }
  var role = interaction.guild.roles.cache.get(config.verification.roleId);
  if (!role) return interaction.reply({ content: 'Verified role not found.', ephemeral: true });
  try {
    await interaction.member.roles.add(role);
    await interaction.reply({ content: 'You have been verified! Welcome to the server.', ephemeral: true });
    try { await interaction.message.delete(); } catch (e) {}
  } catch (err) {
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: 'Failed to verify. Contact a mod.', ephemeral: true });
    }
  }
}

async function handleTicketCreate(interaction, client) {
  var config = await getGuildConfig(interaction.guild.id);
  if (!config.tickets.enabled) return;
  var Ticket = require('../database/models/Ticket');
  var existing = await Ticket.findOne({ guildId: interaction.guild.id, creatorId: interaction.user.id, status: 'open' });
  if (existing) return interaction.reply({ content: 'You already have an open ticket: <#' + existing.channelId + '>', ephemeral: true });
  var ticketChannel = await interaction.guild.channels.create({
    name: 'ticket-' + interaction.user.username, type: 0,
    permissionOverwrites: [
      { id: interaction.guild.id, deny: ['ViewChannel'] },
      { id: interaction.user.id, allow: ['ViewChannel', 'SendMessages', 'AttachFiles'] },
      { id: config.tickets.supportRoleId || interaction.guild.roles.everyone.id, allow: ['ViewChannel', 'SendMessages'] },
    ],
  });
  await Ticket.create({ guildId: interaction.guild.id, channelId: ticketChannel.id, creatorId: interaction.user.id });
  var embed = new EmbedBuilder().setColor(config.embedColor).setTitle('🎫 Support Ticket').setDescription('Welcome ' + interaction.user + '! Describe your issue and a staff member will assist you.').setTimestamp().setFooter({ text: 'SYS-F1ex' });
  var { ActionRowBuilder: AR, ButtonBuilder: BB, ButtonStyle: BS } = require('discord.js');
  var row = new AR().addComponents(new BB().setCustomId('ticket_close').setLabel('Close Ticket').setStyle(BS.Danger).setEmoji('🔒'), new BB().setCustomId('ticket_claim').setLabel('Claim').setStyle(BS.Primary).setEmoji('🙋'));
  await ticketChannel.send({ content: '<@' + interaction.user.id + '> <@&' + (config.tickets.supportRoleId || '') + '>', embeds: [embed], components: [row] });
  await interaction.reply({ content: 'Ticket created: ' + ticketChannel, ephemeral: true });
}

async function handleTicketClose(interaction, client) {
  var Ticket = require('../database/models/Ticket');
  var ticket = await Ticket.findOne({ channelId: interaction.channel.id, status: 'open' });
  if (!ticket) return interaction.reply({ content: 'This is not an open ticket.', ephemeral: true });
  var messages = await interaction.channel.messages.fetch({ limit: 100 });
  var transcript = messages.reverse().map(function(m) { return '[' + new Date(m.createdTimestamp).toLocaleString() + '] ' + m.author.tag + ': ' + (m.content || '(content unavailable without Message Content Intent)'); }).join('\n');
  ticket.status = 'closed'; ticket.closedBy = interaction.user.id; ticket.closedAt = new Date(); ticket.transcript = transcript;
  await ticket.save();
  var config = await getGuildConfig(interaction.guild.id);
  if (config.tickets.transcriptChannelId) {
    var ch = interaction.guild.channels.cache.get(config.tickets.transcriptChannelId);
    if (ch) { var tEmbed = new EmbedBuilder().setColor('#ED4245').setTitle('🎫 Ticket Transcript').setDescription('Ticket by <@' + ticket.creatorId + '> — Closed by <@' + interaction.user.id + '>').addFields({ name: 'Transcript', value: transcript.substring(0, 4000) || 'Empty' }).setTimestamp(); ch.send({ embeds: [tEmbed] }); }
  }
  await interaction.reply({ embeds: [new EmbedBuilder().setColor('#ED4245').setDescription('🔒 Ticket closed. Deleting in 5s.').setTimestamp()] });
  setTimeout(function() { interaction.channel.delete().catch(function() {}); }, 5000);
}

async function handleTicketClaim(interaction, client) {
  var Ticket = require('../database/models/Ticket');
  var ticket = await Ticket.findOne({ channelId: interaction.channel.id, status: 'open' });
  if (!ticket) return interaction.reply({ content: 'Ticket not found.', ephemeral: true });
  var guildConfig = await getGuildConfig(interaction.guild.id);
  var supportRoleId = guildConfig.tickets?.supportRoleId;
  var isAdmin = interaction.memberPermissions?.has('ManageGuild');
  var isSupport = supportRoleId && interaction.member?.roles?.cache?.has(supportRoleId);
  if (!isSupport && !isAdmin) {
    return interaction.reply({
      content: supportRoleId ? 'Only the configured support team can claim tickets.' : 'The ticket support role is not configured. Ask an administrator to set it up.',
      ephemeral: true,
    });
  }
  ticket.claimedBy = interaction.user.id; await ticket.save();
  await interaction.reply({ embeds: [new EmbedBuilder().setColor('#57F287').setDescription('🙋 Ticket claimed by ' + interaction.user.username).setTimestamp()] });
}

async function handleApplicationReview(interaction, client) {
  var Application = require('../database/models/Application');
  var action = interaction.customId.startsWith('app_accept_') ? 'accepted' : 'denied';
  var appId = interaction.customId.split('_')[2];
  var app = await Application.findById(appId);
  if (!app) return interaction.reply({ content: 'Application not found.', ephemeral: true });
  app.status = action; await app.save();
  var member = interaction.guild.members.cache.get(app.userId);
  if (member) { var dmEmbed = new EmbedBuilder().setColor(action === 'accepted' ? '#57F287' : '#ED4245').setTitle('Application ' + (action === 'accepted' ? 'Accepted' : 'Denied')).setDescription('Your application for **' + interaction.guild.name + '** has been **' + action + '**.').setTimestamp(); member.send({ embeds: [dmEmbed] }).catch(function() {}); }
  await interaction.update({ embeds: [new EmbedBuilder().setColor(action === 'accepted' ? '#57F287' : '#ED4245').setDescription('Application **' + action + '** by ' + interaction.user).setTimestamp()], components: [] });
}

async function handleGiveaway(interaction) {
  var giveawayId = interaction.customId.replace('giveaway_', '');
  var Giveaway = require('../database/models/Giveaway');
  var giveaway = await Giveaway.findOne({ messageId: giveawayId, ended: false });
  if (!giveaway) return interaction.reply({ content: 'This giveaway has ended.', ephemeral: true });
  if (giveaway.entries.includes(interaction.user.id)) { giveaway.entries = giveaway.entries.filter(function(id) { return id !== interaction.user.id; }); await giveaway.save(); return interaction.reply({ content: 'You left the giveaway.', ephemeral: true }); }
  else { giveaway.entries.push(interaction.user.id); await giveaway.save(); return interaction.reply({ content: 'You entered the giveaway! Good luck!', ephemeral: true }); }
}
