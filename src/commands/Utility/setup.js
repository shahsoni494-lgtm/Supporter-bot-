import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { initAppTables, setGuildConfig } from '../../utils/appDb.js';

export default {
  data: new SlashCommandBuilder()
    .setName('application-setup')
    .setDescription('Set the staff role and review log channel for applications')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addRoleOption(opt =>
      opt.setName('staff_role')
        .setDescription('Role that can view application tickets')
        .setRequired(true)
    )
    .addChannelOption(opt =>
      opt.setName('log_channel')
        .setDescription('Channel where submitted applications are sent')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    ),

  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });
    await initAppTables();

    const staffRole = interaction.options.getRole('staff_role');
    const logChannel = interaction.options.getChannel('log_channel');

    await setGuildConfig(interaction.guild.id, staffRole.id, logChannel.id);

    await interaction.editReply({
      content: `Applications setup saved!\n• **Staff Role:** ${staffRole}\n• **Log Channel:** ${logChannel}\n\nNext, use \`/config-apply add\` to add roles & questions, then \`/applypanel\` to post the panel.`
    });
  }
};
