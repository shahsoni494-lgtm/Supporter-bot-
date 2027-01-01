import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags,
} from 'discord.js';
import {
  getAppRoles,
  getGuildConfig,
  createSubmission,
  setSubmissionLogMessage,
  getSubmissionById,
  updateSubmissionStatus,
  getUserSubmissionHistory,
} from '../utils/appDb.js';

const activeApps = new Map();
const channelCounters = new Map();

function getNextChannelNumber(guild) {
  let maxNum = channelCounters.get(guild.id) || 0;
  guild.channels.cache.forEach((ch) => {
    const match = ch.name.match(/^apply-channel-(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  });
  const next = maxNum + 1;
  channelCounters.set(guild.id, next);
  return next;
}

function formatRelativeDuration(ms) {
  if (!ms || ms < 0) return 'just now';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  return `${months} month${months === 1 ? '' : 's'} ago`;
}

function buildSubmissionEmbed(sub, memberJoinedAt = null) {
  const statusColor =
    sub.status === 'accepted' ? 0x57f287 : sub.status === 'declined' ? 0xed4245 : 0xf4a261;
  const statusTitle =
    sub.status === 'accepted'
      ? 'Application Accepted'
      : sub.status === 'declined'
        ? 'Application Declined'
        : 'Application Submitted';

  const questions = Array.isArray(sub.questions) ? sub.questions : [];
  const answers = Array.isArray(sub.answers) ? sub.answers : [];

  const qaBlock = questions
    .map((q, i) => `**${i + 1}. ${q}**\n${answers[i] || 'No answer'}`)
    .join('\n\n')
    .slice(0, 3200);

  const joinedTs = memberJoinedAt || sub.joined_at;
  const joinedText = joinedTs ? formatRelativeDuration(Date.now() - Number(joinedTs)) : 'Unknown';
  const submittedTs = Math.floor(new Date(sub.created_at).getTime() / 1000);

  const statsBlock = [
    '**Submission stats**',
    `UserId:\n\`${sub.applicant_id}\``,
    `Username: \`${sub.applicant_tag}\``,
    `User: <@${sub.applicant_id}>`,
    `Duration: \`${sub.duration_sec || 0}s\``,
    `Joined guild \`${joinedText}\``,
    `Submitted: <t:${submittedTs}:R>`,
    sub.status !== 'pending' ? `Status: **${sub.status.toUpperCase()}** (<@${sub.reviewed_by}>)` : null,
    sub.reason ? `Reason: *${sub.reason}*` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const embed = new EmbedBuilder()
    .setColor(statusColor)
    .setAuthor({ name: `${sub.applicant_tag}'s '${sub.role_name}' ${statusTitle}` })
    .setDescription(`${qaBlock}\n\n${statsBlock}`)
    .setFooter({ text: `Submission id: ${sub.id}` })
    .setTimestamp(new Date(sub.created_at));

  if (sub.applicant_avatar) {
    embed.setThumbnail(sub.applicant_avatar);
  }

  return embed;
}

function buildReviewRows(submissionId, applicantId, disabled = false) {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`app_review_accept:${submissionId}`)
      .setLabel('Accept')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`app_review_deny:${submissionId}`)
      .setLabel('Deny')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`app_review_accept_reason:${submissionId}`)
      .setLabel('Accept with reason')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`app_review_deny_reason:${submissionId}`)
      .setLabel('Deny with reason')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled)
  );

  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`app_review_history:${applicantId}`)
      .setLabel('History')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`app_review_ticket:${applicantId}`)
      .setLabel('Open ticket with user')
      .setStyle(ButtonStyle.Secondary)
  );

  return [row1, row2, row3];
}

