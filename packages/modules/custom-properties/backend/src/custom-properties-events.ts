import type { CustomPropertyResourceType, CustomPropertyType } from '@n8n/db';
import '@n8n/backend-services';

/** The fields of an update that the `custom-property-updated` event names. */
export type CustomPropertyUpdatedField = 'label' | 'required' | 'applies_to' | 'options';

/** Ids and enums only, so that no relay sends the key or the labels by mistake. */
type CustomPropertyFacets = {
	/** The id of the person who acted. */
	userId: string;
	definitionId: string;
	type: CustomPropertyType;
	appliesTo: CustomPropertyResourceType[];
	required: boolean;
	optionCount: number;
};

export interface CustomPropertiesEventMap {
	'custom-property-created': CustomPropertyFacets;
	/** The facets describe the definition after the change. */
	'custom-property-updated': CustomPropertyFacets & {
		changedFields: CustomPropertyUpdatedField[];
		optionsAdded: number;
		optionsRenamed: number;
		optionsDeleted: number;
	};
	/** The facets describe the definition before the delete. */
	'custom-property-deleted': CustomPropertyFacets;
}

declare module '@n8n/backend-services' {
	interface EventMap extends CustomPropertiesEventMap {}
}
