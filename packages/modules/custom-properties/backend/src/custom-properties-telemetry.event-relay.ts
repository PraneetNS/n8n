import './custom-properties-events';

import { EventRelay, EventService, TelemetryProxy } from '@n8n/backend-services';
import { Service } from '@n8n/di';
import { TELEMETRY_EVENT } from '@n8n/telemetry';

/**
 * Reports each admin action on a custom property definition. Each handler
 * names the fields that it sends, so that no key or label leaves the instance.
 */
@Service()
export class CustomPropertiesTelemetryEventRelay extends EventRelay {
	private initialized = false;

	constructor(
		readonly eventService: EventService,
		private readonly telemetry: TelemetryProxy,
	) {
		super(eventService);
	}

	init() {
		// Register the listeners one time, also when the module starts again in tests.
		if (this.initialized) return;
		this.initialized = true;

		this.setupListeners({
			'custom-property-created': (event) =>
				this.telemetry.track(TELEMETRY_EVENT.CUSTOM_PROPERTIES.USER_CREATED_CUSTOM_PROPERTY, {
					user_id: event.userId,
					property_id: event.definitionId,
					property_type: event.type,
					applies_to: event.appliesTo,
					required: event.required,
					option_count: event.optionCount,
				}),
			'custom-property-updated': (event) =>
				this.telemetry.track(TELEMETRY_EVENT.CUSTOM_PROPERTIES.USER_UPDATED_CUSTOM_PROPERTY, {
					user_id: event.userId,
					property_id: event.definitionId,
					property_type: event.type,
					applies_to: event.appliesTo,
					required: event.required,
					option_count: event.optionCount,
					changed_fields: event.changedFields,
					options_added: event.optionsAdded,
					options_renamed: event.optionsRenamed,
					options_deleted: event.optionsDeleted,
				}),
			'custom-property-deleted': (event) =>
				this.telemetry.track(TELEMETRY_EVENT.CUSTOM_PROPERTIES.USER_DELETED_CUSTOM_PROPERTY, {
					user_id: event.userId,
					property_id: event.definitionId,
					property_type: event.type,
					applies_to: event.appliesTo,
					required: event.required,
					option_count: event.optionCount,
				}),
		});
	}
}
