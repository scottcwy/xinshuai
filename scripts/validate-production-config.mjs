import { validateProductionEnvironment } from './prodlike-compose-config.mjs';

try {
  validateProductionEnvironment(process.env);
  console.log('Production configuration validation passed');
} catch (error) {
  console.error(
    JSON.stringify({
      code: 'PRODUCTION_CONFIG_INVALID',
      message: error instanceof Error ? error.message : '生产配置校验失败',
    })
  );
  process.exitCode = 1;
}
