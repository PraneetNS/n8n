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
 * An option in an update. With `id`, the update renames the option. Without
 * `id`, the update adds the option after the last option.
 */
export const customPropertyOptionUpdateSchema = z.object({
	id: z.string().min(1).optional(),
	label: customPropertyOptionLabelSchema,
});

/**
 * Changes a custom property definition. Each field is optional.
 *
 * `key` and `type` are immutable. The server accepts them only when they are
 * equal to the current values, so that a client can send the full object.
 *
 * Options that are not in `options` stay. Use the option delete route to
 * remove an option.
 */
export class UpdateCustomPropertyDefinitionDto extends Z.class({
	key: customPropertyKeySchema.optional(),
	type: customPropertyTypeSchema.optional(),
	label: customPropertyLabelSchema.optional(),
	required: z.boolean().optional(),
	appliesTo: customPropertyAppliesToSchema.optional(),
	options: z.array(customPropertyOptionUpdateSchema).optional(),
}) {}
