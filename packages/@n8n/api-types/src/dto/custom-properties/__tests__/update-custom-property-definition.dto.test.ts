import { UpdateCustomPropertyDefinitionDto } from '../update-custom-property-definition.dto';

describe('UpdateCustomPropertyDefinitionDto', () => {
	test('accepts an empty body', () => {
		expect(UpdateCustomPropertyDefinitionDto.safeParse({}).success).toBe(true);
	});

	test('accepts options to rename and options to add, and trims the labels', () => {
		const result = UpdateCustomPropertyDefinitionDto.safeParse({
			label: ' Team ',
			options: [{ id: 'opt1', label: ' Finance ' }, { label: 'Sales' }],
		});

		expect(result.success).toBe(true);
		expect(result.data).toEqual({
			label: 'Team',
			options: [{ id: 'opt1', label: 'Finance' }, { label: 'Sales' }],
		});
	});

	test('accepts key and type, so that the service can compare them', () => {
		const result = UpdateCustomPropertyDefinitionDto.safeParse({
			key: 'department',
			type: 'multi-select',
		});

		expect(result.success).toBe(true);
	});

	test.each([
		['an uppercase key', { key: 'Department' }],
		['an unknown type', { type: 'text' }],
		['an empty appliesTo', { appliesTo: [] }],
		['a blank label', { label: ' ' }],
		['an option without a label', { options: [{ id: 'opt1' }] }],
		['an option with a blank label', { options: [{ label: '  ' }] }],
	])('refuses %s', (_, body) => {
		expect(UpdateCustomPropertyDefinitionDto.safeParse(body).success).toBe(false);
	});
});
