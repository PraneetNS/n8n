import { CreateCustomPropertyDefinitionDto } from '../create-custom-property-definition.dto';

const valid = {
	key: 'department',
	label: ' Department ',
	type: 'single-select',
	appliesTo: ['workflow'],
	options: [' Finance ', 'Sales'],
};

describe('CreateCustomPropertyDefinitionDto', () => {
	test('accepts a valid body, trims the labels and sets required to false', () => {
		const result = CreateCustomPropertyDefinitionDto.safeParse(valid);

		expect(result.success).toBe(true);
		expect(result.data).toEqual({
			key: 'department',
			label: 'Department',
			type: 'single-select',
			required: false,
			appliesTo: ['workflow'],
			options: ['Finance', 'Sales'],
		});
	});

	test.each(['owner', 'cost_center', 'tier2', 'a'])('accepts the key %j', (key) => {
		expect(CreateCustomPropertyDefinitionDto.safeParse({ ...valid, key }).success).toBe(true);
	});

	test.each([
		['an uppercase key', { key: 'Department' }],
		['a key that starts with a digit', { key: '1tier' }],
		['a key that starts with an underscore', { key: '_tier' }],
		['a key with a hyphen', { key: 'cost-center' }],
		['a key with a space', { key: 'cost center' }],
		['a key longer than 64 characters', { key: 'a'.repeat(65) }],
		['an empty key', { key: '' }],
		['a blank label', { label: '   ' }],
		['a label longer than 128 characters', { label: 'a'.repeat(129) }],
		['an unknown type', { type: 'text' }],
		['an empty appliesTo', { appliesTo: [] }],
		['an unknown resource type', { appliesTo: ['folder'] }],
		['a blank option label', { options: ['Finance', ' '] }],
	])('refuses %s', (_, change) => {
		expect(CreateCustomPropertyDefinitionDto.safeParse({ ...valid, ...change }).success).toBe(
			false,
		);
	});
});
