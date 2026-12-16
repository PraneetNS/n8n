import type { EventService } from '@n8n/backend-services';
import type {
	CustomPropertyDefinition,
	CustomPropertyOption,
	OperationContext,
	TransactionRunner,
} from '@n8n/db';
import { BadRequestError, ConflictError, NotFoundError } from '@n8n/errors';
import { QueryFailedError } from '@n8n/typeorm';
import { mock } from 'vitest-mock-extended';

import { CustomPropertiesService } from '../custom-properties.service';
import type { CustomPropertyDefinitionRepository } from '../custom-property-definition.repository';
import type { CustomPropertyOptionRepository } from '../custom-property-option.repository';

const actor = { id: 'user-1' };
const ctx: OperationContext = {};
const txCtx = { trx: {} } as OperationContext;

function makeOption(overrides: Partial<CustomPropertyOption> = {}): CustomPropertyOption {
	return {
		id: 'opt-1',
		definitionId: 'def-1',
		label: 'Finance',
		labelKey: 'finance',
		position: 0,
		...overrides,
	} as CustomPropertyOption;
}

function makeDefinition(
	overrides: Partial<CustomPropertyDefinition> = {},
): CustomPropertyDefinition {
	return {
		id: 'def-1',
		key: 'department',
		label: 'Department',
		type: 'single-select',
		required: false,
		appliesTo: ['workflow'],
		options: [],
		createdAt: new Date('2026-01-01T00:00:00.000Z'),
		updatedAt: new Date('2026-01-01T00:00:00.000Z'),
		...overrides,
	} as CustomPropertyDefinition;
}

