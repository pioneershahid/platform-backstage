import {
  coreServices,
  createBackendModule,
} from '@backstage/backend-plugin-api';
import { catalogProcessingExtensionPoint } from '@backstage/plugin-catalog-node';
import { ProxmoxEntityProvider } from './ProxmoxEntityProvider';

/**
 * Syncs Proxmox VMs and LXC containers into the catalog as Resource entities.
 * Reads the same `proxmox:` config block as the scaffolder module.
 */
export const catalogModuleProxmox = createBackendModule({
  pluginId: 'catalog',
  moduleId: 'proxmox-entity-provider',
  register(env) {
    env.registerInit({
      deps: {
        catalog: catalogProcessingExtensionPoint,
        config: coreServices.rootConfig,
        logger: coreServices.logger,
        scheduler: coreServices.scheduler,
      },
      async init({ catalog, config, logger, scheduler }) {
        const settings = config.getOptionalConfig('proxmox');
        if (
          !settings?.getOptionalString('baseUrl') ||
          !settings.getOptionalString('tokenId') ||
          !settings.getOptionalString('tokenSecret')
        ) {
          logger.info(
            'Proxmox catalog sync is disabled because credentials are unavailable',
          );
          return;
        }
        const provider = ProxmoxEntityProvider.fromConfig(config, {
          logger,
          schedule: scheduler.createScheduledTaskRunner({
            frequency: { minutes: 2 },
            timeout: { minutes: 1 },
            initialDelay: { seconds: 15 },
          }),
        });
        catalog.addEntityProvider(provider);
      },
    });
  },
});
