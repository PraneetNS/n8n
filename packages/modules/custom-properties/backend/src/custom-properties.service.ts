import './custom-properties-events';

import {
	CUSTOM_PROPERTY_LABEL_MAX_LENGTH,
	CUSTOM_PROPERTY_SELECT_TYPES,
	type CreateCustomPropertyDefinitionDto,
	type CustomPropertyDefinitionResponse,
	type CustomPropertyOptionResponse,
	MAX_CUSTOM_PROPERTY_DEFINITIONS,
	type UpdateCustomPropertyDefinitionDto,
} from '@n8n/api-types';
import { EventService } from '@n8n/backend-services';
import {
	type CustomPropertyDefinition,
	type CustomPropertyOption,
	type CustomPropertyResourceType,
	type CustomPropertyType,
	isUniqueConstraintError,
	type OperationContext,
	TransactionRunner,
} from '@n8n/db';
import { Service } from '@n8n/di';
import { BadRequestError, ConflictError, NotFoundError, UnexpectedError } from '@n8n/errors';

import type { CustomPropertyUpdatedField } from './custom-properties-events';
import {
	type CustomPropertyDefinitionChanges,
	CustomPropertyDefinitionRepository,
} from './custom-property-definition.repository';
import { CustomPropertyOptionRepository } from './custom-property-option.repository';

/** The person who does an admin action. */
export type CustomPropertyActor = { id: string };

const selectTypes: ReadonlySet<CustomPropertyType> = new Set(CUSTOM_PROPERTY_SELECT_TYPES);

const isSelectType = (type: CustomPropertyType) => selectTypes.has(type);

/**
 * The case-insensitive form of a label. Option labels are unique in this form.
 * Lowercase can make a label longer (for example `İ` becomes two characters),
 * so the key must also fit in the `labelKey` column.
 */
function toLabelKey(label: string) {
	const labelKey = label.toLowerCase();
	if (labelKey.length > CUSTOM_PROPERTY_LABEL_MAX_LENGTH) {
		throw new BadRequestError(
			`The option "${label}" is too long. An option label must have a maximum of ${CUSTOM_PROPERTY_LABEL_MAX_LENGTH} characters in lowercase.`,
		);
	}
	return labelKey;
}

const sameResourceTypes = (a: CustomPropertyResourceType[], b: CustomPropertyResourceType[]) =>
	a.length === b.length && a.every((type) => b.includes(type));

/** Throws when two labels are equal without regard to case. */
function assertUniqueLabels(labels: string[]) {
	const seen = new Set<string>();
	for (const label of labels) {
		const labelKey = toLabelKey(label);
		if (seen.has(labelKey)) {
			throw new BadRequestError(
				`The option "${label}" occurs more than once. Option labels must be unique, without regard to case.`,
			);
		}
		seen.add(labelKey);
	}
}

function assertUniqueResourceTypes(appliesTo: CustomPropertyResourceType[]) {
	if (new Set(appliesTo).size !== appliesTo.length) {
		throw new BadRequestError('Each resource type can occur only one time in "appliesTo"');
	}
}

function assertOptionsAllowed(type: CustomPropertyType, options: unknown[] | undefined) {
	if (options && options.length > 0 && !isSelectType(type)) {
		throw new BadRequestError(`A property of type "${type}" cannot have options`);
	}
}

const toOptionResponse = ({
	id,
	label,
	position,
}: CustomPropertyOption): CustomPropertyOptionResponse => ({ id, label, position });

function toDefinitionResponse(
	definition: CustomPropertyDefinition,
): CustomPropertyDefinitionResponse {
	return {
		id: definition.id,
		key: definition.key,
		label: definition.label,
		type: definition.type,
		required: definition.required,
		appliesTo: definition.appliesTo,
		options: (definition.options ?? [])
			.toSorted((a, b) => a.position - b.position)
			.map(toOptionResponse),
		createdAt: definition.createdAt.toISOString(),
		updatedAt: definition.updatedAt.toISOString(),
	};
}

/**
 * Manages custom property definitions and their options. The admin API uses
 * this service. Value writes on workflows and agents use `findOrCreateOptions`.
 *
 * This service does no scope checks. Its callers must authorize the request.
 */
