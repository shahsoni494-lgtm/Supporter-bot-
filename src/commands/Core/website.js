import { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

const WEBSITE_URL = "https://supporterbot.discord-bot-web.workers.dev";

export default {
  data: new SlashCommandBuilder()
    .setName("website")
    .setDescription("Get the official Supporter Bot website link"),

  async execute(interaction) {
    const websiteButton = new ButtonBuilder()
      .setLabel("Visit Website")
      .setURL(WEBSITE_URL)
      .setStyle(ButtonStyle.Link);

    const row = new ActionRowBuilder().addComponents(websiteButton);

    await interaction.reply({
      content: `Check out the official **Supporter Bot** website: ${WEBSITE_URL}`,
      components: [row]
    });
  }
};

