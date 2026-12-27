import { setupTestContainer } from '@open-iga/connector-sdk/test';

// Runs the connector tests on open-iga in one container; api.personio.de goes to the stand-in of each test.
setupTestContainer({ coreVersion: '0.1.0', hosts: ['api.personio.de'] });
