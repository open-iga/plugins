import { OpenIgaConnector } from '@open-iga/connector-sdk';
import { registerEmployeeList } from './identities/list.ts';

export const personioConnector = new OpenIgaConnector({
    type: 'source',
    name: 'Personio',
    description: 'Personio source connector for OpenIGA core',
    config: [
        { name: 'PERSONIO_CLIENT_ID', description: 'Client id of the Personio API credential', required: true },
        { name: 'PERSONIO_CLIENT_SECRET', description: 'Client secret of the Personio API credential', required: true },
    ],
    allowedDomains: ['api.personio.de'],
});

registerEmployeeList(personioConnector);

export default personioConnector;
