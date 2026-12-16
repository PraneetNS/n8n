import { z } from 'zod';

import { Z } from '../../zod-class';
import {
	customPropertyAppliesToSchema,
	customPropertyKeySchema,
	customPropertyLabelSchema,
	customPropertyOptionLabelSchema,
	customPropertyTypeSchema,
} from './custom-property-definition.schema';

/**
 * Creates a custom property definition. `key` and `type` cannot change after
 * the creation. `options` is permitted only for select types.
 */
export class CreateCustomPropertyDefinitionDto extends Z.class({
	key: customPropertyKeySchema,
	label: customPropertyLabelSchema,
	type: customPropertyTypeSchema,
	required: z.boolean().default(false),
	appliesTo: customPropertyAppliesToSchema,
	/** The labels of the options, in display order. */
	options: z.array(customPropertyOptionLabelSchema).optional(),
}) {}
