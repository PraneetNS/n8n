import { z } from 'zod';

/** The value types of a custom property. Keep in sync with `customPropertyTypes` in `@n8n/db`. */
export const CUSTOM_PROPERTY_TYPES = ['single-select', 'multi-select', 'user'] as const;

/** The types that have options. */
export const CUSTOM_PROPERTY_SELECT_TYPES = ['single-select', 'multi-select'] as const;

/**
 * The resource types that a custom property can apply to. Keep in sync with
 * `customPropertyResourceTypes` in `@n8n/db`.
 */
export const CUSTOM_PROPERTY_RESOURCE_TYPES = ['workflow', 'agent'] as const;

/** The maximum number of custom property definitions on one instance. */
export const MAX_CUSTOM_PROPERTY_DEFINITIONS = 50;

export const CUSTOM_PROPERTY_KEY_MAX_LENGTH = 64;
export const CUSTOM_PROPERTY_LABEL_MAX_LENGTH = 128;

/** A key starts with a lowercase letter, then has lowercase letters, digits or underscores. */
export const CUSTOM_PROPERTY_KEY_REGEX = /^[a-z][a-z0-9_]*$/;

export const customPropertyTypeSchema = z.enum(CUSTOM_PROPERTY_TYPES);

export const customPropertyResourceTypeSchema = z.enum(CUSTOM_PROPERTY_RESOURCE_TYPES);

export const customPropertyKeySchema = z
	.string()
	.max(CUSTOM_PROPERTY_KEY_MAX_LENGTH)
	.regex(
		CUSTOM_PROPERTY_KEY_REGEX,
		'Key must start with a lowercase letter and contain only lowercase letters, digits and underscores',
	);

export const customPropertyLabelSchema = z
	.string()
	.trim()
	.min(1)
	.max(CUSTOM_PROPERTY_LABEL_MAX_LENGTH);

export const customPropertyOptionLabelSchema = z
	.string()
	.trim()
	.min(1)
	.max(CUSTOM_PROPERTY_LABEL_MAX_LENGTH);

export const customPropertyAppliesToSchema = z
	.array(customPropertyResourceTypeSchema)
	.min(1, 'A property must apply to at least one resource type');
