/** An option of a select custom property, as the admin API returns it. */
export type CustomPropertyOptionResponse = {
	id: string;
	label: string;
	/** Sort order in the definition. The list is sorted by this value. */
	position: number;
};

/** A custom property definition, as the admin API returns it. */
export type CustomPropertyDefinitionResponse = {
	id: string;
	key: string;
	label: string;
	type: 'single-select' | 'multi-select' | 'user';
	required: boolean;
	appliesTo: Array<'workflow' | 'agent'>;
	/** Sorted by `position`. Always empty for the `user` type. */
	options: CustomPropertyOptionResponse[];
	createdAt: string;
	updatedAt: string;
};