async function applyReviewDecision(interaction, submissionId, decision, reason = null) {
  const sub = await getSubmissionById(submissionId);
  if (!sub) {
    return interaction.editReply({ content: 'Submission not found.' }).catch(() => {});
  }

  const updated = await updateSubmissionStatus(sub.id, decision, interaction.user.id, reason);
  const member = await interaction.guild.members.fetch(sub.applicant_id).catch(() => null);

  let roleAssignedNote = '';
  if (decision === 'accepted' && member) {
    const roles = await getAppRoles(interaction.guild.id);
    const roleData = roles.find((r) => String(r.id) === String(sub.role_id));
    const targetRole = roleData?.reward_role_id
      ? interaction.guild.roles.cache.get(roleData.reward_role_id)
      : interaction.guild.roles.cache.find((r) => r.name.toLowerCase() === sub.role_name.toLowerCase());

    if (targetRole) {
      try {
        await member.roles.add(targetRole, `Application ${sub.id} accepted by ${interaction.user.tag}`);
        roleAssignedNote = `\nRole assigned: ${targetRole}`;
      } catch {
        roleAssignedNote = `\n(Could not assign **${targetRole.name}** — make sure the bot's role is above it.)`;
      }
    }
  }

  const updatedEmbed = buildSubmissionEmbed(updated, member?.joinedTimestamp || null);
  await interaction.message
    .edit({
      embeds: [updatedEmbed],
      components: buildReviewRows(sub.id, sub.applicant_id, true),
    })
    .catch(() => {});

  if (member) {
    const dmMsg =
      decision === 'accepted'
        ? `Your **${sub.role_name}** application in **${interaction.guild.name}** was **accepted**!${reason ? `\nReason: ${reason}` : ''}`
        : `Your **${sub.role_name}** application in **${interaction.guild.name}** was **declined**.${reason ? `\nReason: ${reason}` : ''}`;
    await member.send(dmMsg).catch(() => {});
  }

  const label = decision === 'accepted' ? 'accepted' : 'declined';
  if (interaction.deferred || interaction.replied) {
    return interaction
      .editReply({ content: `Application \`${sub.id}\` marked as **${label}**.${roleAssignedNote}` })
      .catch(() => {});
  }
  return interaction
    .reply({
      content: `Application \`${sub.id}\` marked as **${label}**.${roleAssignedNote}`,
      flags: MessageFlags.Ephemeral,
    })
    .catch(() => {});
}

