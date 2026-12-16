import { z } from 'zod/v4';

import { defineTelemetryEvents } from '../define';

// Keep in sync with `CUSTOM_PROPERTY_TYPES` and `CUSTOM_PROPERTY_RESOURCE_TYPES` in @n8n/api-types.
const propertyTypeSchema = z.enum(['single-select', 'multi-select', 'user']);
const resourceTypeSchema = z.enum(['workflow', 'agent']);

/** Ids and enums only. The key, the label and the option labels stay on the instance. */
const definitionFacets = {
	user_id: z.string().describe('The person who acted'),
	property_id: z.string().describe('Internal id of the property definition'),
	property_type: propertyTypeSchema.describe('The value type of the property'),
	applies_to: z
		.array(resourceTypeSchema)
		.describe('The resource types that the property applies to'),
	required: z.boolean().describe('True when each resource must have a value'),
	option_count: z.number().int().nonnegative().describe('The number of options of the property'),
};

export const CUSTOM_PROPERTIES_TELEMETRY = defineTelemetryEvents({
	USER_CREATED_CUSTOM_PROPERTY: {
		name: 'User created custom property',
		description:
			'An admin created a custom property definition for workflows, agents or both through the admin API.',
		properties: z.object(definitionFacets),
	},
	USER_UPDATED_CUSTOM_PROPERTY: {
		name: 'User updated custom property',
		description:
			'An admin changed a custom property definition through the admin API: the label, the required flag, the resource types or the options. An option delete also reports, with `options` in `changed_fields`. An update that changes no field does not report. The facets describe the property after the change.',
		properties: z.object({
			...definitionFacets,
			changed_fields: z
				.array(z.enum(['label', 'required', 'applies_to', 'options']))
				.describe('The fields that changed'),
			options_added: z.number().int().nonnegative().describe('The number of options added'),
			options_renamed: z.number().int().nonnegative().describe('The number of options renamed'),
			options_deleted: z.number().int().nonnegative().describe('The number of options deleted'),
		}),
	},
	USER_DELETED_CUSTOM_PROPERTY: {
		name: 'User deleted custom property',
		description:
			'An admin deleted a custom property definition through the admin API. The delete also removes its options and all its values. The facets describe the property before the delete.',
		properties: z.object(definitionFacets),
	},
});
