import { ControllerRegistryMetadata } from '@n8n/decorators';
import { Container } from '@n8n/di';

import { CustomPropertiesController } from '../custom-properties.controller';

const metadata = Container.get(ControllerRegistryMetadata).getControllerMetadata(
	CustomPropertiesController as never,
);

const routes = Array.from(metadata.routes.entries()).map(([handlerName, route]) => ({
	handlerName,
	method: route.method,
	path: route.path,
	route,
}));

// A new route without a scope fails here, so it cannot open the admin API by mistake.
describe('CustomPropertiesController routes', () => {
	it('is mounted on /properties', () => {
		expect(metadata.basePath).toBe('/properties');
	});

	it.each([
		{ handlerName: 'list', method: 'get', path: '/', scope: 'property:read' },
		{ handlerName: 'create', method: 'post', path: '/', scope: 'property:create' },
		{ handlerName: 'update', method: 'patch', path: '/:id', scope: 'property:update' },
		{ handlerName: 'delete', method: 'delete', path: '/:id', scope: 'property:delete' },
		{
			handlerName: 'deleteOption',
			method: 'delete',
			path: '/:id/options/:optionId',
			scope: 'property:delete',
		},
	])('$method $path is gated by global $scope', ({ handlerName, method, path, scope }) => {
		const route = metadata.routes.get(handlerName);

		expect(route?.method).toBe(method);
		expect(route?.path).toBe(path);
		expect(route?.skipAuth).toBeFalsy();
		expect(route?.accessScope).toEqual({ scope, globalOnly: true });
	});

	it.each(routes)('$handlerName has a global property:* scope', ({ route }) => {
		expect(route.skipAuth).toBeFalsy();
		expect(route.accessScope?.globalOnly).toBe(true);
		expect(route.accessScope?.scope.startsWith('property:')).toBe(true);
	});

	it('has exactly the five admin routes', () => {
		expect(routes).toHaveLength(5);
	});
});