// No `name`: interactionCreate.js calls this, so the event loader must not register it too.
export default {
  async execute(interaction) {
    if (interaction.isModalSubmit() && interaction.customId.startsWith('app_review_modal:')) {
      const [, decision, submissionId] = interaction.customId.split(':');
      const reason = interaction.fields.getTextInputValue('review_reason')?.trim() || null;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
      return applyReviewDecision(interaction, submissionId, decision, reason);
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'apply_role_select') {
      const roleId = interaction.values[0];
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`apply_mode_dm:${roleId}`)
          .setLabel('Apply in DM')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('📩'),
        new ButtonBuilder()
          .setCustomId(`apply_mode_channel:${roleId}`)
          .setLabel('Private Channel')
          .setStyle(ButtonStyle.Success)
          .setEmoji('🔒'),
        new ButtonBuilder()
          .setCustomId(`apply_cancel:${roleId}`)
          .setLabel('Cancel')
          .setStyle(ButtonStyle.Danger)
          .setEmoji('✖️')
      );

      return interaction
        .reply({
          content:
            'Where would you like to complete your application?\n*(You can cancel anytime by clicking Cancel or typing `cancel`.)*',
          components: [row],
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }

    if (!interaction.isButton()) return;

    if (interaction.customId.startsWith('app_review_')) {
      const [action, targetId] = interaction.customId.split(':');

      if (action === 'app_review_accept') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        return applyReviewDecision(interaction, targetId, 'accepted', null);
      }

      if (action === 'app_review_deny') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        return applyReviewDecision(interaction, targetId, 'declined', null);
      }

      if (action === 'app_review_accept_reason' || action === 'app_review_deny_reason') {
        const decision = action === 'app_review_accept_reason' ? 'accepted' : 'declined';
        const modal = new ModalBuilder()
          .setCustomId(`app_review_modal:${decision}:${targetId}`)
          .setTitle(decision === 'accepted' ? 'Accept with Reason' : 'Deny with Reason');

        const input = new TextInputBuilder()
          .setCustomId('review_reason')
          .setLabel('Reason for the applicant')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setMaxLength(500);

        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return interaction.showModal(modal).catch(() => {});
      }

      if (action === 'app_review_history') {
        const history = await getUserSubmissionHistory(interaction.guild.id, targetId, 10);
        if (!history.length) {
          return interaction
            .reply({ content: 'No previous applications found for this user.', flags: MessageFlags.Ephemeral })
            .catch(() => {});
        }
        const lines = history.map((h, i) => {
          const ts = Math.floor(new Date(h.created_at).getTime() / 1000);
          return `**${i + 1}.** ${h.role_name} — **${h.status.toUpperCase()}** (<t:${ts}:R>) \`${h.id}\``;
        });
        return interaction
          .reply({
            embeds: [
              new EmbedBuilder()
                .setColor(0x5865f2)
                .setTitle('Application History')
                .setDescription(lines.join('\n')),
            ],
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
      }

      if (action === 'app_review_ticket') {
        const config = await getGuildConfig(interaction.guild.id);
        const num = getNextChannelNumber(interaction.guild);
        const overwrites = [
          { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: targetId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
            ],
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
            ],
          },
          {
            id: interaction.client.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ManageChannels,
            ],
          },
        ];
        if (config?.staff_role_id) {
          overwrites.push({
            id: config.staff_role_id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
            ],
          });
        }
        const ticketChannel = await interaction.guild.channels.create({
          name: `apply-ticket-${num}`,
          type: ChannelType.GuildText,
          permissionOverwrites: overwrites,
        });
        await ticketChannel.send(
          `<@${targetId}> <@${interaction.user.id}> Staff opened a follow-up ticket regarding your application.`
        );
        return interaction
          .reply({ content: `Opened ticket: ${ticketChannel}`, flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
    }

    if (!interaction.customId.startsWith('apply_')) return;

    const [action, roleId] = interaction.customId.split(':');
    const userId = interaction.user.id;
    const guild = interaction.guild;

    if (action === 'apply_cancel') {
      const session = activeApps.get(userId);
      activeApps.delete(userId);

      if (session?.mode === 'channel' && session.channelId) {
        const ch = guild?.channels.cache.get(session.channelId);
        await interaction
          .reply({
            content: 'Application cancelled. Deleting this channel in 5 seconds...',
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
        if (ch) setTimeout(() => ch.delete().catch(() => {}), 5000);
        return;
      }

      return interaction
        .update({ content: 'Application cancelled.', components: [] })
        .catch(() =>
          interaction.reply({ content: 'Application cancelled.', flags: MessageFlags.Ephemeral }).catch(() => {})
        );
    }

    if (activeApps.has(userId)) {
      return interaction
        .reply({
          content: 'You already have an active application! Type `cancel` or use the Cancel button first.',
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }

    await interaction.deferUpdate().catch(() => {});
    const roles = await getAppRoles(guild.id);
    const roleData = roles.find((r) => String(r.id) === String(roleId));

    if (!roleData || !roleData.questions?.length) {
      return interaction
        .editReply({
          content: 'That application role or its questions could not be found.',
          components: [],
        })
        .catch(() => {});
    }

    const config = await getGuildConfig(guild.id);
    const member = await guild.members.fetch(userId).catch(() => null);
    const cancelRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`apply_cancel:${roleId}`)
        .setLabel('Cancel Application')
        .setStyle(ButtonStyle.Danger)
    );

    if (action === 'apply_mode_dm') {
      try {
        const dm = await interaction.user.createDM();
        const session = {
          guildId: guild.id,
          roleId,
          roleName: roleData.role_name,
          questions: roleData.questions,
          logChannelId: config?.log_channel_id || null,
          mode: 'dm',
          channelId: dm.id,
          startedAt: Date.now(),
          joinedAt: member?.joinedTimestamp || null,
          step: 0,
          answers: [],
        };
        activeApps.set(userId, session);

        await dm.send({
          content: `<@${userId}>`,
          embeds: [
            new EmbedBuilder()
              .setColor(0x5865f2)
              .setTitle(`📝 ${roleData.role_name} Application`)
              .setDescription(`Question **1/${roleData.questions.length}**:\n${roleData.questions[0]}`),
          ],
          components: [cancelRow],
        });

        await interaction
          .editReply({ content: 'Check your **DMs** to start your application!', components: [] })
          .catch(() => {});
        listenForAnswers(interaction, dm, session);
      } catch {
        activeApps.delete(userId);
        return interaction
          .editReply({
            content: "I couldn't DM you (your DMs might be closed). Pick **Private Channel** instead!",
            components: [],
          })
          .catch(() => {});
      }
      return;
    }

    if (action === 'apply_mode_channel') {
      const num = getNextChannelNumber(guild);
      const overwrites = [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: userId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        },
        {
          id: interaction.client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ManageChannels,
          ],
        },
      ];
      if (config?.staff_role_id) {
        overwrites.push({
          id: config.staff_role_id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
          ],
        });
      }

      const appChannel = await guild.channels.create({
        name: `apply-channel-${num}`,
        type: ChannelType.GuildText,
        permissionOverwrites: overwrites,
      });

      const session = {
        guildId: guild.id,
        roleId,
        roleName: roleData.role_name,
        questions: roleData.questions,
        logChannelId: config?.log_channel_id || null,
        mode: 'channel',
        channelId: appChannel.id,
        startedAt: Date.now(),
        joinedAt: member?.joinedTimestamp || null,
        step: 0,
        answers: [],
      };
      activeApps.set(userId, session);

      await appChannel.send({
        content: `<@${userId}>`,
        embeds: [
          new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle(`📝 ${roleData.role_name} Application`)
            .setDescription(`Question **1/${roleData.questions.length}**:\n${roleData.questions[0]}`),
        ],
        components: [cancelRow],
      });

      await interaction
        .editReply({
          content: `Your private application channel is ready: ${appChannel}`,
          components: [],
        })
        .catch(() => {});

      listenForAnswers(interaction, appChannel, session);
    }
  },
};