@Service()
export class CustomPropertiesService {
	constructor(
		private readonly definitionRepository: CustomPropertyDefinitionRepository,
		private readonly optionRepository: CustomPropertyOptionRepository,
		private readonly transactionRunner: TransactionRunner,
		private readonly eventService: EventService,
	) {}

	/** All definitions, the oldest first. The options of each definition are sorted by position. */
	async list(ctx: OperationContext = {}): Promise<CustomPropertyDefinitionResponse[]> {
		const definitions = await this.definitionRepository.findAllWithOptions(ctx);
		return definitions.map(toDefinitionResponse);
	}

	/** Throws `NotFoundError` for an unknown id. */
	async get(id: string, ctx: OperationContext = {}): Promise<CustomPropertyDefinitionResponse> {
		const definition = await this.definitionRepository.findByIdWithOptions(id, ctx);
		if (!definition) throw new NotFoundError(`Could not find the custom property "${id}"`);
		return toDefinitionResponse(definition);
	}

	/**
	 * Creates a definition and its options in one transaction. Refuses a create
	 * when the instance has the maximum number of definitions, or when the key
	 * is in use.
	 */
	async create(
		actor: CustomPropertyActor,
		{ key, label, type, required, appliesTo, options = [] }: CreateCustomPropertyDefinitionDto,
		ctx: OperationContext,
	): Promise<CustomPropertyDefinitionResponse> {
		assertUniqueResourceTypes(appliesTo);
		assertOptionsAllowed(type, options);
		assertUniqueLabels(options);

		const definition = await this.transactionRunner.run(ctx, async (txCtx) => {
			// Soft limit: no lock protects the count. Two creates at the same time can
			// both read 49 and both insert, so the instance can have more than 50
			// definitions. This is permitted in v1.
			const count = await this.definitionRepository.countAll(txCtx);
			if (count >= MAX_CUSTOM_PROPERTY_DEFINITIONS) {
				throw new BadRequestError(
					`An instance can have a maximum of ${MAX_CUSTOM_PROPERTY_DEFINITIONS} custom properties. Delete a property before you create a new one.`,
				);
			}

			if (await this.definitionRepository.existsByKey(key, txCtx)) {
				throw new ConflictError(`A custom property with the key "${key}" already exists`);
			}

			// A create at the same time can insert the same key after the check above.
			const created = await this.definitionRepository
				.insertRow({ key, label, type, required, appliesTo }, txCtx)
				.catch((error: unknown) => {
					if (isUniqueConstraintError(error)) {
						throw new ConflictError(`A custom property with the key "${key}" already exists`);
					}
					throw error;
				});
			await this.optionRepository.insertRows(
				options.map((optionLabel, position) => ({
					definitionId: created.id,
					label: optionLabel,
					labelKey: toLabelKey(optionLabel),
					position,
				})),
				txCtx,
			);
			return created;
		});

		this.eventService.emit('custom-property-created', {
			userId: actor.id,
			definitionId: definition.id,
			type,
			appliesTo,
			required,
			optionCount: options.length,
		});

		return await this.get(definition.id, ctx);
	}

	/**
	 * Changes the label, the required flag, the resource types or the options
	 * of a definition, in one transaction. `key` and `type` are immutable: the
	 * update refuses a different value. Options with an `id` are renamed, and
	 * options without an `id` are added after the last option. Options that the
	 * request does not name stay.
	 */
	async update(
		actor: CustomPropertyActor,
		id: string,
		dto: UpdateCustomPropertyDefinitionDto,
		ctx: OperationContext,
	): Promise<CustomPropertyDefinitionResponse> {
		if (dto.appliesTo) assertUniqueResourceTypes(dto.appliesTo);

		const result = await this.transactionRunner.run(ctx, async (txCtx) => {
			const definition = await this.definitionRepository.findByIdWithOptions(id, txCtx);
			if (!definition) throw new NotFoundError(`Could not find the custom property "${id}"`);

			if (dto.key !== undefined && dto.key !== definition.key) {
				throw new BadRequestError('The key of a custom property cannot change');
			}
			if (dto.type !== undefined && dto.type !== definition.type) {
				throw new BadRequestError('The type of a custom property cannot change');
			}
			assertOptionsAllowed(definition.type, dto.options);

			const changes: CustomPropertyDefinitionChanges = {};
			const changedFields: CustomPropertyUpdatedField[] = [];
			if (dto.label !== undefined && dto.label !== definition.label) {
				changes.label = dto.label;
				changedFields.push('label');
			}
			if (dto.required !== undefined && dto.required !== definition.required) {
				changes.required = dto.required;
				changedFields.push('required');
			}
			if (dto.appliesTo !== undefined && !sameResourceTypes(dto.appliesTo, definition.appliesTo)) {
				changes.appliesTo = dto.appliesTo;
				changedFields.push('applies_to');
			}

			const { optionsAdded, optionsRenamed } = await this.applyOptionChanges(
				definition,
				dto.options ?? [],
				txCtx,
			);
			if (optionsAdded + optionsRenamed > 0) changedFields.push('options');

			if (changedFields.length === 0) return null;

			await this.definitionRepository.updateById(id, changes, txCtx);
			return {
				changedFields,
				optionsAdded,
				optionsRenamed,
				definition: { ...definition, ...changes },
				optionCount: definition.options.length + optionsAdded,
			};
		});

		if (result) {
			const { definition, changedFields, optionsAdded, optionsRenamed, optionCount } = result;
			this.eventService.emit('custom-property-updated', {
				userId: actor.id,
				definitionId: id,
				type: definition.type,
				appliesTo: definition.appliesTo,
				required: definition.required,
				optionCount,
				changedFields,
				optionsAdded,
				optionsRenamed,
				optionsDeleted: 0,
			});
		}

		return await this.get(id, ctx);
	}

