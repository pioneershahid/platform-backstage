export interface Config {
  platformLandscape?: {
    cluster?: string;
    targets: Array<{
      entity: string;
      checks: Array<{
        type: 'argo' | 'pods' | 'crossplane' | 'http' | 'runner';
        label: string;
        name?: string;
        namespace?: string;
        selector?: string;
        group?: string;
        version?: string;
        resource?: string;
        conditions?: string[];
        url?: string;
        repository?: string;
        /** @visibility secret */
        token?: string;
      }>;
    }>;
  };
}
