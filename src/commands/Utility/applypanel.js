import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  PermissionFlagsBits
} from 'discord.js';
import { initAppTables, getAppRoles } from '../../utils/appDb.js';

export default {
  data: new SlashCommandBuilder()
    .setName('applypanel')
    .setDescription('Post the Application Panel with roles from this server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    await interaction.deferReply();
    await initAppTables();

    const roles = await getAppRoles(interaction.guild.id);
    if (roles.length === 0) {
      return interaction.editReply({
        content: 'No application roles found! Run `/config-apply add` first to add at least one role.'
      });
    }

    const embed = new EmbedBuilder()
      .setColor(0x9B59B6)
      .setTitle('Application Panel')
      .setDescription(
        'Make a selection below to apply for:\n' +
        roles.map(r => `• ${r.role_name}`).join('\n')
      );

    const select = new StringSelectMenuBuilder()
      .setCustomId('apply_role_select')
      .setPlaceholder('Choose an application role')
      .addOptions(
        roles.slice(0, 25).map(r => ({
          label: r.role_name.slice(0, 100),
          description: (r.description || `Apply for ${r.role_name}`).slice(0, 100),
          emoji: r.emoji || '📝',
          value: String(r.id)
        }))
      );

    const row = new ActionRowBuilder().addComponents(select);

    await interaction.editReply({
      embeds: [embed],
      components: [row]
    });
  }
};
