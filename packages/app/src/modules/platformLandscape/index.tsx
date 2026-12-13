import {
  createFrontendModule,
  PageBlueprint,
} from '@backstage/frontend-plugin-api';

export const platformLandscapeModule = createFrontendModule({
  pluginId: 'app',
  extensions: [
    PageBlueprint.make({
      name: 'platform-landscape',
      params: {
        path: '/platform',
        noHeader: true,
        loader: async () => {
          const { default: LandscapePage } = await import('./LandscapePage');
          return <LandscapePage />;
        },
      },
    }),
  ],
});
