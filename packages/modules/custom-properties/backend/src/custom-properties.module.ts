import type { ModuleInterface } from '@n8n/decorators';
import { BackendModule } from '@n8n/decorators';
import { Container } from '@n8n/di';

import { isCustomPropertiesFeatureEnabled } from './custom-properties-flag';

/**
 * Custom properties for workflows and agents. The tables are in `@n8n/db`,
 * because the workflow list filter in `@n8n/db` reads them.
 */
@BackendModule({ name: 'custom-properties', instanceTypes: ['main'] })
export class CustomPropertiesModule implements ModuleInterface {
	async init() {
		// With the flag off, the routes are not registered: the API does not exist for any caller.
		if (!isCustomPropertiesFeatureEnabled()) return;

		await import('./custom-properties.controller.js');

		const { CustomPropertiesTelemetryEventRelay } = await import(
			'./custom-properties-telemetry.event-relay.js'
		);
		Container.get(CustomPropertiesTelemetryEventRelay).init();
	}

	async settings() {
		return { enabled: isCustomPropertiesFeatureEnabled() };
	}
}
