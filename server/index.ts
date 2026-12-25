import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = createApp(config);

app.server.listen(config.port, config.host, () => {
  console.log(`[preserve] servidor em http://${config.host}:${config.port}` +
    (config.demoMode ? ' (DEMO_MODE: dados fictícios)' : ''));
  if (!config.serviceApiKey) {
    console.log('[preserve] SERVICE_API_KEY não definida: ingestão PACS/RIS desativada.');
  }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
