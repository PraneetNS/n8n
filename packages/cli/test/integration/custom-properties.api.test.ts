import type { CustomPropertyDefinitionResponse } from '@n8n/api-types';
import { TelemetryProxy } from '@n8n/backend-services';
import { testDb } from '@n8n/backend-test-utils';
import type { User } from '@n8n/db';
import { Container } from '@n8n/di';
import { TELEMETRY_EVENT } from '@n8n/telemetry';

import { createAdmin, createMember, createOwner } from '@test-integration/db/users';
import * as utils from '@test-integration/utils';

// The module registers its routes only with the feature flag on. Set it before the server starts.
process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES = 'true';

const testServer = utils.setupTestServer({
	endpointGroups: ['custom-properties'],
	modules: ['custom-properties'],
});

const body = {
	key: 'department',
	label: 'Department',
	type: 'single-select',
	appliesTo: ['workflow'],
	options: ['Finance', 'Sales'],
};

let owner: User;
let admin: User;
let member: User;

beforeAll(async () => {
	owner = await createOwner();
	admin = await createAdmin();
	member = await createMember();
});

afterEach(async () => {
	await testDb.truncate(['CustomPropertyDefinition']);
	vi.restoreAllMocks();
});

afterAll(async () => {
	await testDb.truncate(['User']);
	delete process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES;
});

const createAsOwner = async (overrides: Record<string, unknown> = {}) => {
	const response = await testServer
		.authAgentFor(owner)
		.post('/properties')
		.send({ ...body, ...overrides })
		.expect(200);
	return response.body.data as CustomPropertyDefinitionResponse;
};

describe('POST /properties', () => {
	test('an owner creates a definition with its options, and telemetry reports it', async () => {
		const track = vi.spyOn(Container.get(TelemetryProxy), 'track');

		const created = await createAsOwner();

		expect(created).toMatchObject({
			key: 'department',
			label: 'Department',
			type: 'single-select',
			required: false,
			appliesTo: ['workflow'],
		});
		expect(created.options.map((option) => option.label)).toEqual(['Finance', 'Sales']);
		// Compare by name: the module loads `@n8n/telemetry` from its build, so the entry is another object.
		expect(track).toHaveBeenCalledWith(
			expect.objectContaining({
				name: TELEMETRY_EVENT.CUSTOM_PROPERTIES.USER_CREATED_CUSTOM_PROPERTY.name,
			}),
			{
				user_id: owner.id,
				property_id: created.id,
				property_type: 'single-select',
				applies_to: ['workflow'],
				required: false,
				option_count: 2,
			},
		);
	});

	test('an admin creates a definition', async () => {
		await testServer.authAgentFor(admin).post('/properties').send(body).expect(200);
	});

	test('a member gets 403', async () => {
		await testServer.authAgentFor(member).post('/properties').send(body).expect(403);
	});

	test('an invalid key gets 400', async () => {
		await testServer
			.authAgentFor(owner)
			.post('/properties')
			.send({ ...body, key: 'Department' })
			.expect(400);
	});

	test('a key in use gets 409', async () => {
		await createAsOwner();

		await testServer.authAgentFor(owner).post('/properties').send(body).expect(409);
	});
});

describe('GET /properties', () => {
	test('a member gets 200 with the definitions', async () => {
		await createAsOwner();

		const response = await testServer.authAgentFor(member).get('/properties').expect(200);

		expect(response.body.data).toHaveLength(1);
		expect(response.body.data[0].key).toBe('department');
	});

	test('a request without a session gets 401', async () => {
		await testServer.authlessAgent.get('/properties').expect(401);
	});
});

describe('PATCH /properties/:id', () => {
	test('an owner changes the label and adds an option', async () => {
		const created = await createAsOwner();

		const response = await testServer
			.authAgentFor(owner)
			.patch(`/properties/${created.id}`)
			.send({ label: 'Team', options: [{ label: 'Legal' }] })
			.expect(200);

		expect(response.body.data.label).toBe('Team');
		expect(response.body.data.options.map((o: { label: string }) => o.label)).toEqual([
			'Finance',
			'Sales',
			'Legal',
		]);
	});

	test('a different key gets 400', async () => {
		const created = await createAsOwner();

		await testServer
			.authAgentFor(owner)
			.patch(`/properties/${created.id}`)
			.send({ key: 'team' })
			.expect(400);
	});

	test('a member gets 403', async () => {
		const created = await createAsOwner();

		await testServer
			.authAgentFor(member)
			.patch(`/properties/${created.id}`)
			.send({ label: 'Team' })
			.expect(403);
	});
});

describe('DELETE /properties/:id', () => {
	test('an owner deletes a definition', async () => {
		const created = await createAsOwner();

		await testServer.authAgentFor(owner).delete(`/properties/${created.id}`).expect(200);

		const response = await testServer.authAgentFor(owner).get('/properties').expect(200);
		expect(response.body.data).toEqual([]);
	});

	test('a member gets 403', async () => {
		const created = await createAsOwner();

		await testServer.authAgentFor(member).delete(`/properties/${created.id}`).expect(403);
	});

	test('an unknown id gets 404', async () => {
		await testServer.authAgentFor(owner).delete('/properties/unknown').expect(404);
	});
});

describe('DELETE /properties/:id/options/:optionId', () => {
	test('an owner deletes an option', async () => {
		const created = await createAsOwner();
		const [finance, sales] = created.options;

		const response = await testServer
			.authAgentFor(owner)
			.delete(`/properties/${created.id}/options/${finance.id}`)
			.expect(200);

		expect(response.body.data.options.map((o: { id: string }) => o.id)).toEqual([sales.id]);
	});

	test('a member gets 403', async () => {
		const created = await createAsOwner();

		await testServer
			.authAgentFor(member)
			.delete(`/properties/${created.id}/options/${created.options[0].id}`)
			.expect(403);
	});
});