	/** Deletes a definition. The database deletes its options and all its values. */
	async delete(actor: CustomPropertyActor, id: string, ctx: OperationContext): Promise<void> {
		const definition = await this.transactionRunner.run(ctx, async (txCtx) => {
			const found = await this.definitionRepository.findByIdWithOptions(id, txCtx);
			if (!found) throw new NotFoundError(`Could not find the custom property "${id}"`);
			await this.definitionRepository.deleteById(id, txCtx);
			return found;
		});

		this.eventService.emit('custom-property-deleted', {
			userId: actor.id,
			definitionId: id,
			type: definition.type,
			appliesTo: definition.appliesTo,
			required: definition.required,
			optionCount: definition.options.length,
		});
	}

	/**
	 * Deletes one option of a definition. The database deletes the values that
	 * use the option. Throws `NotFoundError` when the option is not in the definition.
	 */
	async deleteOption(
		actor: CustomPropertyActor,
		id: string,
		optionId: string,
		ctx: OperationContext,
	): Promise<CustomPropertyDefinitionResponse> {
		const definition = await this.transactionRunner.run(ctx, async (txCtx) => {
			const found = await this.definitionRepository.findByIdWithOptions(id, txCtx);
			if (!found) throw new NotFoundError(`Could not find the custom property "${id}"`);
			if (!found.options.some((option) => option.id === optionId)) {
				throw new NotFoundError(
					`Could not find the option "${optionId}" in the custom property "${id}"`,
				);
			}
			await this.optionRepository.deleteById(optionId, txCtx);
			await this.definitionRepository.updateById(id, {}, txCtx);
			return found;
		});

		this.eventService.emit('custom-property-updated', {
			userId: actor.id,
			definitionId: id,
			type: definition.type,
			appliesTo: definition.appliesTo,
			required: definition.required,
			optionCount: definition.options.length - 1,
			changedFields: ['options'],
			optionsAdded: 0,
			optionsRenamed: 0,
			optionsDeleted: 1,
		});

		return await this.get(id, ctx);
	}

