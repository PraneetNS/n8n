import { createWorkflow, testDb } from '@n8n/backend-test-utils';
import { CustomPropertyOption, WorkflowCustomPropertyValue } from '@n8n/db';
import { Container } from '@n8n/di';
import { DataSource } from '@n8n/typeorm';

import { CustomPropertiesService } from '../custom-properties.service';

const actor = { id: 'user-1' };

describe('CustomPropertiesService (database)', () => {
	let service: CustomPropertiesService;

	const options = () => Container.get(DataSource).getRepository(CustomPropertyOption);
	const workflowValues = () => Container.get(DataSource).getRepository(WorkflowCustomPropertyValue);

	beforeAll(async () => {
		await testDb.init();
		service = Container.get(CustomPropertiesService);
	});

	beforeEach(async () => {
		await testDb.truncate(['CustomPropertyDefinition', 'WorkflowEntity']);
	});

	afterAll(async () => {
		await testDb.terminate();
	});

	const createSelect = async (key = 'department', optionLabels = ['Finance', 'Sales']) =>
		await service.create(
			actor,
			{
				key,
				label: 'Department',
				type: 'multi-select',
				required: false,
				appliesTo: ['workflow'],
				options: optionLabels,
			},
			{},
		);

	it('lists definitions with their options sorted by position', async () => {
		const created = await createSelect();
		await service.update(actor, created.id, { options: [{ label: 'Legal' }] }, {});

		const [listed] = await service.list();

		expect(listed.key).toBe('department');
		expect(listed.options.map(({ label, position }) => [label, position])).toEqual([
			['Finance', 0],
			['Sales', 1],
			['Legal', 2],
		]);
	});

	it('deletes the options and the values of a definition with the definition', async () => {
		const definition = await createSelect();
		const workflow = await createWorkflow();
		await workflowValues().insert({
			id: 'value-1',
			definitionId: definition.id,
			workflowId: workflow.id,
			optionId: definition.options[0].id,
			userId: null,
			singleValueKey: null,
		});

		await service.delete(actor, definition.id, {});

		expect(await options().countBy({ definitionId: definition.id })).toBe(0);
		expect(await workflowValues().countBy({ definitionId: definition.id })).toBe(0);
		await expect(service.get(definition.id)).rejects.toThrow('Could not find');
	});

	it('deletes the values of an option with the option', async () => {
		const definition = await createSelect();
		const workflow = await createWorkflow();
		const [finance, sales] = definition.options;
		await workflowValues().insert([
			{
				id: 'value-1',
				definitionId: definition.id,
				workflowId: workflow.id,
				optionId: finance.id,
				userId: null,
				singleValueKey: null,
			},
			{
				id: 'value-2',
				definitionId: definition.id,
				workflowId: workflow.id,
				optionId: sales.id,
				userId: null,
				singleValueKey: null,
			},
		]);

		const updated = await service.deleteOption(actor, definition.id, finance.id, {});

		expect(updated.options.map((option) => option.id)).toEqual([sales.id]);
		const remaining = await workflowValues().findBy({ definitionId: definition.id });
		expect(remaining.map((value) => value.optionId)).toEqual([sales.id]);
	});

	it('finds options without regard to case and creates the missing ones at the end', async () => {
		const definition = await createSelect();

		const result = await service.findOrCreateOptions(
			definition.id,
			['SALES', 'Legal', 'legal'],
			{},
		);

		expect(result.map(({ label, position }) => [label, position])).toEqual([
			['Sales', 1],
			['Legal', 2],
		]);
		expect(await options().countBy({ definitionId: definition.id })).toBe(3);

		// A second call creates nothing.
		const again = await service.findOrCreateOptions(definition.id, ['legal'], {});
		expect(again[0].id).toBe(result[1].id);
		expect(await options().countBy({ definitionId: definition.id })).toBe(3);
	});

	it('permits a deleted key to be used again', async () => {
		const first = await createSelect('team');
		await service.delete(actor, first.id, {});

		await expect(createSelect('team')).resolves.toMatchObject({ key: 'team' });
	});
});
