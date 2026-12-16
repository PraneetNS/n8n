import {
	BaseRepository,
	CustomPropertyDefinition,
	type CustomPropertyResourceType,
	type CustomPropertyType,
	type OperationContext,
	TransactionRunner,
} from '@n8n/db';
import { Service } from '@n8n/di';
import { DataSource } from '@n8n/typeorm';

class CustomPropertyDefinitionTable extends BaseRepository<CustomPropertyDefinition> {
	constructor(dataSource: DataSource, transactionRunner: TransactionRunner) {
		super(CustomPropertyDefinition, dataSource.manager, transactionRunner);
	}
}

export type NewCustomPropertyDefinitionRow = {
	key: string;
	label: string;
	type: CustomPropertyType;
	required: boolean;
	appliesTo: CustomPropertyResourceType[];
};

/** `key` and `type` are not in this type, because they are immutable. */
export type CustomPropertyDefinitionChanges = Partial<
	Pick<CustomPropertyDefinition, 'label' | 'required' | 'appliesTo'>
>;

@Service()
export class CustomPropertyDefinitionRepository {
	private readonly table: CustomPropertyDefinitionTable;

	constructor(dataSource: DataSource, transactionRunner: TransactionRunner) {
		this.table = new CustomPropertyDefinitionTable(dataSource, transactionRunner);
	}

	/** All definitions, the oldest first, each with its options sorted by position. */
	async findAllWithOptions(ctx: OperationContext): Promise<CustomPropertyDefinition[]> {
		return await this.table.managerFor(ctx).find(CustomPropertyDefinition, {
			relations: { options: true },
			order: { createdAt: 'ASC', key: 'ASC', options: { position: 'ASC' } },
		});
	}

	/** One definition with its options sorted by position, or `null`. */
	async findByIdWithOptions(
		id: string,
		ctx: OperationContext,
	): Promise<CustomPropertyDefinition | null> {
		return await this.table.managerFor(ctx).findOne(CustomPropertyDefinition, {
			where: { id },
			relations: { options: true },
			order: { options: { position: 'ASC' } },
		});
	}

	/** One definition without its options, or `null`. */
	async findById(id: string, ctx: OperationContext): Promise<CustomPropertyDefinition | null> {
		return await this.table.managerFor(ctx).findOneBy(CustomPropertyDefinition, { id });
	}

	async countAll(ctx: OperationContext): Promise<number> {
		return await this.table.managerFor(ctx).count(CustomPropertyDefinition);
	}

	async existsByKey(key: string, ctx: OperationContext): Promise<boolean> {
		return await this.table.managerFor(ctx).existsBy(CustomPropertyDefinition, { key });
	}

	/** `save`, not `insert`: the `@BeforeInsert` id generator runs only on an entity instance. */
	async insertRow(
		row: NewCustomPropertyDefinitionRow,
		ctx: OperationContext,
	): Promise<CustomPropertyDefinition> {
		return await this.table.managerFor(ctx).save(CustomPropertyDefinition, this.table.create(row));
	}

	/** Also sets `updatedAt`, so that an options-only change moves it too. */
	async updateById(
		id: string,
		changes: CustomPropertyDefinitionChanges,
		ctx: OperationContext,
	): Promise<void> {
		await this.table
			.managerFor(ctx)
			.update(CustomPropertyDefinition, { id }, { ...changes, updatedAt: new Date() });
	}

	/** Returns `false` when no row has the id. The database deletes the options and values. */
	async deleteById(id: string, ctx: OperationContext): Promise<boolean> {
		const result = await this.table.managerFor(ctx).delete(CustomPropertyDefinition, { id });
		return (result.affected ?? 0) > 0;
	}
}