function listenForAnswers(interaction, targetChannel, session) {
  const userId = interaction.user.id;
  const collector = targetChannel.createMessageCollector({
    filter: (m) => m.author.id === userId,
    time: 1000 * 60 * 30,
  });

  collector.on('collect', async (msg) => {
    const active = activeApps.get(userId);
    if (!active) return collector.stop('cancelled');

    if (msg.content.trim().toLowerCase() === 'cancel') {
      activeApps.delete(userId);
      collector.stop('cancelled');
      await targetChannel.send('Application cancelled.');
      if (session.mode === 'channel') {
        setTimeout(() => targetChannel.delete().catch(() => {}), 5000);
      }
      return;
    }

    active.answers.push(msg.content.trim());
    active.step += 1;

    if (active.step < active.questions.length) {
      await targetChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0x5865f2)
            .setDescription(`Question **${active.step + 1}/${active.questions.length}**:\n${active.questions[active.step]}`),
        ],
      });
      return;
    }

    collector.stop('completed');
    activeApps.delete(userId);

    const durationSec = Math.max(1, Math.round((Date.now() - (active.startedAt || Date.now())) / 1000));
    const sub = await createSubmission({
      guildId: active.guildId,
      roleId: active.roleId,
      roleName: active.roleName,
      applicantId: interaction.user.id,
      applicantTag: interaction.user.username,
      applicantAvatar: interaction.user.displayAvatarURL(),
      mode: active.mode,
      channelId: active.channelId,
      questions: active.questions,
      answers: active.answers,
      durationSec,
      joinedAt: active.joinedAt,
    });

    if (active.logChannelId && interaction.guild) {
      const logChannel = interaction.guild.channels.cache.get(active.logChannelId);
      if (logChannel) {
        const sent = await logChannel.send({
          embeds: [buildSubmissionEmbed(sub, active.joinedAt)],
          components: buildReviewRows(sub.id, interaction.user.id, false),
        });
        await setSubmissionLogMessage(sub.id, sent.id);
      }
    }

    await targetChannel.send('Your application has been submitted! Thank you.');
    if (session.mode === 'channel') {
      setTimeout(() => targetChannel.delete().catch(() => {}), 5000);
    }
  });

  collector.on('end', (_, reason) => {
    if (reason === 'time' && activeApps.has(userId)) {
      activeApps.delete(userId);
      targetChannel.send('Application timed out due to inactivity.').catch(() => {});
      if (session.mode === 'channel') {
        setTimeout(() => targetChannel.delete().catch(() => {}), 5000);
      }
    }
  });
}

export async function handleApplicationMessage() {
  // Handled by per-application message collectors inside applicationSystem.js
}
