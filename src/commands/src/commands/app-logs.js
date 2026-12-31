import { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { getSubmissionsByStatus } from '../utils/appDb.js';

const STATUS_META = {
  pending: { label: 'Pending', color: 0xfee75c },
  accepted: { label: 'Accepted', color: 0x57f287 },
  declined: { label: 'Declined', color: 0xed4245 },
};

export default {
  data: new SlashCommandBuilder()
    .setName('app-logs')
    .setDescription('View accepted, declined, or pending role applications')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((opt) =>
      opt
        .setName('status')
        .setDescription('Filter applications by status')
        .setRequired(false)
        .addChoices(
          { name: 'Pending', value: 'pending' },
          { name: 'Accepted', value: 'accepted' },
          { name: 'Declined', value: 'declined' }
        )
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const status = interaction.options.getString('status') || 'pending';
    const meta = STATUS_META[status] || STATUS_META.pending;
    const rows = await getSubmissionsByStatus(interaction.guild.id, status, 10);

    if (!rows.length) {
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(meta.color)
            .setTitle(`Application Logs — ${meta.label}`)
            .setDescription(`No **${meta.label.toLowerCase()}** applications found.`),
        ],
      });
    }

    const embed = new EmbedBuilder()
      .setColor(meta.color)
      .setTitle(`Application Logs — ${meta.label}`)
      .setDescription(
        rows
          .map((r, i) => {
            const ts = Math.floor(new Date(r.created_at).getTime() / 1000);
            const reviewer = r.reviewed_by ? ` • By <@${r.reviewed_by}>` : '';
            const reason = r.reason ? `\nReason: *${r.reason}*` : '';
            return `**${i + 1}.** <@${r.applicant_id}> — **${r.role_name}** (\`${r.id}\`)\nSubmitted <t:${ts}:R>${reviewer}${reason}`;
          })
          .join('\n\n')
      )
      .setFooter({ text: `Showing latest ${rows.length} ${meta.label.toLowerCase()} application(s)` })
      .setTimestamp();

    return interaction.editReply({ embeds: [embed] });
  },
};