	/**
	 * Returns the options of a select definition that have the given labels,
	 * in the order of `labels`. The match ignores case. The method creates the
	 * options that do not exist, after the last option. Labels that are equal
	 * without regard to case give one option.
	 *
	 * Value writes on workflows and agents call this method. It does no scope
	 * check: the caller must authorize the write. Pass the `ctx` of the write,
	 * so that the new options are in the same transaction.
	 */
	async findOrCreateOptions(
		definitionId: string,
		labels: string[],
		ctx: OperationContext,
	): Promise<CustomPropertyOptionResponse[]> {
		const labelByKey = new Map<string, string>();
		for (const rawLabel of labels) {
			const label = rawLabel.trim();
			if (label.length === 0 || label.length > CUSTOM_PROPERTY_LABEL_MAX_LENGTH) {
				throw new BadRequestError(
					`An option label must have 1 to ${CUSTOM_PROPERTY_LABEL_MAX_LENGTH} characters`,
				);
			}
			const labelKey = toLabelKey(label);
			if (!labelByKey.has(labelKey)) labelByKey.set(labelKey, label);
		}
		if (labelByKey.size === 0) return [];

		const labelKeys = [...labelByKey.keys()];

		const options = await this.transactionRunner.run(ctx, async (txCtx) => {
			const definition = await this.definitionRepository.findById(definitionId, txCtx);
			if (!definition) {
				throw new NotFoundError(`Could not find the custom property "${definitionId}"`);
			}
			assertOptionsAllowed(definition.type, labels);

			const existing = await this.optionRepository.findByDefinitionIdAndLabelKeys(
				definitionId,
				labelKeys,
				txCtx,
			);
			const existingKeys = new Set(existing.map((option) => option.labelKey));
			const missingKeys = labelKeys.filter((labelKey) => !existingKeys.has(labelKey));
			if (missingKeys.length === 0) return existing;

			const maxPosition = await this.optionRepository.findMaxPosition(definitionId, txCtx);
			await this.optionRepository.insertRowsIfAbsent(
				missingKeys.map((labelKey, index) => ({
					definitionId,
					label: labelByKey.get(labelKey) ?? labelKey,
					labelKey,
					position: maxPosition + 1 + index,
				})),
				txCtx,
			);

			const found = await this.optionRepository.findByDefinitionIdAndLabelKeys(
				definitionId,
				labelKeys,
				txCtx,
			);
			if (found.length !== labelKeys.length) {
				throw new UnexpectedError('Could not create the options of the custom property', {
					extra: { definitionId },
				});
			}
			return found;
		});

		const optionByKey = new Map(options.map((option) => [option.labelKey, option]));
		return labelKeys.map((labelKey) => {
			const option = optionByKey.get(labelKey);
			if (!option) throw new UnexpectedError('An option of the custom property is missing');
			return toOptionResponse(option);
		});
	}

	/**
	 * Renames and adds options in the transaction of `ctx`. Refuses the change
	 * when an `id` is not an option of the definition, or when two options of
	 * the result have the same label without regard to case.
	 */
	private async applyOptionChanges(
		definition: CustomPropertyDefinition,
		requested: NonNullable<UpdateCustomPropertyDefinitionDto['options']>,
		ctx: OperationContext,
	): Promise<{ optionsAdded: number; optionsRenamed: number }> {
		if (requested.length === 0) return { optionsAdded: 0, optionsRenamed: 0 };

		const currentById = new Map(definition.options.map((option) => [option.id, option]));
		const renames = new Map<string, string>();
		const seenIds = new Set<string>();
		const additions: string[] = [];

		for (const { id, label } of requested) {
			if (id === undefined) {
				additions.push(label);
				continue;
			}
			const current = currentById.get(id);
			if (!current) {
				throw new BadRequestError(
					`The option "${id}" is not an option of the custom property "${definition.id}"`,
				);
			}
			if (seenIds.has(id)) {
				throw new BadRequestError(`The option "${id}" occurs more than once`);
			}
			seenIds.add(id);
			if (current.label !== label) renames.set(id, label);
		}

		// Check the labels of the result: the current options with the renames, then the additions.
		assertUniqueLabels([
			...definition.options.map((option) => renames.get(option.id) ?? option.label),
			...additions,
		]);

		// First move each renamed option to a temporary key, so that two options
		// can swap labels without a conflict on the unique index.
		if (renames.size > 1) {
			for (const optionId of renames.keys()) {
				const current = currentById.get(optionId);
				if (!current) continue;
				await this.optionRepository.updateLabel(
					optionId,
					{ label: current.label, labelKey: `#${optionId}` },
					ctx,
				);
			}
		}
		for (const [optionId, label] of renames) {
			await this.optionRepository.updateLabel(
				optionId,
				{ label, labelKey: toLabelKey(label) },
				ctx,
			);
		}

		if (additions.length > 0) {
			const maxPosition = await this.optionRepository.findMaxPosition(definition.id, ctx);
			await this.optionRepository.insertRows(
				additions.map((label, index) => ({
					definitionId: definition.id,
					label,
					labelKey: toLabelKey(label),
					position: maxPosition + 1 + index,
				})),
				ctx,
			);
		}

		return { optionsAdded: additions.length, optionsRenamed: renames.size };
	}
}
