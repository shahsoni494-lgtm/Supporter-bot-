import {
  Events,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
} from 'discord.js';
import { getAppRoles, getGuildConfig } from '../utils/appDb.js';

// Tracks active applications per user: userId -> { guildId, roleId, mode, channelId, step, answers }
const activeApps = new Map();
// Simple counter per guild for apply-channel-1, apply-channel-2...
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

export default {
  name: Events.InteractionCreate,
  async execute(interaction) {
    // 1. User picked a role from the Application Panel dropdown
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

      return interaction.reply({
        content: 'Where would you like to complete your application?\n*(You can cancel anytime by clicking Cancel or typing `cancel`.)*',
        components: [row],
        ephemeral: true,
      });
    }

    // Only handle our apply buttons below
    if (!interaction.isButton()) return;
    if (!interaction.customId.startsWith('apply_')) return;

    const [action, roleId] = interaction.customId.split(':');
    const userId = interaction.user.id;
    const guild = interaction.guild;

    // 2. Cancel button (works both before starting and mid-application)
    if (action === 'apply_cancel') {
      const session = activeApps.get(userId);
      activeApps.delete(userId);

      if (session?.mode === 'channel' && session.channelId) {
        const ch = guild?.channels.cache.get(session.channelId);
        await interaction.reply({ content: 'Application cancelled. Deleting this channel in 5 seconds...', ephemeral: true });
        if (ch) setTimeout(() => ch.delete().catch(() => {}), 5000);
        return;
      }

      return interaction.update({
        content: 'Application cancelled.',
        components: [],
      }).catch(() =>
        interaction.reply({ content: 'Application cancelled.', ephemeral: true })
      );
    }

    // Prevent starting a second application while one is already active
    if (activeApps.has(userId)) {
      return interaction.reply({
        content: 'You already have an active application! Type `cancel` or use the Cancel button first.',
        ephemeral: true,
      });
    }

    // Fetch role & questions from Postgres
    await interaction.deferUpdate();
    const roles = await getAppRoles(guild.id);
    const roleData = roles.find((r) => String(r.id) === String(roleId));

    if (!roleData || !roleData.questions?.length) {
      return interaction.editReply({
        content: 'That application role or its questions could not be found.',
        components: [],
      });
    }

    const config = await getGuildConfig(guild.id);
    const cancelRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`apply_cancel:${roleId}`)
        .setLabel('Cancel Application')
        .setStyle(ButtonStyle.Danger)
    );

    // 3. Start in DM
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
          step: 0,
          answers: [],
        };
        activeApps.set(userId, session);

        await dm.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x5865f2)
              .setTitle(`📝 ${roleData.role_name} Application`)
              .setDescription(`Question **1/${roleData.questions.length}**:\n${roleData.questions[0]}`),
          ],
          components: [cancelRow],
        });

        await interaction.editReply({
          content: 'Check your **DMs** to start your application!',
          components: [],
        });

        listenForAnswers(interaction, dm, session);
      } catch {
        activeApps.delete(userId);
        return interaction.editReply({
          content: "I couldn't DM you (your DMs might be closed). Pick **Private Channel** instead!",
          components: [],
        });
      }
      return;
    }

    // 4. Start in a Private Channel (apply-channel-1, apply-channel-2, ...)
    if (action === 'apply_mode_channel') {
      const num = getNextChannelNumber(guild);
      const overwrites = [
        {
          id: guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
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

      await interaction.editReply({
        content: `Your private application channel is ready: ${appChannel}`,
        components: [],
      });

      listenForAnswers(interaction, appChannel, session);
    }
  },
};

function listenForAnswers(interaction, targetChannel, session) {
  const userId = interaction.user.id;
  const collector = targetChannel.createMessageCollector({
    filter: (m) => m.author.id === userId,
    time: 1000 * 60 * 30, // 30 minutes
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

    // Finished all questions
    collector.stop('completed');
    activeApps.delete(userId);

    const summaryEmbed = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle(`New ${active.roleName} Application`)
      .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() })
      .addFields(
        active.questions.map((q, i) => ({
          name: q.slice(0, 256),
          value: (active.answers[i] || 'No answer').slice(0, 1024),
        }))
      )
      .setTimestamp();

    if (active.logChannelId) {
      const logChannel = interaction.guild.channels.cache.get(active.logChannelId);
      if (logChannel) await logChannel.send({ embeds: [summaryEmbed] });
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
