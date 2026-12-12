// Add these lines to packages/backend/src/index.ts, next to the other
// backend.add(...) calls. The package names are whatever `yarn new` gave the
// two plugins (see README step 1); the default scope is shown here.

// Scaffolder actions: proxmox:vm:provision / proxmox:vm:destroy
backend.add(import('@internal/backstage-plugin-scaffolder-backend-module-proxmox'));

// Catalog: Proxmox VMs + LXCs appear as Resource entities
backend.add(import('@internal/backstage-plugin-catalog-backend-module-proxmox'));

// Make sure these exist too (usually already there in a standard Backstage):
//   @backstage/plugin-scaffolder-backend-module-github   (publish:github)
//   @backstage/plugin-catalog-backend-module-scaffolder-entity-model
