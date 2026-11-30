const inviteUses = new Map();

async function refreshGuildInvites(guild) {
  const invites = await guild.invites.fetch();
  const uses = new Map(invites.map(invite => [invite.code, invite.uses || 0]));
  inviteUses.set(guild.id, uses);
  return invites;
}

async function findUsedInvite(guild) {
  const previous = inviteUses.get(guild.id);
  const invites = await refreshGuildInvites(guild);
  if (!previous) return null;
  return invites.find(invite => (invite.uses || 0) > (previous.get(invite.code) || 0)) || null;
}

function rememberInvite(invite) {
  if (!invite.guild) return;
  const uses = inviteUses.get(invite.guild.id) || new Map();
  uses.set(invite.code, invite.uses || 0);
  inviteUses.set(invite.guild.id, uses);
}

function forgetInvite(invite) {
  if (!invite.guild) return;
  inviteUses.get(invite.guild.id)?.delete(invite.code);
}

module.exports = { refreshGuildInvites, findUsedInvite, rememberInvite, forgetInvite };
