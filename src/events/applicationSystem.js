import {
  Events,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} from 'discord.js';
import { activeSessions, initAppTables, getAppRoles, getGuildConfig } from '../utils/appDb.js';

function buildQuestionEmbed(index, total, question) {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle(`📝 Quick questions • ${index + 1}/${total}`)
    .setDescription(`**${question}**\n\nReply to this message with your answer.`)
    .setFooter({ text: 'Supporter Bot Support • You can answer naturally' });
}

export default {
  name: Events.InteractionCreate,
  async execute(interaction) {
    if (interaction.isStringSelectMenu() && interaction.customId === 'apply_role_select') {
      await interaction.deferReply({ ephemeral: true });
      await initAppTables();

      const roleId = interaction.values[0];
      const roles = await getAppRoles(interaction.guild.id);
      const roleConfig = roles.find(r => String(r.id) === roleId);
      if (!roleConfig) {
        return interaction.editReply({ content: 'That application role no longer exists.' });
      }

      const guildConfig = await getGuildConfig(interaction.guild.id);
      const guild = interaction.guild;
      const existingCount = guild.channels.cache.filter(c => c.name.startsWith('application-')).size;
      const ticketNumber = existingCount + 1;

      const overwrites = [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: interaction.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory
          ]
        },
        {
          id: interaction.client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ManageChannels
          ]
        }
      ];

      if (guildConfig?.staff_role_id) {
        overwrites.push({
          id: guildConfig.staff_role_id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory
          ]
        });
      }

      const channel = await guild.channels.create({
        name: `application-${ticketNumber}`,
        type: ChannelType.GuildText,
        topic: `owner:${interaction.user.id} | type:application | role:${roleConfig.role_name}`,
        permissionOverwrites: overwrites
      });

      const welcomeEmbed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(`📝 ${roleConfig.role_name.toUpperCase()} • #${ticketNumber}`)
        .setDescription(
          `Welcome ${interaction.user.username}! Your private application is open. ` +
          'The bot will ask a few role-specific questions **one at a time**. ' +
          'Please answer honestly and keep each reply clear.'
        )
        .setFooter({ text: 'Supporter Bot • Applications' });

      const closeRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('close_app_ticket')
          .setLabel('Close Ticket')
          .setStyle(ButtonStyle.Danger)
      );

      await channel.send({
        content: `${interaction.user}`,
        embeds: [welcomeEmbed, buildQuestionEmbed(0, roleConfig.questions.length, roleConfig.questions[0])],
        components: [closeRow]
      });

      activeSessions.set(channel.id, {
        userId: interaction.user.id,
        roleLabel: roleConfig.role_name,
        questions: roleConfig.questions,
        answers: [],
        index: 0,
        logChannelId: guildConfig?.log_channel_id || null
      });

      return interaction.editReply({ content: `Opened your application in ${channel}.` });
    }

    if (interaction.isButton() && interaction.customId === 'close_app_ticket') {
      activeSessions.delete(interaction.channel.id);
      await interaction.reply({ content: 'Closing application ticket...' });
      setTimeout(() => interaction.channel.delete().catch(() => {}), 1500);
    }
  }
};

export async function handleApplicationMessage(message) {
  if (message.author.bot || !message.guild) return;
  const session = activeSessions.get(message.channel.id);
  if (!session || message.author.id !== session.userId) return;

  session.answers.push(message.content);
  session.index += 1;

  if (session.index < session.questions.length) {
    const nextQ = session.questions[session.index];
    await message.channel.send({
      embeds: [buildQuestionEmbed(session.index, session.questions.length, nextQ)]
    });
    return;
  }

  const summary = new EmbedBuilder()
    .setColor(0x2ECC71)
    .setTitle(`Application Submitted — ${session.roleLabel}`)
    .setDescription(`Applicant: <@${session.userId}>`)
    .addFields(
      session.questions.map((q, i) => ({
        name: `${i + 1}. ${q}`.slice(0, 256),
        value: (session.answers[i] || 'No answer').slice(0, 1024)
      }))
    )
    .setTimestamp();

  activeSessions.delete(message.channel.id);
  await message.channel.send({
    content: 'Your application has been submitted! Staff will review it soon.',
    embeds: [summary]
  });

  if (session.logChannelId) {
    const logChannel = message.guild.channels.cache.get(session.logChannelId);
    if (logChannel) {
      await logChannel.send({ embeds: [summary] }).catch(() => {});
    }
  }
}