describe('CustomPropertiesService', () => {
	const definitions = mock<CustomPropertyDefinitionRepository>();
	const options = mock<CustomPropertyOptionRepository>();
	const transactionRunner = mock<TransactionRunner>();
	const eventService = mock<EventService>();
	const service = new CustomPropertiesService(
		definitions,
		options,
		transactionRunner,
		eventService,
	);

	beforeEach(() => {
		vi.resetAllMocks();
		transactionRunner.run.mockImplementation(async (_ctx, fn) => await fn(txCtx));
	});

	describe('create', () => {
		const body = {
			key: 'department',
			label: 'Department',
			type: 'single-select' as const,
			required: false,
			appliesTo: ['workflow' as const],
			options: ['Finance', 'Sales'],
		};

		beforeEach(() => {
			definitions.countAll.mockResolvedValue(0);
			definitions.existsByKey.mockResolvedValue(false);
			definitions.insertRow.mockResolvedValue(makeDefinition());
			definitions.findByIdWithOptions.mockResolvedValue(
				makeDefinition({
					options: [
						makeOption(),
						makeOption({ id: 'opt-2', label: 'Sales', labelKey: 'sales', position: 1 }),
					],
				}),
			);
		});

		it('creates the definition and its options in one transaction, and reports it', async () => {
			const result = await service.create(actor, body, ctx);

			expect(transactionRunner.run).toHaveBeenCalledTimes(1);
			expect(definitions.insertRow).toHaveBeenCalledWith(
				{
					key: 'department',
					label: 'Department',
					type: 'single-select',
					required: false,
					appliesTo: ['workflow'],
				},
				txCtx,
			);
			expect(options.insertRows).toHaveBeenCalledWith(
				[
					{ definitionId: 'def-1', label: 'Finance', labelKey: 'finance', position: 0 },
					{ definitionId: 'def-1', label: 'Sales', labelKey: 'sales', position: 1 },
				],
				txCtx,
			);
			expect(eventService.emit).toHaveBeenCalledWith('custom-property-created', {
				userId: 'user-1',
				definitionId: 'def-1',
				type: 'single-select',
				appliesTo: ['workflow'],
				required: false,
				optionCount: 2,
			});
			expect(result.options.map((option) => option.label)).toEqual(['Finance', 'Sales']);
			expect(result.createdAt).toBe('2026-01-01T00:00:00.000Z');
		});

		it('creates a definition when the instance has 49 definitions', async () => {
			definitions.countAll.mockResolvedValue(49);

			await expect(service.create(actor, body, ctx)).resolves.toBeDefined();
		});

		it('refuses a create when the instance has 50 definitions', async () => {
			definitions.countAll.mockResolvedValue(50);

			const promise = service.create(actor, body, ctx);

			await expect(promise).rejects.toThrow(BadRequestError);
			await expect(promise).rejects.toThrow(/maximum of 50 custom properties/);
			expect(definitions.insertRow).not.toHaveBeenCalled();
			expect(eventService.emit).not.toHaveBeenCalled();
		});

		it('refuses a key that is in use', async () => {
			definitions.existsByKey.mockResolvedValue(true);

			await expect(service.create(actor, body, ctx)).rejects.toThrow(ConflictError);
			expect(definitions.insertRow).not.toHaveBeenCalled();
		});

		it('refuses with ConflictError when a create at the same time inserts the key first', async () => {
			definitions.insertRow.mockRejectedValue(
				new QueryFailedError(
					'INSERT',
					[],
					Object.assign(new Error('duplicate key'), { code: '23505' }),
				),
			);

			await expect(service.create(actor, body, ctx)).rejects.toThrow(ConflictError);
		});

		it('refuses an option label that is too long in lowercase', async () => {
			// 'İ' has one character, but two characters in lowercase.
			await expect(
				service.create(actor, { ...body, options: ['İ'.repeat(128)] }, ctx),
			).rejects.toThrow(BadRequestError);
			expect(transactionRunner.run).not.toHaveBeenCalled();
		});

		it.each([
			['Finance', 'finance'],
			['Sales', 'SALES'],
		])('refuses the duplicate option labels %j and %j', async (first, second) => {
			await expect(
				service.create(actor, { ...body, options: [first, second] }, ctx),
			).rejects.toThrow(BadRequestError);
			expect(transactionRunner.run).not.toHaveBeenCalled();
		});

		it('refuses options for the user type', async () => {
			await expect(
				service.create(actor, { ...body, type: 'user', options: ['Ada'] }, ctx),
			).rejects.toThrow('A property of type "user" cannot have options');
		});

		it('accepts the user type without options', async () => {
			await service.create(actor, { ...body, type: 'user', options: undefined }, ctx);

			expect(options.insertRows).toHaveBeenCalledWith([], txCtx);
		});

		it('refuses a resource type that occurs two times', async () => {
			await expect(
				service.create(actor, { ...body, appliesTo: ['workflow', 'workflow'] }, ctx),
			).rejects.toThrow(BadRequestError);
		});
	});

	describe('update', () => {
		beforeEach(() => {
			definitions.findByIdWithOptions.mockResolvedValue(
				makeDefinition({
					options: [
						makeOption(),
						makeOption({ id: 'opt-2', label: 'Sales', labelKey: 'sales', position: 1 }),
					],
				}),
			);
			options.findMaxPosition.mockResolvedValue(1);
		});

		it('throws NotFoundError for an unknown id', async () => {
			definitions.findByIdWithOptions.mockResolvedValue(null);

			await expect(service.update(actor, 'nope', { label: 'X' }, ctx)).rejects.toThrow(
				NotFoundError,
			);
		});

		it('refuses a different key', async () => {
			await expect(service.update(actor, 'def-1', { key: 'team' }, ctx)).rejects.toThrow(
				'The key of a custom property cannot change',
			);
			expect(definitions.updateById).not.toHaveBeenCalled();
		});

		it('refuses a different type', async () => {
			await expect(service.update(actor, 'def-1', { type: 'multi-select' }, ctx)).rejects.toThrow(
				'The type of a custom property cannot change',
			);
			expect(definitions.updateById).not.toHaveBeenCalled();
		});

		it('accepts the same key and type, and saves only the fields that changed', async () => {
			await service.update(
				actor,
				'def-1',
				{
					key: 'department',
					type: 'single-select',
					label: 'Team',
					required: false,
					appliesTo: ['workflow'],
				},
				ctx,
			);

			expect(definitions.updateById).toHaveBeenCalledWith('def-1', { label: 'Team' }, txCtx);
			expect(eventService.emit).toHaveBeenCalledWith(
				'custom-property-updated',
				expect.objectContaining({ changedFields: ['label'], optionCount: 2 }),
			);
		});

		it('does not save or report an update that changes nothing', async () => {
			await service.update(actor, 'def-1', { label: 'Department', appliesTo: ['workflow'] }, ctx);

			expect(definitions.updateById).not.toHaveBeenCalled();
			expect(eventService.emit).not.toHaveBeenCalled();
		});

		it('renames options with an id and adds options without an id after the last option', async () => {
			await service.update(
				actor,
				'def-1',
				{ options: [{ id: 'opt-1', label: 'Finance team' }, { label: 'Legal' }] },
				ctx,
			);

			expect(options.updateLabel).toHaveBeenCalledWith(
				'opt-1',
				{ label: 'Finance team', labelKey: 'finance team' },
				txCtx,
			);
			expect(options.insertRows).toHaveBeenCalledWith(
				[{ definitionId: 'def-1', label: 'Legal', labelKey: 'legal', position: 2 }],
				txCtx,
			);
			expect(eventService.emit).toHaveBeenCalledWith(
				'custom-property-updated',
				expect.objectContaining({
					changedFields: ['options'],
					optionsAdded: 1,
					optionsRenamed: 1,
					optionsDeleted: 0,
					optionCount: 3,
				}),
			);
		});

		it('refuses a new option with the label of an existing option, without regard to case', async () => {
			await expect(
				service.update(actor, 'def-1', { options: [{ label: 'SALES' }] }, ctx),
			).rejects.toThrow(BadRequestError);
			expect(options.insertRows).not.toHaveBeenCalled();
		});

		it('refuses a rename to the label of another option', async () => {
			await expect(
				service.update(actor, 'def-1', { options: [{ id: 'opt-1', label: 'sales' }] }, ctx),
			).rejects.toThrow(BadRequestError);
			expect(options.updateLabel).not.toHaveBeenCalled();
		});

		it('permits two options to swap labels', async () => {
			await service.update(
				actor,
				'def-1',
				{
					options: [
						{ id: 'opt-1', label: 'Sales' },
						{ id: 'opt-2', label: 'Finance' },
					],
				},
				ctx,
			);

			// The temporary keys come first, then the final labels.
			expect(options.updateLabel.mock.calls.map(([id, { labelKey }]) => [id, labelKey])).toEqual([
				['opt-1', '#opt-1'],
				['opt-2', '#opt-2'],
				['opt-1', 'sales'],
				['opt-2', 'finance'],
			]);
		});

		it('refuses an option id of another definition', async () => {
			await expect(
				service.update(actor, 'def-1', { options: [{ id: 'other', label: 'X' }] }, ctx),
			).rejects.toThrow(BadRequestError);
		});

		it('refuses options for the user type', async () => {
			definitions.findByIdWithOptions.mockResolvedValue(makeDefinition({ type: 'user' }));

			await expect(
				service.update(actor, 'def-1', { options: [{ label: 'Ada' }] }, ctx),
			).rejects.toThrow(BadRequestError);
		});
	});

	describe('delete', () => {
		it('deletes the definition and reports it with the facets before the delete', async () => {
			definitions.findByIdWithOptions.mockResolvedValue(
				makeDefinition({ options: [makeOption()] }),
			);

			await service.delete(actor, 'def-1', ctx);

			expect(definitions.deleteById).toHaveBeenCalledWith('def-1', txCtx);
			expect(eventService.emit).toHaveBeenCalledWith('custom-property-deleted', {
				userId: 'user-1',
				definitionId: 'def-1',
				type: 'single-select',
				appliesTo: ['workflow'],
				required: false,
				optionCount: 1,
			});
		});

		it('throws NotFoundError for an unknown id', async () => {
			definitions.findByIdWithOptions.mockResolvedValue(null);

			await expect(service.delete(actor, 'nope', ctx)).rejects.toThrow(NotFoundError);
			expect(eventService.emit).not.toHaveBeenCalled();
		});
	});

	describe('deleteOption', () => {
		beforeEach(() => {
			definitions.findByIdWithOptions.mockResolvedValue(
				makeDefinition({ options: [makeOption()] }),
			);
		});

		it('deletes an option of the definition and reports an update', async () => {
			await service.deleteOption(actor, 'def-1', 'opt-1', ctx);

			expect(options.deleteById).toHaveBeenCalledWith('opt-1', txCtx);
			expect(eventService.emit).toHaveBeenCalledWith(
				'custom-property-updated',
				expect.objectContaining({ changedFields: ['options'], optionsDeleted: 1, optionCount: 0 }),
			);
		});

		it('throws NotFoundError for an option of another definition', async () => {
			await expect(service.deleteOption(actor, 'def-1', 'other', ctx)).rejects.toThrow(
				NotFoundError,
			);
			expect(options.deleteById).not.toHaveBeenCalled();
		});
	});

	describe('findOrCreateOptions', () => {
		beforeEach(() => {
			definitions.findById.mockResolvedValue(makeDefinition());
		});

		it('returns existing options without regard to case and creates nothing', async () => {
			options.findByDefinitionIdAndLabelKeys.mockResolvedValue([makeOption()]);

			const result = await service.findOrCreateOptions('def-1', ['FINANCE'], ctx);

			expect(result).toEqual([{ id: 'opt-1', label: 'Finance', position: 0 }]);
			expect(options.insertRowsIfAbsent).not.toHaveBeenCalled();
		});

		it('creates missing options after the last option and returns them in the input order', async () => {
			const legal = makeOption({ id: 'opt-3', label: 'Legal', labelKey: 'legal', position: 2 });
			options.findByDefinitionIdAndLabelKeys
				.mockResolvedValueOnce([makeOption()])
				.mockResolvedValueOnce([makeOption(), legal]);
			options.findMaxPosition.mockResolvedValue(1);

			const result = await service.findOrCreateOptions(
				'def-1',
				[' Legal ', 'finance', 'legal'],
				ctx,
			);

			expect(options.findByDefinitionIdAndLabelKeys).toHaveBeenCalledWith(
				'def-1',
				['legal', 'finance'],
				txCtx,
			);
			expect(options.insertRowsIfAbsent).toHaveBeenCalledWith(
				[{ definitionId: 'def-1', label: 'Legal', labelKey: 'legal', position: 2 }],
				txCtx,
			);
			expect(result.map((option) => option.id)).toEqual(['opt-3', 'opt-1']);
		});

		it('throws when an option is still missing after the insert', async () => {
			options.findByDefinitionIdAndLabelKeys.mockResolvedValue([]);
			options.findMaxPosition.mockResolvedValue(-1);

			await expect(service.findOrCreateOptions('def-1', ['Legal'], ctx)).rejects.toThrow(
				'Could not create the options of the custom property',
			);
		});

		it('returns an empty list for no labels', async () => {
			await expect(service.findOrCreateOptions('def-1', [], ctx)).resolves.toEqual([]);
			expect(transactionRunner.run).not.toHaveBeenCalled();
		});

		it('refuses a blank label', async () => {
			await expect(service.findOrCreateOptions('def-1', ['  '], ctx)).rejects.toThrow(
				BadRequestError,
			);
		});

		it('refuses a label that is too long in lowercase', async () => {
			await expect(service.findOrCreateOptions('def-1', ['İ'.repeat(128)], ctx)).rejects.toThrow(
				BadRequestError,
			);
			expect(transactionRunner.run).not.toHaveBeenCalled();
		});

		it('refuses a definition of the user type', async () => {
			definitions.findById.mockResolvedValue(makeDefinition({ type: 'user' }));

			await expect(service.findOrCreateOptions('def-1', ['Ada'], ctx)).rejects.toThrow(
				BadRequestError,
			);
		});

		it('throws NotFoundError for an unknown definition', async () => {
			definitions.findById.mockResolvedValue(null);

			await expect(service.findOrCreateOptions('nope', ['Legal'], ctx)).rejects.toThrow(
				NotFoundError,
			);
		});
	});
});
