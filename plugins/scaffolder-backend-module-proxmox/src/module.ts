import {
  coreServices,
  createBackendModule,
} from '@backstage/backend-plugin-api';
import { scaffolderActionsExtensionPoint } from '@backstage/plugin-scaffolder-node';
import {
  createProxmoxDestroyAction,
  createProxmoxProvisionAction,
} from './actions/proxmox';

/**
 * Registers the `proxmox:vm:provision` and `proxmox:vm:destroy`
 * scaffolder actions.
 */
export const scaffolderModuleProxmox = createBackendModule({
  pluginId: 'scaffolder',
  moduleId: 'proxmox',
  register(env) {
    env.registerInit({
      deps: {
        scaffolder: scaffolderActionsExtensionPoint,
        config: coreServices.rootConfig,
      },
      async init({ scaffolder, config }) {
        scaffolder.addActions(
          createProxmoxProvisionAction({ config }),
          createProxmoxDestroyAction({ config }),
        );
      },
    });
  },
});
