// Export the public API here. Do not export CustomPropertiesModule from this file.
export { isCustomPropertiesFeatureEnabled } from './custom-properties-flag';
export { CustomPropertiesService, type CustomPropertyActor } from './custom-properties.service';
export type {
	CustomPropertiesEventMap,
	CustomPropertyUpdatedField,
} from './custom-properties-events';
