import { env } from "./config/env.js";
import { runMigrations } from "./db/migrate.js";
import { initializeWhatsappProvider } from "./integrations/whatsapp.js";
import { app } from "./app.js";

async function bootstrap() {
  await runMigrations();
  if (env.WHATSAPP_PROVIDER === "baileys") initializeWhatsappProvider();

  app.listen(env.PORT, () => {
    console.log(`discovery-service-backend listening on port ${env.PORT}`);
  });
}

bootstrap().catch((error) => {
  console.error("Failed to bootstrap application", error);
  process.exit(1);
});
