import {
	BaseRepository,
	CustomPropertyOption,
	generateNanoId,
	type OperationContext,
	TransactionRunner,
} from '@n8n/db';
import { Service } from '@n8n/di';
import { DataSource, In } from '@n8n/typeorm';

class CustomPropertyOptionTable extends BaseRepository<CustomPropertyOption> {
	constructor(dataSource: DataSource, transactionRunner: TransactionRunner) {
		super(CustomPropertyOption, dataSource.manager, transactionRunner);
	}
}

export type NewCustomPropertyOptionRow = Pick<
	CustomPropertyOption,
	'definitionId' | 'label' | 'labelKey' | 'position'
>;

@Service()
export class CustomPropertyOptionRepository {
	private readonly table: CustomPropertyOptionTable;

	constructor(dataSource: DataSource, transactionRunner: TransactionRunner) {
		this.table = new CustomPropertyOptionTable(dataSource, transactionRunner);
	}

	/** The options of one definition, sorted by position. */
	async findByDefinitionId(
		definitionId: string,
		ctx: OperationContext,
	): Promise<CustomPropertyOption[]> {
		return await this.table.managerFor(ctx).find(CustomPropertyOption, {
			where: { definitionId },
			order: { position: 'ASC' },
		});
	}

	async findByDefinitionIdAndLabelKeys(
		definitionId: string,
		labelKeys: string[],
		ctx: OperationContext,
	): Promise<CustomPropertyOption[]> {
		if (labelKeys.length === 0) return [];
		return await this.table
			.managerFor(ctx)
			.findBy(CustomPropertyOption, { definitionId, labelKey: In(labelKeys) });
	}

	/** The highest position in the definition, or -1 when the definition has no options. */
	async findMaxPosition(definitionId: string, ctx: OperationContext): Promise<number> {
		const max = await this.table
			.managerFor(ctx)
			.maximum(CustomPropertyOption, 'position', { definitionId });
		return max ?? -1;
	}

	/** `save`, not `insert`: the `@BeforeInsert` id generator runs only on an entity instance. */
	async insertRows(
		rows: NewCustomPropertyOptionRow[],
		ctx: OperationContext,
	): Promise<CustomPropertyOption[]> {
		if (rows.length === 0) return [];
		return await this.table.managerFor(ctx).save(
			CustomPropertyOption,
			rows.map((row) => this.table.create(row)),
		);
	}

	/**
	 * Inserts each row unless the definition already has an option with its
	 * `labelKey`. Requests at the same time then do not fail on the unique index.
	 * `values` skips `@BeforeInsert`, so this method sets the ids.
	 *
	 * SQLite `INSERT OR IGNORE` also ignores `NOT NULL` and foreign key failures.
	 * Thus the caller must read the rows again and check that each one exists.
	 */
	async insertRowsIfAbsent(rows: NewCustomPropertyOptionRow[], ctx: OperationContext) {
		if (rows.length === 0) return;
		await this.table
			.managerFor(ctx)
			.createQueryBuilder()
			.insert()
			.into(CustomPropertyOption)
			.values(rows.map((row) => ({ ...row, id: generateNanoId() })))
			.orIgnore()
			.execute();
	}

	async updateLabel(
		id: string,
		{ label, labelKey }: Pick<CustomPropertyOption, 'label' | 'labelKey'>,
		ctx: OperationContext,
	): Promise<void> {
		await this.table.managerFor(ctx).update(CustomPropertyOption, { id }, { label, labelKey });
	}

	/** The database deletes the values that reference the option. */
	async deleteById(id: string, ctx: OperationContext): Promise<void> {
		await this.table.managerFor(ctx).delete(CustomPropertyOption, { id });
	}
}
