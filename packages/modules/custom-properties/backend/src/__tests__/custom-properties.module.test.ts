import { ModuleMetadata } from '@n8n/decorators';
import { Container, Service } from '@n8n/di';

import { CustomPropertiesModule } from '../custom-properties.module';

const { relayInit, controllerImported } = vi.hoisted(() => ({
	relayInit: vi.fn(),
	controllerImported: vi.fn(),
}));

vi.mock('../custom-properties-telemetry.event-relay.js', () => {
	@Service()
	class CustomPropertiesTelemetryEventRelay {
		init = relayInit;
	}
	return { CustomPropertiesTelemetryEventRelay };
});

vi.mock('../custom-properties.controller.js', () => {
	controllerImported();
	return {};
});

describe('CustomPropertiesModule', () => {
	const originalValue = process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES;

	afterEach(() => {
		if (originalValue === undefined) delete process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES;
		else process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES = originalValue;
	});

	it('registers the module entrypoint for main instances only', () => {
		const entry = Container.get(ModuleMetadata).get('custom-properties');

		expect(entry?.class).toBe(CustomPropertiesModule);
		expect(entry?.instanceTypes).toEqual(['main']);
	});

	describe('init()', () => {
		beforeEach(() => {
			relayInit.mockClear();
			controllerImported.mockClear();
		});

		it.each([undefined, 'false', ''])(
			'registers no routes and no listeners when the variable is %j',
			async (value) => {
				if (value === undefined) delete process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES;
				else process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES = value;

				await new CustomPropertiesModule().init();

				expect(controllerImported).not.toHaveBeenCalled();
				expect(relayInit).not.toHaveBeenCalled();
			},
		);

		it('imports the controller and starts the telemetry relay when the variable is true', async () => {
			process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES = 'true';

			await new CustomPropertiesModule().init();

			expect(controllerImported).toHaveBeenCalledTimes(1);
			expect(relayInit).toHaveBeenCalledTimes(1);
		});
	});

	describe('settings()', () => {
		it('reports the feature as off when the variable is not set', async () => {
			delete process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES;

			expect(await new CustomPropertiesModule().settings()).toEqual({ enabled: false });
		});

		it('reports the feature as on when the variable is true', async () => {
			process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES = 'true';

			expect(await new CustomPropertiesModule().settings()).toEqual({ enabled: true });
		});

		it.each(['false', '1', 'TRUE', ''])(
			'reports the feature as off when the variable is %j',
			async (value) => {
				process.env.N8N_ENV_FEAT_CUSTOM_PROPERTIES = value;

				expect(await new CustomPropertiesModule().settings()).toEqual({ enabled: false });
			},
		);
	});
});
